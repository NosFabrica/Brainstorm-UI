import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AlarmClock, AlertTriangle, Info, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ObserverSchedule } from "@/hooks/useObserverSchedule";
import { useAssistantAgentKeys } from "@/hooks/useAssistantAgentKeys";
import { useAgentKeys } from "@/hooks/useAgentKeys";
import { FEATURES } from "@/config/featureFlags";
import { useAiUsage } from "@/hooks/useAiUsage";
import { useNow } from "@/hooks/useNow";
import { aiUsageState, formatAiReset, type AiUsage } from "@/lib/aiUsage";
import { observerUrl } from "@/lib/frontPage/observerSite";
import { acceptObserverNotice, observerNoticeSeen } from "@/services/printJob";
import {
  emptyObserverSchedule,
  holdsObserverKey,
  namesHouse,
  observerKeyChoice,
  withHouseKey,
  withObserverModel,
  lastPrinted,
  missedOnSites,
  whoPrints,
  type PrintedEdition,
  type WhoPrints,
} from "@/lib/frontPage/observerSchedule";
import { cn } from "@/lib/utils";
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
import { FIRST_MORNING } from "@/lib/frontPage/firstRun";
import { updateObserverSchedule } from "@/services/observerSchedule";

/** What turning it on from nothing schedules: the same morning the first-run questions offer. */
const FIRST_SCHEDULE = FIRST_MORNING;

/** No event yet is a schedule that is off: turning it on writes the first one. */
const NONE = emptyObserverSchedule();

/** A save on its way: what it will make the schedule, and, once written, the event it wrote. */
interface Pending {
  doc: TaskTags;
  wrote?: { id: string; createdAt: number };
}

/** Where the reader gives their Assistant a key. */
const AI_SETTINGS = "/settings?tab=assistants&view=ai";
/** Where the reader sees what their plan's AI has used. */
const AI_USAGE = "/settings?tab=billing";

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

const NO_SITES: ScheduleSites = { reader: null, runner: null };
const KEEP = (doc: TaskTags) => doc;

/** The missed-morning re-ask: a minute after the last, doubling while the relays don't answer. */
const REASK_MS = 60_000;
const REASK_MAX_MS = 30 * 60_000;

/**
 * The Observer's morning paper, a NIP-FB scheduled task (quartz
 * `plans/2026-11-11-observer-site.md`): when it prints, who printed it last, and whether
 * a morning was missed. Whichever of the reader's Amethyst devices has "Print from this
 * device" on claims each morning; Brainstorm never does. Or, when the reader names it
 * ("Who prints"), their Brainstorm Assistant prints it (a NIP-FB runner): then the
 * status reads from the papers on the two sites, since the Assistant can't sign `ran`.
 *
 * Calm by default: one sentence, the last run, the switch. Tapping the card (or Edit)
 * opens the time and weekdays when the schedule is that simple, or what was written when
 * it isn't (NIP-FB: a simple editor edits only what it can show again).
 *
 * Memoized, and handed the page's one read of the schedule (`useObserverSchedule` keeps
 * its answer's identity until it changes): the page re-renders on every streamed chunk
 * while it prints, and none of that is this card's. What it shows is worked out once a
 * minute.
 */
export const MorningSchedule = memo(function MorningSchedule({
  schedule: state,
  reader = null,
  assistant = null,
  sites = NO_SITES,
  migrate = KEEP,
  keyNote = null,
}: {
  schedule: ObserverSchedule;
  /** Whose schedule it is: a `p` naming them is no runner. */
  reader?: string | null;
  /** The reader's Brainstorm Assistant (`ta_pubkey`); null without one, and then there's no choice of who prints. */
  assistant?: string | null;
  sites?: ScheduleSites;
  /** Added to every edit that changes something (the plan's migration of the remembered model). */
  migrate?: (doc: TaskTags) => TaskTags;
  /** About the key the morning prints with (a Routstr balance that may not cover it); shown while it runs. */
  keyNote?: React.ReactNode;
}) {
  const now = useNow(60_000);
  const zone = browserTimeZone();
  const held = state.status === "ready" ? state.doc : state.status === "none" ? NONE : null;
  const heldEvent = state.status === "ready" ? { id: state.eventId, createdAt: state.createdAt } : null;

  // What a save in flight will make it (lib/listEdits' idea: an overlay, never a cache
  // write). It stays until the update resolves AND the hook shows the event it wrote, or
  // a newer one: the save's own read adds events to the store, and an overlay that
  // dropped on any change would let a second save start mid-save.
  const [pending, setPending] = useState<Pending | null>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A failed save a retry may fix (a relay or the relay list didn't answer): Retry runs it again.
  const [retry, setRetry] = useState<(() => void) | null>(null);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const switchRef = useRef<HTMLButtonElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);
  // Focus follows the panel: into it on open (the time, or Done in the details), back to
  // Edit on close, so a keyboard or screen reader isn't left on a control that went away.
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open && !wasOpen.current) (timeRef.current ?? doneRef.current)?.focus();
    // Back to Edit, or to the switch when Edit went with the panel (the schedule turned off).
    else if (!open && wasOpen.current) (toggleRef.current ?? switchRef.current)?.focus();
    wasOpen.current = open;
  }, [open]);

  const landed =
    !!pending?.wrote &&
    !!heldEvent &&
    (heldEvent.id === pending.wrote.id || heldEvent.createdAt > pending.wrote.createdAt);
  useEffect(() => {
    if (landed) setPending(null);
  }, [landed]);
  const doc = (!landed && pending?.doc) || held;
  const schedule = useMemo(() => (doc ? readTask(doc, reader ?? undefined) : null), [doc, reader]);
  // The editor starts from what the relays hold, never from the overlay: a save that
  // fails leaves the reader's draft where it was.
  const heldSchedule = useMemo(() => (held ? readTask(held, reader ?? undefined) : null), [held, reader]);

  /**
   * Applies `change`, then `onSaved` once it is saved. One at a time. A failure a retry may
   * fix keeps both for Retry.
   */
  const save = async (
    change: (doc: TaskTags) => TaskTags,
    onSaved?: () => void,
    // An edit that changes nothing stays nothing: confirming what is shown writes no event.
    // Built once per edit, so Retry sends the very same change.
    write: (doc: TaskTags) => TaskTags = (d) => {
      const out = change(d);
      return out === d ? d : migrate(out);
    },
  ): Promise<boolean> => {
    if (!doc || saving.current) return false;
    let optimistic: TaskTags;
    try {
      optimistic = change(doc);
    } catch (err) {
      setError(err instanceof RangeError ? err.message : null);
      setRetry(null);
      return false;
    }
    saving.current = true;
    setBusy(true);
    setError(null);
    setRetry(null);
    setPending({ doc: optimistic });
    try {
      const outcome = await updateObserverSchedule(write);
      if (outcome.success) {
        setPending(
          outcome.id
            ? { doc: outcome.doc ?? optimistic, wrote: { id: outcome.id, createdAt: outcome.createdAt ?? 0 } }
            : null,
        );
        onSaved?.();
        return true;
      }
      setPending(null);
      if (!outcome.cancelled) {
        setError(outcome.error ?? "Couldn't save your schedule.");
        // Through the ref: Retry runs the save of the render it is pressed in, built on the
        // schedule as it is then, not on the copy this one read.
        if (outcome.retryable) setRetry(() => () => void saveRef.current(change, onSaved, write));
      }
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const saveRef = useRef(save);
  saveRef.current = save;

  const turn = (on: boolean) =>
    void save((d) => {
      const at = Date.now();
      const next = setEnabled(d, on, at);
      // On, with nothing to go by: every morning at six on this clock, to change from there.
      return on && readTask(d).cron === null ? setSimpleSchedule(next, FIRST_SCHEDULE, browserTimeZone(), at) : next;
    });

  const view = useMemo(
    () => (schedule ? describe(schedule, zone, now) : null),
    // `now` is a minute tick: this is worked out once a minute, not once a render.
    [schedule, zone, now],
  );

  // NIP-FB's missed-run warning, from what the relays said when they last answered: a
  // device that printed since then hasn't been heard from yet. When a morning comes due
  // after that, ask again before saying it was missed.
  const checkedAt = state.checkedAt;
  const namesRunner = !!schedule && schedule.runners.length > 0;
  const missed = useMemo(() => {
    if (!schedule || namesRunner || checkedAt === null || taskStatus(schedule, now) !== "scheduled") return null;
    return missedRun(schedule, Math.min(now, checkedAt));
  }, [schedule, namesRunner, now, checkedAt]);
  const who: WhoPrints | null = schedule ? whoPrints(schedule, assistant) : null;
  // The Assistant publishes the reader's Observer publicly, as its own site: naming it
  // waits for the same yes the first publish asks for, when the reader hasn't given it.
  const [asking, setAsking] = useState(false);
  const name = (next: "devices" | "assistant") =>
    void save((d) => setRunner(d, next === "assistant" ? assistant : null, Date.now()));
  const choose = (next: "devices" | "assistant") => {
    if (next === who || (next === "assistant" && !assistant)) return;
    if (next === "assistant" && !(reader && observerNoticeSeen(reader))) {
      setAsking(true);
      return;
    }
    setAsking(false);
    name(next);
  };
  const consent = (yes: boolean) => {
    setAsking(false);
    if (!yes || !reader) return;
    acceptObserverNotice(reader);
    name("assistant");
  };
  // The choice is offered to a reader with an Assistant, on a schedule this account reads.
  const canChoose = !!assistant && !!schedule && (state.status === "ready" || state.status === "none");
  const { refresh } = state;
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

  const ids = useId();
  const panelId = `${ids}-panel`;
  const zoneId = `${ids}-zone`;
  // Open only on a schedule that runs and that this account read. A time on some weekdays
  // (or none yet) opens the editor; anything else opens what was written.
  const canOpen = !!schedule && schedule.enabled && (state.status === "ready" || state.status === "none");
  const editable = canOpen && (!!view?.simple || schedule.cron === null);
  // Turned off (or unreadable) while open: the panel goes, and doesn't come back on its own.
  useEffect(() => {
    if (!canOpen && open) setOpen(false);
  }, [canOpen, open]);
  const base = useMemo(() => (heldSchedule ? localSimple(heldSchedule, zone, now) : null), [heldSchedule, zone, now]);
  const zoneNote =
    schedule?.tz && !sameZone(schedule.tz, zone, now)
      ? `Set on ${zoneLabel(schedule.tz)}${schedule.cron ? ` (${schedule.cron})` : ""}`
      : null;
  const panelZoneId = `${ids}-panel-zone`;
  const close = () => {
    setOpen(false);
    setError(null);
    setRetry(null);
  };

  return (
    <Card
      className={cn("p-4", canOpen && !open && "cursor-pointer")}
      data-testid="front-page-schedule"
      onClick={(e) => {
        // The card opens on a tap anywhere but its own controls.
        if (!canOpen || open || (e.target as Element).closest("button, input, a, [role=switch], [role=group]")) return;
        setOpen(true);
      }}
    >
      <div className="flex items-start gap-3">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground"
          aria-hidden="true"
        >
          <AlarmClock className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-medium text-foreground" data-testid="front-page-schedule-title">
            {view?.morning === false ? "Paper" : "Morning paper"}
          </h2>
          <p
            role="status"
            className="break-words text-sm text-muted-foreground"
            title={zoneNote ?? undefined}
            aria-describedby={zoneNote ? zoneId : undefined}
            data-testid="front-page-schedule-status"
          >
            <StatusLine state={state} view={view} />
          </p>
          {zoneNote && (
            <span id={zoneId} className="sr-only">
              {zoneNote}
            </span>
          )}
          {schedule &&
            state.status === "ready" &&
            (namesRunner ? (
              <RunnerLine schedule={schedule} who={who!} sites={sites} now={now} />
            ) : (
              <RunLine schedule={schedule} missed={missed} now={now} />
            ))}
          {schedule?.enabled && keyNote && <div className="mt-1 empty:hidden">{keyNote}</div>}
          {canChoose && (
            <WhoPrintsChoice
              who={who!}
              busy={busy}
              onChoose={choose}
              asking={asking && !!reader ? reader : null}
              onConsent={consent}
              schedule={schedule}
              // Brainstorm AI as the schedule's writer: the `key` param names it, and the model goes.
              onHouse={() => void save((d) => withObserverModel(withHouseKey(d), null))}
            />
          )}
          <p
            role="status"
            className="text-xs text-muted-foreground empty:hidden"
            data-testid="front-page-schedule-saving"
          >
            {busy && (
              <span className="mt-1 inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Saving…
              </span>
            )}
          </p>
          {canOpen && (
            <button
              ref={toggleRef}
              type="button"
              className="mt-1 text-xs font-medium text-brand-primary hover:underline focus-visible:underline focus-visible:outline-none"
              aria-expanded={open}
              // Only while it is there to point at.
              aria-controls={open ? panelId : undefined}
              onClick={() => (open ? close() : setOpen(true))}
              data-testid="front-page-schedule-edit"
            >
              {open ? "Close" : editable ? "Edit" : "Details"}
            </button>
          )}
        </div>
        {state.status === "locked" && (
          <Button size="sm" variant="secondary" onClick={state.reveal} data-testid="front-page-schedule-unlock">
            Unlock
          </Button>
        )}
        {state.status === "failed" && (
          <Button size="sm" variant="secondary" onClick={state.reveal} data-testid="front-page-schedule-retry">
            Retry
          </Button>
        )}
        {schedule && state.status !== "unreadable" && (
          <Switch
            ref={switchRef}
            checked={schedule.enabled}
            onCheckedChange={turn}
            disabled={busy}
            aria-label={view?.morning === false ? "Print on this schedule" : "Print each morning"}
            className="mt-1.5"
            data-testid="front-page-schedule-switch"
          />
        )}
      </div>

      {open && schedule?.enabled && (
        <div id={panelId} className="mt-3 space-y-2 sm:pl-12" data-testid="front-page-schedule-panel">
          {editable ? (
            <ScheduleEditor
              base={base}
              busy={busy}
              timeRef={timeRef}
              describedBy={zoneNote ? panelZoneId : undefined}
              onSave={(simple) =>
                void save(
                  (d) => editSimpleSchedule(d, simple, browserTimeZone(), Date.now()),
                  () => setOpen(false),
                )
              }
              onCancel={close}
            />
          ) : (
            <ScheduleDetails schedule={schedule} now={now} doneRef={doneRef} onDone={close} />
          )}
          {/* The details name the zone themselves; the editor's times are on this clock. */}
          {zoneNote && editable && (
            <p id={panelZoneId} className="text-xs text-muted-foreground">
              {zoneNote}
            </p>
          )}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground sm:pl-12"
          data-testid="front-page-schedule-error"
        >
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>
            {error}
            {retry && (
              <>
                {" "}
                <button
                  type="button"
                  className="font-medium text-brand-primary hover:underline focus-visible:underline focus-visible:outline-none"
                  onClick={retry}
                  disabled={busy}
                  data-testid="front-page-schedule-save-retry"
                >
                  Retry
                </button>
              </>
            )}
          </span>
        </p>
      )}
      {state.status === "failed" && !error && (
        <p className="mt-2 text-xs text-muted-foreground sm:pl-12" data-testid="front-page-schedule-failed">
          {state.error}
        </p>
      )}
    </Card>
  );
});

/** What the card says about a schedule, worked out once per schedule and minute. */
interface View {
  status: ReturnType<typeof taskStatus>;
  /** On the reader's clock, when the schedule is a time on some weekdays. */
  simple: LocalSimple | null;
  /** A schedule that isn't simple, in words; null when it can't be said plainly. */
  words: string | null;
  /** Every run before noon on the reader's clock; null when that can't be told. */
  morning: boolean | null;
}

function describe(schedule: ScheduledTask, zone: string, now: number): View {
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

function Raw({ cron }: { cron: string }) {
  return (
    <code
      className="break-all rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground"
      data-testid="front-page-schedule-cron"
    >
      {cron}
    </code>
  );
}

function StatusLine({ state, view }: { state: ObserverSchedule; view: View | null }) {
  if (state.status === "loading") return <>Checking…</>;
  if (state.status === "locked") return <>Encrypted to your account</>;
  if (state.status === "failed") return <>Couldn&apos;t open your schedule</>;
  if (state.status === "unreadable") return <>This account can&apos;t read the schedule</>;
  const schedule = state.status === "ready" ? state.schedule : null;
  if (!view) return <>Not scheduled</>;
  if (view.status === "off") return <>{schedule?.cron ? "Paused" : "Not scheduled"}</>;
  if (view.status === "no-schedule") return <>Choose a time</>;
  const cron = state.status === "ready" ? (state.schedule.cron ?? "") : "";
  if (view.status === "unreadable-schedule")
    return (
      <>
        On a schedule this app can&apos;t read: <Raw cron={cron} />
      </>
    );
  if (view.status === "never")
    return (
      <>
        On a schedule that never comes round: <Raw cron={cron} />
      </>
    );
  if (view.words) return <>{view.words}</>;
  if (!view.simple)
    return (
      <>
        On its own schedule: <Raw cron={cron} />
      </>
    );
  const time = <span className="whitespace-nowrap text-foreground">{formatTimeOfDay(view.simple.time)}</span>;
  const days = describeDays(view.simple.days);
  if (days === "every")
    return (
      <>
        Printed each {view.morning ? "morning" : "day"} at {time}
      </>
    );
  if (days === "weekdays") return <>Printed each weekday at {time}</>;
  if (days === "weekends") return <>Printed on weekends at {time}</>;
  return (
    <>
      Printed at {time} on {days}
    </>
  );
}

/**
 * Who printed it last and when (or that it never has), from what the printing device
 * wrote (`claim`, `ran`), and, unless paused, NIP-FB's warning for a missed morning.
 * Brainstorm writes neither.
 */
function RunLine({ schedule, missed, now }: { schedule: ScheduledTask; missed: { ran: number } | null; now: number }) {
  if (missed) {
    return (
      <p
        className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="front-page-schedule-missed"
      >
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        Not printed since {relativeDay(missed.ran, now)}
      </p>
    );
  }
  const last = lastRun(schedule);
  if (last) {
    return (
      <p className="mt-0.5 text-xs text-muted-foreground" data-testid="front-page-schedule-ran">
        Last printed{last.by ? ` by ${last.by}` : ""} {relativeDay(last.at, now)}, {formatClock(last.at)}
      </p>
    );
  }
  return (
    <p className="mt-0.5 text-xs text-muted-foreground" data-testid="front-page-schedule-ran">
      Not printed yet.
      {schedule.enabled && schedule.claim === null && (
        <span data-testid="front-page-schedule-device-hint">
          {" "}
          Turn on “Print from this device” in Amethyst to print it.
        </span>
      )}
    </p>
  );
}

/**
 * Who prints it and how it went, while the schedule names a runner. The runner can't sign
 * the reader's event, so this reads its paper instead (NIP-FB, Runner): the newest
 * `printedAt` on either site, and, unless paused, the 3-hour warning when the newest due
 * morning has a paper on neither. Both sites must have answered before anything is called
 * missed. More than one runner is a conflict: nobody prints.
 */
function RunnerLine({
  schedule,
  who,
  sites,
  now,
}: {
  schedule: ScheduledTask;
  who: WhoPrints;
  sites: ScheduleSites;
  now: number;
}) {
  if (who === "conflict") {
    return (
      <p
        className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="front-page-schedule-conflict"
      >
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        Conflict: {schedule.runners.length} keys are named to print it, so nobody does. Choose who prints.
      </p>
    );
  }
  if (who === "invalid") {
    return (
      <p
        className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="front-page-schedule-conflict"
      >
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        It names a runner that isn&apos;t a key, so nobody prints it. Choose who prints.
      </p>
    );
  }
  const reader = sites.reader ?? [];
  const runner = sites.runner ?? [];
  const last = lastPrinted(reader, runner);
  const answered = sites.reader !== null && sites.runner !== null;
  const due =
    answered && taskStatus(schedule, now) === "scheduled" ? missedOnSites(schedule, reader, runner, now) : null;
  const by = who === "assistant" ? "your Assistant" : "the key it names";
  if (due !== null) {
    return (
      <p
        className="mt-0.5 flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="front-page-schedule-missed"
      >
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        {last ? `Not printed since ${relativeDay(last.at, now)}` : `Not printed ${relativeDay(due, now)}`}
      </p>
    );
  }
  if (last) {
    return (
      <p className="mt-0.5 text-xs text-muted-foreground" data-testid="front-page-schedule-ran">
        Last printed{last.byRunner ? ` by ${by}` : ""}, {formatAgo(last.at, now)}
      </p>
    );
  }
  return (
    <p className="mt-0.5 text-xs text-muted-foreground" data-testid="front-page-schedule-ran">
      {answered
        ? "Not printed yet."
        : sites.runnerFailed
          ? "Couldn't check its papers: its relays didn't answer."
          : "Checking its papers…"}
    </p>
  );
}

/**
 * "Who prints": the reader's own devices, or their Brainstorm Assistant. Choosing the
 * Assistant names it in the schedule (a public `p`) and re-encrypts the private tags to
 * it; choosing devices removes it and encrypts to self. Brainstorm never prints either
 * way: this only changes the event and the status.
 */
function WhoPrintsChoice({
  who,
  busy,
  onChoose,
  asking = null,
  onConsent,
  schedule,
  onHouse,
}: {
  who: WhoPrints;
  busy: boolean;
  onChoose: (next: "devices" | "assistant") => void;
  /** The reader, while the "your Observer is public" notice waits for their answer. */
  asking?: string | null;
  onConsent?: (yes: boolean) => void;
  schedule?: ScheduledTask | null;
  /** Names Brainstorm AI as the schedule's writer (its `key` param). */
  onHouse?: () => void;
}) {
  const id = useId();
  const value = who === "devices" || who === "assistant" ? who : "";
  return (
    <div className="mt-2 space-y-1" data-testid="front-page-schedule-who">
      <div className="flex flex-wrap items-center gap-2">
        <span id={id} className="text-xs text-muted-foreground">
          Who prints
        </span>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={value}
          onValueChange={(v) => {
            if (v === "devices" || v === "assistant") onChoose(v);
          }}
          disabled={busy}
          aria-labelledby={id}
          className="flex-wrap justify-start gap-1"
        >
          {(
            [
              ["devices", "My devices"],
              ["assistant", "My Brainstorm Assistant"],
            ] as const
          ).map(([v, label]) => (
            <ToggleGroupItem
              key={v}
              value={v}
              className={cn(
                "h-8 px-2.5 text-xs",
                "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                "data-[state=on]:border-brand-primary data-[state=on]:bg-brand-primary data-[state=on]:text-white",
                "data-[state=on]:hover:bg-brand-primary-hover data-[state=on]:hover:text-white",
              )}
              data-testid={`front-page-schedule-who-${v}`}
            >
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {who === "devices" && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-schedule-who-note">
          It prints from whichever of your devices runs Amethyst with printing on. Your Assistant prints it even when
          they are all off.
        </p>
      )}
      {who === "assistant" && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-schedule-who-note">
          {FEATURES.observerFallback ? (
            // Its key, or Brainstorm's model without one: the line under this one says which.
            <>It prints even when your devices are off.</>
          ) : (
            <>
              It prints with keys you{" "}
              <Link href={AI_SETTINGS} className="font-medium text-brand-primary hover:underline">
                give it
              </Link>
              , even when your devices are off.
            </>
          )}
        </p>
      )}
      {who === "assistant" && schedule && <AssistantKeyCheck schedule={schedule} busy={busy} onHouse={onHouse} />}
      {asking && (
        <div
          className="mt-1 space-y-2 rounded-lg border border-border p-3 text-xs text-muted-foreground"
          role="group"
          aria-label="Your Observer is public"
          data-testid="front-page-schedule-who-consent"
        >
          <p>
            <span className="font-medium text-foreground">Your Assistant publishes your Observer.</span> Anyone can read{" "}
            <a
              href={observerUrl(asking)}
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
              onClick={() => onConsent?.(false)}
              data-testid="front-page-schedule-who-consent-later"
            >
              Not now
            </Button>
            <Button size="sm" onClick={() => onConsent?.(true)} data-testid="front-page-schedule-who-consent-ok">
              Let it print
            </Button>
          </div>
        </div>
      )}
      {who === "other" && (
        <p className="text-xs text-muted-foreground" data-testid="front-page-schedule-who-other">
          Another key is named to print it.
        </p>
      )}
    </div>
  );
}

/**
 * Whether the Assistant holds the key the schedule names (its own NIP-FA list, from the AI
 * Model tab's endpoint): it prints with its keys, never the reader's. Said only when its
 * list was read; a locked or unreachable list says nothing here.
 */
function AssistantKeyCheck({
  schedule,
  busy,
  onHouse,
}: {
  schedule: ScheduledTask;
  busy: boolean;
  onHouse?: () => void;
}) {
  const keys = useAssistantAgentKeys();
  // Offered where the Observer service writes with it (its fallback writer, through the server's
  // metered gateway), whether or not Brainstorm AI answers the reader in this tab: that is the
  // server's reader route, a separate switch, and this print never goes through it.
  const toHouse = FEATURES.observerFallback && onHouse ? { busy, onHouse } : null;
  if (namesHouse(schedule))
    return (
      <PlanLimit schedule={schedule}>
        <HouseCheck />
      </PlanLimit>
    );
  if (keys.status !== "ready" || holdsObserverKey(schedule, keys.keys)) return null;
  if (FEATURES.observerFallback && !observerKeyChoice(schedule))
    return <FallbackCheck schedule={schedule} toHouse={toHouse} />;
  return <NoKeyWarning schedule={schedule} toHouse={toHouse} />;
}

/** Naming Brainstorm AI as the schedule's writer, where it's offered. */
type ToHouse = { busy: boolean; onHouse: () => void } | null;

/**
 * The Assistant holds no key and the schedule names none: observer-service has Brainstorm AI
 * write the paper, run by GetSoundAI, unless the reader keeps a key list of their own
 * (a kind 12000 of any content: then it waits for that key to reach the Assistant, and the
 * warning stands). Their own list is only looked for, never opened. Said before the first
 * paper. It says what writes the paper, as HouseCheck does, not that a key is missing:
 * Brainstorm AI is the default, and readers know it by that name alone.
 */
function FallbackCheck({ schedule, toHouse = null }: { schedule: ScheduledTask; toHouse?: ToHouse }) {
  const own = useAgentKeys();
  if (own.status === "loading") return null;
  // A list of their own the service can't read: it writes with Brainstorm AI only by name.
  if (own.status !== "none") return <NoKeyWarning schedule={null} toHouse={toHouse} />;
  return (
    <PlanLimit schedule={schedule}>
      <p
        className="flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="front-page-schedule-who-fallback"
      >
        <Info className="mt-px h-3.5 w-3.5 shrink-0 text-brand-primary" aria-hidden="true" />
        <span>
          Brainstorm AI writes your paper, once a day, counted against your plan.{" "}
          <Link href={AI_SETTINGS} className="font-medium text-brand-primary hover:underline">
            Use your own model
          </Link>
          .
        </span>
      </p>
    </PlanLimit>
  );
}

/**
 * The schedule names Brainstorm AI (its `key` param is HOUSE_KEY_URL): observer-service
 * writes the paper through the metered gateway, on the reader's plan, whatever keys the
 * Assistant or the reader hold. Said like FallbackCheck, since the same runner sees it.
 */
function HouseCheck() {
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="front-page-schedule-who-house">
      <Info className="mt-px h-3.5 w-3.5 shrink-0 text-brand-primary" aria-hidden="true" />
      <span>Brainstorm AI writes your paper, once a day, counted against your plan.</span>
    </p>
  );
}

/** What a plan with little or no Brainstorm AI left means for the next paper; null while there is enough. */
function planLimit(usage: AiUsage): string | null {
  switch (aiUsageState(usage)) {
    case "none":
      return "Your plan doesn't include Brainstorm AI, so your paper won't print.";
    case "over": {
      const reset = formatAiReset(usage.resetsAt);
      return `You've used the Brainstorm AI your plan includes, so your paper won't print ${reset ? `before ${reset}` : "for now"}.`;
    }
    case "near":
      return "Brainstorm AI writes your paper, but you've used most of what your plan includes, so the next one may not print.";
    case "under":
    case "uncapped":
      return null;
  }
}

/**
 * In place of who writes the paper, once the reader's plan has no Brainstorm AI left for it: the
 * service can't tell them (it has nowhere to write why a morning was skipped), so a paper that
 * didn't come would only read as missed. From the same usage the meter in Settings › Billing shows.
 */
function PlanLimit({ schedule, children }: { schedule: ScheduledTask; children: React.ReactNode }) {
  const { usage } = useAiUsage();
  // Paused: no paper is coming, so there is none to warn about.
  const limit = schedule.enabled && usage ? planLimit(usage) : null;
  if (!limit) return <>{children}</>;
  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground" data-testid="front-page-schedule-limit">
      <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <span>
        {limit}{" "}
        <Link href={AI_SETTINGS} className="font-medium text-brand-primary hover:underline">
          Use your own model
        </Link>{" "}
        or{" "}
        <Link href={AI_USAGE} className="font-medium text-brand-primary hover:underline">
          see your usage
        </Link>
        .
      </span>
    </p>
  );
}

function NoKeyWarning({ schedule, toHouse = null }: { schedule: ScheduledTask | null; toHouse?: ToHouse }) {
  return (
    <div className="space-y-1">
      <p
        className="flex items-start gap-1.5 text-xs text-muted-foreground"
        data-testid="front-page-schedule-who-no-key"
      >
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <span>
          Your Assistant doesn&apos;t have {observerKeyChoice(schedule) ? "this key" : "a key"}:{" "}
          <Link href={AI_SETTINGS} className="font-medium text-brand-primary hover:underline">
            give it one
          </Link>
          {toHouse ? ", or let Brainstorm AI write it, counted against your plan." : "."}
        </span>
      </p>
      {toHouse && (
        <Button
          size="sm"
          variant="outline"
          disabled={toHouse.busy}
          onClick={toHouse.onHouse}
          data-testid="front-page-schedule-who-use-house"
        >
          Use Brainstorm AI
        </Button>
      )}
    </div>
  );
}

/** A schedule set elsewhere, shown as written (NIP-FB: a client that can't show a cron leaves it unchanged). */
function ScheduleDetails({
  schedule,
  now,
  doneRef,
  onDone,
}: {
  schedule: ScheduledTask;
  now: number;
  doneRef: React.Ref<HTMLButtonElement>;
  onDone: () => void;
}) {
  const next = nextRunAt(schedule, now);
  return (
    <div className="space-y-1.5 text-xs text-muted-foreground">
      {schedule.cron && (
        <p>
          Written as <Raw cron={schedule.cron} />
          {schedule.tz ? (
            <> in {schedule.tz}</>
          ) : schedule.writtenTz ? (
            <> in {schedule.writtenTz}, a time zone this app doesn&apos;t know</>
          ) : (
            <>, with no time zone</>
          )}
        </p>
      )}
      {next !== null && <p>Next: {formatNext(next, now)}</p>}
      <p className="flex flex-wrap items-center justify-between gap-2">
        <span>Set in another app: change it there.</span>
        <Button
          ref={doneRef}
          size="sm"
          variant="ghost"
          className="h-8 px-2"
          onClick={onDone}
          data-testid="front-page-schedule-done"
        >
          Done
        </Button>
      </p>
    </div>
  );
}

const sameSimple = (a: LocalSimple, b: LocalSimple) =>
  a.time === b.time && a.days.length === b.days.length && a.days.every((d) => b.days.includes(d));

/**
 * The time and weekdays on the reader's own clock, saved together with Save (each save is
 * a signed event). The draft follows the schedule only while the reader hasn't changed it:
 * a save that fails, or another device's edit landing, leaves their edit where it was.
 */
function ScheduleEditor({
  base,
  busy,
  timeRef,
  describedBy,
  onSave,
  onCancel,
}: {
  base: LocalSimple | null;
  busy: boolean;
  timeRef: React.Ref<HTMLInputElement>;
  /** The note saying whose clock the schedule keeps, when it isn't this one. */
  describedBy?: string;
  onSave: (simple: LocalSimple) => void;
  onCancel: () => void;
}) {
  const current = base ?? { time: "", days: [...WEEKDAYS] };
  const [draft, setDraft] = useState<LocalSimple>(current);
  const synced = useRef(current);
  const currentKey = `${current.time}|${current.days.join(",")}`;
  useEffect(() => {
    // Untouched: follow the schedule. Touched: it is the reader's, until they save or cancel.
    setDraft((d) => (sameSimple(d, synced.current) ? current : d));
    synced.current = current;
  }, [currentKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !sameSimple(draft, current);
  const canSave = dirty && !!draft.time && draft.days.length > 0 && !busy;
  const commit = () => {
    if (canSave) onSave(draft);
  };
  return (
    <div className="space-y-2" data-testid="front-page-schedule-editor">
      <div className="flex items-center gap-2">
        <Input
          ref={timeRef}
          type="time"
          aria-describedby={describedBy}
          value={draft.time}
          onChange={(e) => setDraft((d) => ({ ...d, time: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
          }}
          disabled={busy}
          aria-label="Time"
          className="h-10 w-32 sm:h-9"
          data-testid="front-page-schedule-time"
        />
        <Button
          size="sm"
          className="h-10 sm:h-9"
          onClick={commit}
          disabled={!canSave}
          data-testid="front-page-schedule-save"
        >
          Save
        </Button>
        <Button size="sm" variant="ghost" className="h-10 sm:h-9" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
      <ToggleGroup
        type="multiple"
        variant="outline"
        value={draft.days}
        onValueChange={(days) => setDraft((d) => ({ ...d, days: WEEKDAYS.filter((w) => days.includes(w)) }))}
        disabled={busy}
        aria-label="Days"
        className="grid max-w-xs grid-cols-7 gap-1 sm:flex sm:max-w-none sm:justify-start"
        data-testid="front-page-schedule-days"
      >
        {WEEK_ORDER.map((day) => (
          <ToggleGroupItem
            key={day}
            value={day}
            aria-label={weekdayName(day, "long")}
            className={cn(
              "h-10 w-full min-w-0 px-0 text-xs sm:h-8 sm:w-8",
              "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
              "data-[state=on]:border-brand-primary data-[state=on]:bg-brand-primary data-[state=on]:text-white",
              "data-[state=on]:hover:bg-brand-primary-hover data-[state=on]:hover:text-white",
            )}
            data-testid={`front-page-schedule-day-${day}`}
          >
            {weekdayName(day, "narrow")}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}
