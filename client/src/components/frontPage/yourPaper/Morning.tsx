import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Bot, Loader2, MonitorSmartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Field, HowThisWorks, Notice, Ways, type Way } from "@/components/frontPage/yourPaper/kit";
import { RowTrouble, SettingScreen, useDraft, type ScreenPlace } from "@/components/frontPage/yourPaper/SettingsList";
import { PlanLimit } from "@/components/frontPage/yourPaper/PlanLimit";
import { FEATURES } from "@/config/featureFlags";
import { useAgentKeys } from "@/hooks/useAgentKeys";
import { useAssistantAgentKeys } from "@/hooks/useAssistantAgentKeys";
import { useNow } from "@/hooks/useNow";
import type { ObserverSchedule } from "@/hooks/useObserverSchedule";
import type { Saved, ScheduleEdits } from "@/hooks/useScheduleEdits";
import { FIRST_MORNING } from "@/lib/frontPage/firstRun";
import { observerUrl } from "@/lib/frontPage/observerSite";
import {
  holdsObserverKey,
  lastPrinted,
  missedOnSites,
  namesHouse,
  observerKeyChoice,
  whoPrints,
  withHouseKey,
  withObserverModel,
  type PrintedEdition,
  type WhoPrints,
} from "@/lib/frontPage/observerSchedule";
import {
  WEEKDAYS,
  WEEK_ORDER,
  browserTimeZone,
  describeCron,
  describeDays,
  editSimpleSchedule,
  formatAgo,
  formatClock,
  formatNext,
  formatTimeOfDay,
  lastDue,
  lastRun,
  localSimple,
  missedRun,
  nextRunAt,
  readTask,
  relativeDay,
  runsBeforeNoon,
  sameZone,
  setEnabled,
  setRunner,
  setSimpleSchedule,
  taskStatus,
  weekdayName,
  zoneLabel,
  type LocalSimple,
  type ScheduledTask,
  type TaskTags,
} from "@/lib/scheduledTasks";
import { acceptObserverNotice, observerNoticeSeen } from "@/services/printJob";
import { cn } from "@/lib/utils";

/** Where the reader gives their Assistant a key. */
const AI_SETTINGS = "/settings?tab=assistants&view=ai";

/**
 * The editions on the reader's own Observer site and on their runner's (the Assistant's),
 * as the page read them; null until that site answered. What the status reads while the
 * schedule names a runner, which can't write `claim` or `ran`.
 */
export interface ScheduleSites {
  reader: readonly PrintedEdition[] | null;
  runner: readonly PrintedEdition[] | null;
  /** The runner's site was asked for and none of its relays answered: said, not waited on. */
  runnerFailed?: boolean;
}

/** The missed-morning re-ask: a minute after the last, doubling while the relays don't answer. */
const REASK_MS = 60_000;
const REASK_MAX_MS = 30 * 60_000;

/** What the schedule comes to, worked out once per schedule and minute. */
export interface MorningView {
  status: ReturnType<typeof taskStatus>;
  /** On the reader's clock, when the schedule is a time on some weekdays. */
  simple: LocalSimple | null;
  /** A schedule that isn't simple, in words; null when it can't be said plainly. */
  words: string | null;
  /** Every run before noon on the reader's clock; null when that can't be told. */
  morning: boolean | null;
}

export interface MorningPaper {
  schedule: ScheduledTask | null;
  view: MorningView | null;
  who: WhoPrints;
  /** The newest due paper that never came (Unix ms), once whoever would know has answered. */
  missed: number | null;
  now: number;
  zone: string;
}

function describe(schedule: ScheduledTask, zone: string, now: number): MorningView {
  const status = taskStatus(schedule, now);
  const simple = schedule.tz ? localSimple(schedule, zone, now) : null;
  const readable = !!schedule.tz && status !== "unreadable-schedule" && status !== "no-schedule";
  const words = readable && !simple ? describeCron(schedule.cron, schedule.tz!, zone, now) : null;
  let morning: boolean | null = null;
  if (simple) morning = Number(simple.time.slice(0, 2)) < 12;
  else if (readable) morning = runsBeforeNoon(schedule.cron, schedule.tz!, zone, now);
  else if (status === "unreadable-schedule") morning = false;
  return { status, simple, words, morning };
}

/**
 * The Observer's morning paper, a NIP-FB scheduled task (quartz
 * `plans/2026-11-11-observer-site.md`): when it prints, who prints it, and whether one was
 * missed. Whichever of the reader's Amethyst devices has "Print from this device" on claims
 * each morning, or, when the reader names it, their Brainstorm Assistant prints it (a NIP-FB
 * runner), which is then read from the papers on the two sites: a runner can't sign `ran`.
 * This app never prints it.
 */
export function useMorningPaper(
  state: ObserverSchedule,
  schedule: ScheduledTask | null,
  assistant: string | null,
  sites: ScheduleSites,
): MorningPaper {
  const now = useNow(60_000);
  const zone = browserTimeZone();
  // `now` is a minute tick: this is worked out once a minute, not once a render.
  const view = useMemo(() => (schedule ? describe(schedule, zone, now) : null), [schedule, zone, now]);

  // NIP-FB's missed-run warning, from what the relays said when they last answered: a device
  // that printed since then hasn't been heard from yet. When a morning comes due after that,
  // ask again before saying it was missed.
  const { checkedAt, refresh } = state;
  const missed = useMemo(() => {
    if (!schedule || taskStatus(schedule, now) !== "scheduled") return null;
    if (schedule.runners.length > 0) {
      // Both sites must have answered: a silence is never a missed paper.
      return sites.reader && sites.runner ? missedOnSites(schedule, sites.reader, sites.runner, now) : null;
    }
    if (checkedAt === null) return null;
    const known = Math.min(now, checkedAt);
    return missedRun(schedule, known) ? lastDue(schedule, known) : null;
  }, [schedule, sites, now, checkedAt]);

  // The last ask, and how many in a row went unanswered: while the relays stay silent
  // (checkedAt doesn't move) each ask waits twice as long as the last, up to half an hour.
  const reask = useRef({ at: 0, checkedAt: null as number | null, unanswered: 0 });
  useEffect(() => {
    if (!schedule || checkedAt === null || checkedAt >= now) return;
    // Paused or never runs: no morning is due, so none can be missed.
    if (taskStatus(schedule, now) !== "scheduled") return;
    if (lastDue(schedule, now) === lastDue(schedule, checkedAt)) return;
    const last = reask.current;
    const silent = last.at > 0 && last.checkedAt === checkedAt;
    const wait = silent ? Math.min(REASK_MS * 2 ** last.unanswered, REASK_MAX_MS) : 0;
    if (now - last.at < wait) return;
    reask.current = { at: now, checkedAt, unanswered: silent ? last.unanswered + 1 : 0 };
    refresh();
  }, [schedule, now, checkedAt, refresh]);

  return { schedule, view, who: schedule ? whoPrints(schedule, assistant) : "devices", missed, now, zone };
}

/** What the row is called: a schedule another app set for the evening is no morning paper. */
export const morningTitle = ({ view }: MorningPaper) =>
  view && view.morning === false ? "Scheduled paper" : "Morning paper";

/** When it prints, as the row says it. */
export function morningSays({ schedule, view }: MorningPaper): string {
  if (!schedule || !view || view.status === "off") return "Off";
  if (view.status === "no-schedule") return "Choose a time";
  if (view.status === "unreadable-schedule") return "On a schedule this app can't read";
  if (view.status === "never") return "On a schedule that never runs";
  if (view.words) return view.words;
  if (!view.simple) return "On a custom schedule";
  const days = describeDays(view.simple.days);
  const said = { every: "Every day", weekdays: "Weekdays", weekends: "Weekends" }[days] ?? days;
  return `${said}, ${formatTimeOfDay(view.simple.time)}`;
}

/** The paper that never came, as a sentence; null when none was missed. */
export function missedSays({ missed, who, view, now }: MorningPaper): string | null {
  if (missed === null) return null;
  const day = relativeDay(missed, now);
  const paper = day === "today" ? (view?.morning ? "this morning's paper" : "today's paper") : `the paper due ${day}`;
  if (who === "assistant") return `Your Assistant missed ${paper}.`;
  return `${paper[0].toUpperCase()}${paper.slice(1)} didn't print.`;
}

/** What stands in the way of the next one, in a few words, on the row. */
export function MorningTrouble({ paper }: { paper: MorningPaper }) {
  const { schedule, who, missed, now } = paper;
  if (!schedule?.enabled) return null;
  if (who === "conflict" || who === "invalid") return <RowTrouble>Nobody prints it. Choose who does.</RowTrouble>;
  const day = missed === null ? null : relativeDay(missed, now);
  return (
    <>
      {day && (
        <RowTrouble testId="front-page-row-missed">
          Missed {day === "today" ? (paper.view?.morning ? "this morning" : "today") : day}
        </RowTrouble>
      )}
      {who === "assistant" && <AssistantTrouble schedule={schedule} brief />}
    </>
  );
}

const PRINTERS: Record<"assistant" | "devices", Way> = {
  assistant: {
    title: "My Assistant",
    line: "Works even when your devices are off. Anyone can read these papers.",
    icon: Bot,
  },
  devices: {
    title: "My phone or computer",
    line: "Needs the Amethyst app, with “Print from this device” on.",
    icon: MonitorSmartphone,
  },
};

type Printer = keyof typeof PRINTERS;

/** The schedule turned on or off. On, with nothing to go by, is every morning at six on this clock. */
export function withMorningPaper(doc: TaskTags, on: boolean, now: number): TaskTags {
  const next = setEnabled(doc, on, now);
  return on && readTask(doc).cron === null ? setSimpleSchedule(next, FIRST_MORNING, browserTimeZone(), now) : next;
}

export function MorningScreen({
  paper,
  edits,
  reader,
  assistant,
  sites,
  keyNote,
  place,
}: {
  paper: MorningPaper;
  edits: ScheduleEdits;
  reader: string;
  /** The reader's Brainstorm Assistant (`ta_pubkey`); null without one, and then there's no choice of who prints. */
  assistant: string | null;
  sites: ScheduleSites;
  /** About the key the morning prints with (a Routstr balance that may not cover it). */
  keyNote?: React.ReactNode;
  place: ScreenPlace;
}) {
  const { schedule, view, who, now, zone } = paper;
  const on = !!schedule?.enabled;
  const { saving } = edits;
  // A time on some weekdays, or none yet, can be edited; anything else is shown as written
  // (NIP-FB: a simple editor edits only what it can show again).
  const editable = !schedule || schedule.cron === null || !!view?.simple;
  const held = useMemo<{ time: string; days: LocalSimple["days"]; who: Printer | null }>(
    () => ({
      time: view?.simple?.time ?? "",
      days: view?.simple?.days ?? [...WEEKDAYS],
      who: who === "assistant" || who === "devices" ? who : null,
    }),
    [view, who],
  );
  const [draft, set] = useDraft(held);
  const [asking, setAsking] = useState(false);
  const [turning, setTurning] = useState<string | null>(null);
  const ids = useId();
  const zoneNote =
    schedule?.tz && !sameZone(schedule.tz, zone, now)
      ? `Set on ${zoneLabel(schedule.tz)}${schedule.cron ? ` (${schedule.cron})` : ""}`
      : null;

  const sameTime = draft.time === held.time && sameDays(draft.days, held.days);
  const changed = on && (!sameTime || draft.who !== held.who);

  const turn = async (next: boolean) => {
    setTurning(null);
    const outcome = await edits.save((d) => withMorningPaper(d, next, Date.now()), { atOnce: true });
    if (!outcome.ok) setTurning(outcome.error);
  };
  const choose = (next: Printer) => {
    // The Assistant publishes the reader's Observer publicly, as its own site: naming it waits
    // for the same yes the first publish asks for, when the reader hasn't given it.
    if (next === "assistant" && !observerNoticeSeen(reader)) {
      setAsking(true);
      return;
    }
    setAsking(false);
    set({ who: next });
  };
  const consent = (yes: boolean) => {
    setAsking(false);
    if (!yes) return;
    acceptObserverNotice(reader);
    set({ who: "assistant" });
  };
  const save = (): Promise<Saved> => {
    // Read once, so a relay asking for the edit again gets the very same one.
    const at = Date.now();
    return edits.save((d) => {
      let next = d;
      if (!sameTime) next = editSimpleSchedule(next, { time: draft.time, days: draft.days }, browserTimeZone(), at);
      if (draft.who && draft.who !== held.who) {
        next = setRunner(next, draft.who === "assistant" ? assistant : null, at);
      }
      return next;
    });
  };

  return (
    <SettingScreen
      title={morningTitle(paper)}
      place={place}
      changed={changed}
      canSave={sameTime || (!!draft.time && draft.days.length > 0)}
      saving={saving}
      onSave={save}
      error={turning}
      action={
        <Switch
          className="mr-2"
          checked={on}
          onCheckedChange={(next) => void turn(next)}
          disabled={saving}
          aria-label="Print a morning paper"
          data-testid="front-page-schedule-switch"
        />
      }
    >
      <LastPrinted paper={paper} sites={sites} />
      <fieldset
        disabled={!on || saving}
        className={cn("m-0 min-w-0 space-y-5 border-0 p-0", !on && "opacity-50")}
        data-testid="front-page-schedule-panel"
      >
        {editable ? (
          <>
            <Field label="What time?" htmlFor={`${ids}-time`}>
              <Input
                id={`${ids}-time`}
                type="time"
                value={draft.time}
                onChange={(e) => set({ time: e.target.value })}
                aria-describedby={zoneNote ? `${ids}-zone` : undefined}
                // The browser draws the clock in this field: told which theme it stands on.
                className="h-10 w-36 dark:[color-scheme:dark]"
                data-testid="front-page-schedule-time"
              />
              {zoneNote && (
                <p id={`${ids}-zone`} className="text-sm text-muted-foreground">
                  {zoneNote}
                </p>
              )}
            </Field>
            <Field label="Which days?" id={`${ids}-days`}>
              <ToggleGroup
                type="multiple"
                value={draft.days}
                onValueChange={(days) => set({ days: WEEKDAYS.filter((w) => days.includes(w)) })}
                disabled={!on || saving}
                aria-labelledby={`${ids}-days`}
                className="grid max-w-sm grid-cols-7 gap-1"
                data-testid="front-page-schedule-days"
              >
                {WEEK_ORDER.map((day) => (
                  <ToggleGroupItem
                    key={day}
                    value={day}
                    aria-label={weekdayName(day, "long")}
                    className={cn(
                      "h-10 min-w-0 rounded-full border border-input px-0 text-sm text-muted-foreground",
                      "data-[state=on]:border-brand-primary data-[state=on]:bg-brand-primary data-[state=on]:text-white",
                      "data-[state=on]:hover:bg-brand-primary-hover data-[state=on]:hover:text-white",
                    )}
                    data-testid={`front-page-schedule-day-${day}`}
                  >
                    {weekdayName(day, "narrow")}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          </>
        ) : (
          <ScheduleDetails schedule={schedule} now={now} />
        )}
        {assistant && (
          <Field label="Who prints it?">
            {(who === "conflict" || who === "invalid" || who === "other") && (
              <Notice>
                <span data-testid="front-page-schedule-conflict">
                  {who === "conflict"
                    ? `${schedule?.runners.length} keys are set to print it, so none of them does. Choose one.`
                    : who === "invalid"
                      ? "The schedule names something that isn't a key, so nobody prints it. Choose who does."
                      : "Another key is named to print it."}
                </span>
              </Notice>
            )}
            <Ways
              id={`${ids}-who`}
              label="Who prints it?"
              ways={PRINTERS}
              keys={["assistant", "devices"]}
              recommended="assistant"
              value={asking ? "assistant" : draft.who}
              onChoose={choose}
              disabled={!on || saving}
              testId="front-page-schedule-who"
            />
            {asking && <PublicConsent reader={reader} onAnswer={consent} />}
            {schedule && on && who === "assistant" && draft.who === "assistant" && (
              <AssistantTrouble
                schedule={schedule}
                busy={saving}
                // Brainstorm AI as the schedule's writer: the `key` param names it, and the model goes.
                onHouse={() =>
                  void edits
                    .save((d) => withObserverModel(withHouseKey(d), null))
                    .then((outcome) => {
                      if (!outcome.ok) setTurning(outcome.error);
                    })
                }
              />
            )}
          </Field>
        )}
        {on && keyNote && <div className="empty:hidden">{keyNote}</div>}
      </fieldset>
      {!assistant && (
        <HowThisWorks>
          <p>
            Your paper prints from whichever of your devices runs the Amethyst app with “Print from this device” turned
            on.
          </p>
        </HowThisWorks>
      )}
    </SettingScreen>
  );
}

const sameDays = (a: LocalSimple["days"], b: LocalSimple["days"]) =>
  a.length === b.length && a.every((d) => b.includes(d));

/** The reader's yes to a public Observer, asked once, before the Assistant is first named. */
function PublicConsent({ reader, onAnswer }: { reader: string; onAnswer: (yes: boolean) => void }) {
  // On a phone it opens under the fold, with Save off until it is answered: brought up, clear of Save.
  const asked = useRef<HTMLDivElement>(null);
  useEffect(() => {
    asked.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, []);
  return (
    <div
      ref={asked}
      className="scroll-mb-24 space-y-3 rounded-xl border border-border p-3.5 text-sm text-muted-foreground"
      role="group"
      aria-label="Your Observer is public"
      data-testid="front-page-schedule-who-consent"
    >
      <p>
        <span className="font-medium text-foreground">Your Assistant publishes your Observer.</span> Anyone can read{" "}
        <a
          href={observerUrl(reader)}
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-foreground underline underline-offset-2"
        >
          your Observer
        </a>
        , and each paper it prints goes there.
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => onAnswer(false)}
          data-testid="front-page-schedule-who-consent-later"
        >
          Not now
        </Button>
        <Button size="sm" onClick={() => onAnswer(true)} data-testid="front-page-schedule-who-consent-ok">
          Let it print
        </Button>
      </div>
    </div>
  );
}

/**
 * How the last one went. A device writes it on the schedule (`claim`, `ran`); a runner can't, so
 * with one named it is the newest paper on either site.
 */
function LastPrinted({ paper, sites }: { paper: MorningPaper; sites: ScheduleSites }) {
  const { schedule, who, now } = paper;
  if (!schedule || who === "conflict" || who === "invalid") return null;
  const missed = missedSays(paper);
  let last: string | null = null;
  let waiting = false;
  if (schedule.runners.length > 0) {
    const newest = lastPrinted(sites.reader ?? [], sites.runner ?? []);
    const by = who === "assistant" ? "your Assistant" : "the key it names";
    if (newest) last = `Last printed ${newest.byRunner ? `by ${by}, ` : ""}${formatAgo(newest.at, now)}.`;
    else if (sites.reader && sites.runner) last = "Not printed yet.";
    else if (sites.runnerFailed) last = "Couldn't check its papers: its relays didn't answer.";
    else waiting = true;
  } else {
    const ran = lastRun(schedule);
    last = ran
      ? `Last printed${ran.by ? ` by ${ran.by}` : ""} ${relativeDay(ran.at, now)}, ${formatClock(ran.at)}.`
      : schedule.enabled
        ? "Not printed yet."
        : null;
  }
  if (!missed && !last && !waiting) return null;
  return (
    <div role="status" className="space-y-1 text-sm text-muted-foreground" data-testid="front-page-schedule-ran">
      {missed && (
        <p className="flex items-start gap-1.5 text-foreground" data-testid="front-page-schedule-missed">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          {missed}
        </p>
      )}
      {last && <p>{last}</p>}
      {waiting && (
        <p className="flex items-center gap-1.5">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> Checking its papers…
        </p>
      )}
    </div>
  );
}

/**
 * What keeps the Assistant from writing the paper: it prints with keys of its own (its NIP-FA
 * list, from the AI Model tab's endpoint), never the reader's, or with Brainstorm AI on the
 * reader's plan where the service writes with it. Said only when its list was read; a locked or
 * unreachable list says nothing. `brief`: on the row, in a few words.
 */
function AssistantTrouble({
  schedule,
  brief = false,
  busy = false,
  onHouse,
}: {
  schedule: ScheduledTask;
  brief?: boolean;
  busy?: boolean;
  onHouse?: () => void;
}) {
  const keys = useAssistantAgentKeys();
  if (namesHouse(schedule)) return brief ? null : <PlanLimit />;
  if (keys.status !== "ready" || holdsObserverKey(schedule, keys.keys)) return null;
  const noKey = (named: boolean) =>
    brief ? (
      <RowTrouble testId="front-page-row-no-key">Your Assistant needs an AI key</RowTrouble>
    ) : (
      <NoKey
        named={named}
        busy={busy}
        // Offered where the Observer service writes with it, whether or not Brainstorm AI answers
        // the reader in this tab: that is the server's reader route, a separate switch.
        onHouse={FEATURES.observerFallback ? onHouse : undefined}
      />
    );
  if (FEATURES.observerFallback && !observerKeyChoice(schedule))
    return <Fallback brief={brief}>{noKey(false)}</Fallback>;
  return noKey(!!observerKeyChoice(schedule));
}

/**
 * The Assistant holds no key and the schedule names none: observer-service has Brainstorm AI
 * write the paper, unless the reader keeps a key list of their own (a kind 12000 of any
 * content: then it waits for that key to reach the Assistant). Their list is only looked for,
 * never opened.
 */
function Fallback({ brief, children }: { brief: boolean; children: React.ReactNode }) {
  const own = useAgentKeys();
  if (own.status === "loading") return null;
  if (own.status !== "none") return <>{children}</>;
  return brief ? null : <PlanLimit />;
}

function NoKey({ named, busy, onHouse }: { named: boolean; busy: boolean; onHouse?: () => void }) {
  return (
    <div className="space-y-2" data-testid="front-page-schedule-who-no-key">
      <p className="flex items-start gap-1.5 text-sm text-foreground">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <span>
          Your Assistant doesn't have {named ? "this AI key" : "an AI key"}, so it can't write your paper.{" "}
          <Link href={AI_SETTINGS} className="font-medium text-brand-primary underline dark:text-brand-link">
            Give it one
          </Link>
          {onHouse ? ", or use Brainstorm AI, included in your plan." : "."}
        </span>
      </p>
      {onHouse && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={onHouse}
          data-testid="front-page-schedule-who-use-house"
        >
          Use Brainstorm AI
        </Button>
      )}
    </div>
  );
}

/** A schedule set elsewhere, shown as written (NIP-FB: a client that can't show a cron leaves it unchanged). */
function ScheduleDetails({ schedule, now }: { schedule: ScheduledTask; now: number }) {
  const next = nextRunAt(schedule, now);
  return (
    <div className="space-y-1.5 text-sm text-muted-foreground" data-testid="front-page-schedule-details">
      <p className="text-foreground">Another app set these times. Change them there.</p>
      {schedule.cron && (
        <p>
          Written as{" "}
          <code className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">
            {schedule.cron}
          </code>
          {schedule.tz
            ? ` in ${schedule.tz}`
            : schedule.writtenTz
              ? ` in ${schedule.writtenTz}, a time zone this app doesn't know`
              : ", with no time zone"}
          .
        </p>
      )}
      {next !== null && <p>Next: {formatNext(next, now)}</p>}
    </div>
  );
}
