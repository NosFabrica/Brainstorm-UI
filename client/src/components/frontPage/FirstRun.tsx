import { useEffect, useId, useMemo, useRef, useState } from "react";
import * as RadioGroup from "@radix-ui/react-radio-group";
import { Link } from "wouter";
import { Bot, Check, KeyRound, Loader2, Info, MonitorSmartphone, Printer, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FEATURES } from "@/config/featureFlags";
import { HOUSE_NAME } from "@/lib/houseModel";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ListField } from "@/components/frontPage/ListField";
import { useTeamListed, useTeamSuggestions } from "@/hooks/useTeamSuggestions";
import { Where } from "@/components/frontPage/Where";
import { MASTHEAD } from "@/lib/frontPage/edition";
import {
  FIRST_ANSWERS,
  firstRunSummary,
  type FirstRunAnswers,
  type FirstRunPrinter,
  type FirstRunWriter,
} from "@/lib/frontPage/firstRun";
import { observerUrl } from "@/lib/frontPage/observerSite";
import { MOTTO_MAX, NAME_MAX, oneLine } from "@/lib/frontPage/readerSettings";
import { checkReaderInterest } from "@/services/interestCheck";
import { Nameplate } from "@/components/frontPage/Nameplate";
import { formatTimeOfDay } from "@/lib/scheduledTasks";
import { acceptObserverNotice, observerNoticeSeen } from "@/services/printJob";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

const STEPS = ["Where", "Teams", "Topics", "Who prints", "When", "Name"] as const;
const WHO = STEPS.indexOf("Who prints");
const AI_SETTINGS = "/settings?tab=assistants&view=ai";

/** Ideas under "What do you love reading about?". */
const TOPIC_IDEAS = [
  "Food",
  "Music",
  "Travel",
  "Health",
  "Books",
  "Art",
  "History",
  "Nature",
  "Space",
  "Photography",
  "Bitcoin",
  "Nostr",
  "AI",
];

interface Way {
  title: string;
  line: string;
  icon: typeof Bot;
}

const PRINTERS: Record<FirstRunPrinter, Way> = {
  assistant: {
    title: "My Brainstorm Assistant",
    line: "Prints every morning, with every device of yours switched off.",
    icon: Bot,
  },
  devices: {
    title: "My devices",
    line: "Whichever of your devices runs Amethyst with printing on prints it each morning.",
    icon: MonitorSmartphone,
  },
  ask: { title: "Only when I ask", line: "Press Print here whenever you want one. Nothing recurring.", icon: Printer },
};

/** Who writes what the Assistant prints, where Brainstorm's service can (`FEATURES.observerFallback`). */
const WRITERS: Record<FirstRunWriter, Way> = {
  house: { title: HOUSE_NAME, line: "Writes it once a day, counted against your plan.", icon: Sparkles },
  own: {
    title: "My own model",
    line: "With a key you give your Assistant, once your paper is set.",
    icon: KeyRound,
  },
};

export type FoundOutcome = { ok: true } | { ok: false; error?: string | null };

/**
 * The questions before a reader's first paper, one a screen: where they are, their teams,
 * what they love reading about, who prints, when and who can read it, and a name for the
 * paper. Every one can be skipped, and the whole of it left ("Skip setup").
 *
 * Nothing is written until the last screen: "Found my paper" hands every answer to
 * `onFound`, which writes them to the schedule in one edit (lib/frontPage/firstRun), so
 * founding is one signature. Where Brainstorm AI can write the scheduled paper, who prints
 * starts as the Assistant with Brainstorm AI, each behind Change, and waits only for the
 * reader's yes to a public Observer; until then nobody is named. Beside the questions a sketch of the paper fills in as they
 * are answered. A paper printed here uses the teams, the topics and the name
 * (lib/frontPage/interests, services/printJob); the Assistant's print and Amethyst's don't
 * read them yet, and each of those questions says so.
 */
export function FirstRun({
  reader,
  assistant,
  onFound,
  onSkip,
  onDone,
}: {
  reader: string;
  /** The reader's Brainstorm Assistant; null without one, and then it isn't offered. */
  assistant: string | null;
  /** Writes the answers. A refusal with no `error` is the reader turning the signature down. */
  onFound: (answers: FirstRunAnswers) => Promise<FoundOutcome>;
  /** Leave without answering: nothing is written. */
  onSkip: () => void;
  /** After founding: on to the paper. */
  onDone: () => void;
}) {
  const suggestTeams = useTeamSuggestions();
  const teamListed = useTeamListed();
  const [answers, setAnswers] = useState<FirstRunAnswers>(() => ({
    ...FIRST_ANSWERS,
    // The Assistant publishes the reader's Observer: it starts chosen only for a reader
    // who has already said yes to a public one.
    printer: assistant && observerNoticeSeen(reader) ? "assistant" : "ask",
    writer: FEATURES.observerFallback ? "house" : "own",
  }));
  const set = (patch: Partial<FirstRunAnswers>) => setAnswers((a) => ({ ...a, ...patch }));
  // Each team and topic is checked as it is added: what a print would find for it this week.
  const check = useMemo(
    // eslint-disable-next-line no-restricted-syntax -- relay probe: how many posts a print would find for a name; a count is kept, no event
    () => (item: string, signal: AbortSignal) => checkReaderInterest(reader, item, signal),
    [reader],
  );
  const [step, setStep] = useState(0);
  const [asking, setAsking] = useState(false);
  // The Assistant and Brainstorm AI, ready to go, until the reader presses Change or Not now.
  const [choosing, setChoosing] = useState({ printer: false, writer: false });
  const ready = !!assistant && FEATURES.observerFallback && !choosing.printer;
  const consenting = asking || (ready && answers.printer !== "assistant");
  const nextRef = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [founded, setFounded] = useState(false);
  // Answering takes the notice away, and Next comes in its place: a keyboard goes on from there.
  useEffect(() => {
    if (answered.current && !consenting) nextRef.current?.focus();
    answered.current = false;
  }, [consenting]);
  const whoId = useId();
  const writesId = useId();
  const timeId = useId();
  const publishId = useId();
  const last = step === STEPS.length - 1;

  const choosePrinter = (next: FirstRunPrinter) => {
    if (next === "assistant" && !observerNoticeSeen(reader)) {
      setAsking(true);
      return;
    }
    setAsking(false);
    set({ printer: next });
  };
  const consent = (yes: boolean) => {
    answered.current = true;
    setAsking(false);
    if (!yes) {
      setChoosing((c) => ({ ...c, printer: true }));
      return;
    }
    acceptObserverNotice(reader);
    set({ printer: "assistant" });
  };
  const go = (to: number) => {
    setAsking(false);
    setError(null);
    setStep(to);
  };
  const found = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    let outcome: FoundOutcome;
    try {
      outcome = await onFound(answers);
    } catch {
      outcome = { ok: false, error: "Couldn't save it to your schedule." };
    }
    setSaving(false);
    if (outcome.ok) setFounded(true);
    else setError(outcome.error ?? null);
  };

  const notYet = (
    <p className="mt-3 text-sm text-muted-foreground" data-testid="first-run-not-yet">
      Papers you print here use this, so it shows in a paper you publish. Your Assistant and Amethyst don't use it yet.
    </p>
  );
  const printers: FirstRunPrinter[] = assistant ? ["assistant", "devices", "ask"] : ["devices", "ask"];
  const scheduled = answers.printer !== "ask";

  const questions: { title: string; help: string; body: React.ReactNode }[] = [
    {
      title: "Where are you?",
      help: "A city. It is for your weather, and picks °F or °C.",
      body: (
        <Where
          place={answers.place}
          schedule="readable"
          saving={saving}
          error={null}
          onChoose={(place) => set({ place })}
        />
      ),
    },
    {
      title: "Which teams do you follow?",
      help: "For a box of what the people you trust said about them. Skip it if sport isn't your thing.",
      body: (
        <>
          <ListField
            large
            label="Teams"
            items={answers.teams}
            onChange={(teams) => set({ teams })}
            placeholder="A team you follow"
            disabled={saving}
            check={check}
            suggest={suggestTeams}
            listed={teamListed}
          />
          {notYet}
        </>
      ),
    },
    {
      title: "What do you love reading about?",
      help: "For a band of its own on the paper per topic, filled from the people you trust.",
      body: (
        <>
          <ListField
            large
            label="Topics"
            items={answers.topics}
            onChange={(topics) => set({ topics })}
            placeholder="A topic"
            ideas={TOPIC_IDEAS}
            disabled={saving}
            check={check}
          />
          {notYet}
        </>
      ),
    },
    {
      title: "Who prints it?",
      help: "You can change this any morning.",
      body: (
        <div className="space-y-2">
          {ready ? (
            <div
              className="divide-y divide-border rounded-xl border border-border bg-card"
              data-testid="first-run-default"
            >
              <Settled
                way={PRINTERS.assistant}
                change="Change who prints"
                onChange={() => setChoosing((c) => ({ ...c, printer: true }))}
                disabled={saving}
              />
              {!choosing.writer && (
                <Settled
                  way={WRITERS[answers.writer]}
                  change="Change who writes"
                  onChange={() => setChoosing((c) => ({ ...c, writer: true }))}
                  disabled={saving}
                />
              )}
            </div>
          ) : (
            <Ways
              id={whoId}
              label="Who prints it?"
              ways={PRINTERS}
              keys={printers}
              recommended="assistant"
              value={answers.printer}
              onChoose={choosePrinter}
              disabled={saving}
              testId="first-run-printer"
            />
          )}
          {FEATURES.observerFallback && (ready ? choosing.writer : answers.printer === "assistant") && (
            <div className="pt-3" data-testid="first-run-writer">
              <p className="mb-2 text-sm font-medium text-foreground">Who writes it?</p>
              <Ways
                id={writesId}
                label="Who writes it?"
                ways={WRITERS}
                keys={["house", "own"]}
                recommended="house"
                value={answers.writer}
                onChoose={(writer) => set({ writer })}
                disabled={saving}
                testId="first-run-writer"
              />
            </div>
          )}
          {consenting && (
            <div
              className="space-y-2 rounded-lg border border-border p-3 text-sm text-muted-foreground"
              role="group"
              aria-label="Your Observer is public"
              data-testid="first-run-consent"
            >
              <p>
                <span className="font-medium text-foreground">Your Assistant publishes your Observer.</span> Anyone can
                read{" "}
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
                <Button size="sm" variant="ghost" onClick={() => consent(false)}>
                  Not now
                </Button>
                <Button size="sm" onClick={() => consent(true)}>
                  Let it print
                </Button>
              </div>
            </div>
          )}
          {answers.printer === "assistant" && !FEATURES.observerFallback && (
            <p className="text-sm text-muted-foreground" data-testid="first-run-keys">
              It prints with keys you{" "}
              <Link href={AI_SETTINGS} className="font-medium text-brand-primary hover:underline">
                give it
              </Link>
              , and each morning's paper is paid from them.
            </p>
          )}
        </div>
      ),
    },
    {
      title: scheduled ? "When, and who can read it?" : "Who can read it?",
      help: "Your answers are saved in your schedule, encrypted. Only you and whoever prints for you can read them.",
      body: (
        <div className="space-y-4">
          {scheduled && (
            <div className="flex items-center justify-between gap-3">
              <label htmlFor={timeId} className="text-sm font-medium text-foreground">
                Every morning at
              </label>
              <Input
                id={timeId}
                type="time"
                className="h-11 w-32 text-base"
                value={answers.time}
                onChange={(e) => set({ time: e.target.value || FIRST_ANSWERS.time })}
                disabled={saving}
              />
            </div>
          )}
          <div className="flex items-start justify-between gap-3">
            <label htmlFor={publishId} className="text-sm font-medium text-foreground">
              Publish each paper to my Observer site
              <span className="block font-normal text-muted-foreground">
                On: anyone can read the papers there. Off: only you see them.
              </span>
            </label>
            <Switch
              id={publishId}
              checked={answers.publish}
              onCheckedChange={(publish) => set({ publish })}
              disabled={saving}
            />
          </div>
        </div>
      ),
    },
    {
      title: "What is your paper called?",
      help: `Optional. Leave the name empty and it stays "${MASTHEAD}"; leave the tagline empty and your paper writes its own.`,
      body: (
        <div className="space-y-3">
          <Nameplate name={oneLine(answers.name, NAME_MAX)} motto={oneLine(answers.motto, MOTTO_MAX)} />
          <Input
            className="h-12 text-base"
            value={answers.name}
            maxLength={NAME_MAX}
            onChange={(e) => set({ name: e.target.value })}
            placeholder={MASTHEAD}
            aria-label="Paper's name"
            autoComplete="off"
            disabled={saving}
          />
          <Input
            className="h-12 text-base"
            value={answers.motto}
            maxLength={MOTTO_MAX}
            onChange={(e) => set({ motto: e.target.value })}
            placeholder="A tagline, under the name"
            aria-label="Tagline"
            autoComplete="off"
            disabled={saving}
          />
          {notYet}
        </div>
      ),
    },
  ];
  const q = questions[step];

  return (
    <div
      className={cn(
        pageWidth("standard"),
        "grid flex-1 items-start gap-x-12 gap-y-10 pb-24 pt-8 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-center",
      )}
      data-testid="front-page-first-run"
    >
      <section className="min-w-0">
        {founded ? (
          <div data-testid="first-run-done">
            <Chip tone="emerald" icon={Check}>
              Saved to your schedule
            </Chip>
            <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground">
              Your paper is set.
            </h1>
            <p className="mt-2 text-muted-foreground" data-testid="first-run-summary">
              {firstRunSummary(answers)} Change any of it from "Your paper" on the page.
            </p>
            {FEATURES.observerFallback && answers.printer === "assistant" && answers.writer === "own" && (
              <p className="mt-2 text-sm text-muted-foreground">
                It needs a key before it can print.{" "}
                <Link href={AI_SETTINGS} className="font-medium text-brand-primary hover:underline">
                  Give your Assistant a key
                </Link>
                .
              </p>
            )}
            <Button className="mt-6" onClick={onDone}>
              Go to your paper
            </Button>
          </div>
        ) : (
          <>
            <div className="mb-6 flex items-center gap-3">
              <nav aria-label={`Step ${step + 1} of ${STEPS.length}`} className="flex flex-1 items-center gap-1.5">
                {STEPS.map((name, i) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => go(i)}
                    disabled={saving}
                    aria-current={i === step ? "step" : undefined}
                    // The bar is 4px tall: the padding is what a finger presses.
                    className="group -my-2.5 flex flex-1 flex-col gap-1.5 py-2.5 text-left"
                  >
                    <span className={cn("h-1 rounded-full", i <= step ? "bg-brand-accent" : "bg-border")} />
                    <span
                      className={cn(
                        "hidden text-xs sm:block",
                        i === step ? "font-semibold text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {name}
                    </span>
                  </button>
                ))}
              </nav>
            </div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {q.title}
            </h1>
            <p className="mb-6 mt-2 text-muted-foreground">{q.help}</p>
            {q.body}
            {error && (
              <p className="mt-4 text-sm text-amber-700 dark:text-amber-400" role="alert">
                Not saved: {error}
              </p>
            )}
            <div className="mt-8 flex flex-wrap items-center gap-2">
              {step > 0 && (
                <Button variant="ghost" onClick={() => go(step - 1)} disabled={saving}>
                  Back
                </Button>
              )}
              {last ? (
                <Button onClick={() => void found()} disabled={saving} className="min-w-36">
                  {saving ? (
                    <>
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden="true" /> Founding…
                    </>
                  ) : (
                    "Found my paper"
                  )}
                </Button>
              ) : (
                // The notice's own buttons are the way on while it asks.
                !(step === WHO && consenting) && (
                  <Button ref={nextRef} onClick={() => go(step + 1)} className="min-w-28">
                    Next
                  </Button>
                )
              )}
              <button
                type="button"
                className="-mr-2 ml-auto inline-flex min-h-10 items-center px-2 text-sm text-muted-foreground hover:text-foreground hover:underline disabled:opacity-50"
                onClick={onSkip}
                disabled={saving}
              >
                Skip setup
              </button>
            </div>
          </>
        )}
      </section>
      <PaperSketch answers={answers} step={founded ? -1 : step} />
    </div>
  );
}

/** A choice already made for the reader, with the way to make another. */
function Settled({
  way: { title, line, icon: Icon },
  change,
  onChange,
  disabled,
}: {
  way: Way;
  change: string;
  onChange: () => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-start gap-3 p-3.5">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-foreground">{title}</span>
        <span className="block text-sm text-muted-foreground">{line}</span>
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="-mr-1.5 shrink-0"
        onClick={onChange}
        disabled={disabled}
        aria-label={change}
      >
        Change
      </Button>
    </div>
  );
}

/** One question's answers as cards, one of them picked. */
function Ways<K extends string>({
  id,
  label,
  ways,
  keys,
  recommended,
  value,
  onChoose,
  disabled,
  testId,
}: {
  id: string;
  label: string;
  ways: Record<K, Way>;
  keys: readonly K[];
  recommended: K;
  value: K;
  onChoose: (key: K) => void;
  disabled: boolean;
  testId: string;
}) {
  return (
    <>
      <span id={id} className="sr-only">
        {label}
      </span>
      <RadioGroup.Root
        value={value}
        onValueChange={(v) => onChoose(v as K)}
        aria-labelledby={id}
        disabled={disabled}
        className="grid gap-2"
      >
        {keys.map((key) => {
          const { title, line, icon: Icon } = ways[key];
          const on = value === key;
          return (
            <RadioGroup.Item
              key={key}
              value={key}
              className={cn(
                "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                on
                  ? "border-brand-accent bg-brand-accent/5 ring-1 ring-brand-accent"
                  : "border-border hover:border-brand-accent/40",
              )}
              data-testid={`${testId}-${key}`}
            >
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                  {title}
                  {key === recommended && <Chip tone="emerald">Recommended</Chip>}
                </span>
                <span className="block text-sm text-muted-foreground">{line}</span>
              </span>
              {on && <Check className="mt-1 h-4 w-4 shrink-0 text-brand-accent" aria-hidden="true" />}
            </RadioGroup.Item>
          );
        })}
      </RadioGroup.Root>
    </>
  );
}

/**
 * A small front page that fills in as the questions are answered, the part the current
 * question is about outlined. A sketch of where each answer is meant to land, and it says so:
 * it is not what any printer prints today.
 */
function PaperSketch({ answers: a, step }: { answers: FirstRunAnswers; step: number }) {
  const lit = (n: number) => (step === n ? "outline outline-2 outline-offset-4 outline-brand-accent" : "");
  const ghost = "h-2 rounded-sm bg-border";
  const lines = (widths: string[]) => widths.map((w, i) => <div key={i} className={cn(ghost, w)} />);
  const label = "text-[10px] font-medium uppercase tracking-wider text-muted-foreground";
  const empty = "mt-1 text-xs text-muted-foreground";
  const today = new Date().toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
  return (
    <figure aria-label="A sketch of your paper" className="m-0 min-w-0">
      <p className={cn(label, "mb-2")}>Where it lands in your paper</p>
      <div className="rounded-lg border border-border bg-card px-4 pb-5 pt-4 text-[13px] shadow-sm sm:px-5">
        <div className={cn(label, "flex items-center justify-between gap-3 whitespace-nowrap")}>
          <span className="truncate">{today}</span>
          <span className={cn("px-1", lit(4))}>{a.printer === "ask" ? "On demand" : formatTimeOfDay(a.time)}</span>
        </div>
        <div className="mt-1.5 h-0.5 bg-gradient-to-r from-brand-primary to-brand-accent" />
        <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 pt-2.5">
          <div
            className={cn(
              "min-w-0 break-words font-serif text-3xl font-black leading-none tracking-tight text-foreground sm:text-4xl",
              lit(5),
            )}
            data-testid="first-run-sketch-name"
          >
            {a.name.trim() || MASTHEAD}
          </div>
          <div className={cn("rounded border border-border px-2.5 py-1.5 text-center", lit(0))}>
            <div className={label}>Weather</div>
            <div className="font-serif text-base font-bold leading-tight text-foreground">
              {a.place ? a.place.name.split(",")[0] : <span className="text-muted-foreground">Your city</span>}
            </div>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-[1.6fr_1fr] gap-4 border-t border-foreground/70 pt-3">
          <div className="space-y-1.5">
            <div className={label}>The lead</div>
            <div className="font-serif text-base font-bold leading-tight text-foreground sm:text-lg">
              What your network said in the last 24 hours
            </div>
            {lines(["w-full", "w-11/12", "w-full", "w-4/5"])}
          </div>
          <div className={cn("border-l border-border pl-3", lit(1))} data-testid="first-run-sketch-teams">
            <div className={label}>Your teams</div>
            {a.teams.length ? (
              a.teams.map((team) => (
                <div key={team} className="border-b border-border py-1 last:border-b-0">
                  <div className="break-words font-serif font-bold leading-tight text-foreground">{team}</div>
                  <div className={cn(ghost, "mt-1 w-2/3")} />
                </div>
              ))
            ) : (
              <div className={empty}>What your network said about your teams</div>
            )}
          </div>
        </div>
        <div className={cn("mt-4 border-t border-border pt-2.5", lit(2))} data-testid="first-run-sketch-topics">
          <div className={label}>Your topics</div>
          {a.topics.length ? (
            <div className="mt-1.5 grid grid-cols-3 gap-3">
              {a.topics.slice(0, 3).map((topic) => (
                <div key={topic} className="min-w-0 space-y-1.5">
                  <div className="break-words font-serif text-sm font-bold leading-tight text-foreground">{topic}</div>
                  {lines(["w-full", "w-3/4"])}
                </div>
              ))}
            </div>
          ) : (
            <div className={empty}>A band for what you love reading about</div>
          )}
        </div>
      </div>
      <figcaption className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
        <span>
          A sketch of where your answers go in a paper you print here. A topic or a team shows on a day the people you
          trust posted about it. Your Assistant and Amethyst don't use teams, topics or a name of your own yet.
        </span>
      </figcaption>
    </figure>
  );
}
