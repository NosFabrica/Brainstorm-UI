/**
 * PROTOTYPE, throwaway. Not for merging as it is.
 *
 * The question: how does a person tell who is running an AI for them? Three facts decide it:
 * whose AI key pays, who signs what is published, and whether it needs this tab open. An AI
 * running "as you" (the chat, a print from your own device) and one running "as your Brainstorm
 * Assistant" (a print while you're away) answer all three differently.
 *
 * Four variants of one marker, switchable with `?variant=A|B|C|D` (and `?name=1|2|3|4` for what the
 * chat is called), on the chat itself and on /dev/who-runs, which shows each beside mock-ups of
 * the Observer's "Who prints" and the AI model settings.
 *
 *   A  a status line: the three facts in words, always in view
 *   B  a "who does what" card: three labelled rows, behind an info button
 *   C  identity in the chrome: your picture or the Assistant's mark, and nothing to read
 *   D  the suggested mix: A's line where an AI is only running (the chat), pressable to open B's
 *      rows; B's card drawn open where a person chooses who runs (Who prints, Give to Assistant)
 *
 * No tests, no persistence: the chosen one is rebuilt properly.
 */
import { Info, MonitorSmartphone, PenLine, Server, UserRound, Wallet } from "lucide-react";
import { useLocation, useSearch } from "wouter";
import { BrainLogo } from "@/components/BrainLogo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type Variant = "A" | "B" | "C" | "D";
export const VARIANTS: { id: Variant; says: string }[] = [
  { id: "A", says: "Status line" },
  { id: "B", says: "Who-does-what card" },
  { id: "C", says: "Identity in the chrome" },
  { id: "D", says: "Line that opens the card" },
];

/**
 * What the chat could be called. The first three use no word that already means something else
 * here; the fourth is what it was called before, kept to compare against.
 */
export const NAMES = ["Ask Brainstorm", "Add by asking", "Add to lists", "Brainstorm Assistant"] as const;

/** Who an AI is running as. */
export type Runner = "you" | "assistant";

interface Facts {
  pays: string;
  signs: string;
  runs: string;
  /** The three in a line. */
  line: string;
  /** Who, in two words, for a label beside a picture. */
  who: string;
}

export function factsFor(runner: Runner, provider = "AI model"): Facts {
  return runner === "you"
    ? {
        pays: `Your ${provider} key`,
        signs: "You, when you press Publish",
        runs: "In this tab, while it's open",
        line: `Runs in this tab · your ${provider} key · you sign`,
        who: "As you",
      }
    : {
        pays: "The key you gave your Assistant",
        signs: "Your Brainstorm Assistant",
        runs: "At Brainstorm, even when your devices are off",
        line: "Runs at Brainstorm · the key you gave it · your Assistant signs",
        who: "As your Assistant",
      };
}

/** Which variant and name the address asks for: none outside a development build. */
export function usePrototype(): { variant: Variant; name: string | null } | null {
  const search = useSearch();
  if (!import.meta.env.DEV) return null;
  const asked = new URLSearchParams(search);
  const variant = VARIANTS.find((v) => v.id === asked.get("variant")?.toUpperCase())?.id;
  if (!variant) return null;
  const name = NAMES[Number(asked.get("name")) - 1] ?? null;
  return { variant, name };
}

/** A: the three facts in words, always in view. */
function StatusLine({ runner, provider }: { runner: Runner; provider?: string }) {
  return (
    <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="who-runs-A">
      {factsFor(runner, provider).line}
    </p>
  );
}

function FactRows({ runner, provider }: { runner: Runner; provider?: string }) {
  const facts = factsFor(runner, provider);
  const rows = [
    { label: "Pays", says: facts.pays, Icon: Wallet },
    { label: "Signs", says: facts.signs, Icon: PenLine },
    { label: "Runs", says: facts.runs, Icon: runner === "you" ? MonitorSmartphone : Server },
  ];
  return (
    <dl className="space-y-2 text-sm">
      {rows.map(({ label, says, Icon }) => (
        <div key={label} className="flex items-start gap-2">
          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
          <dt className="w-12 shrink-0 text-slate-500 dark:text-slate-400">{label}</dt>
          <dd className="min-w-0 text-slate-800 dark:text-slate-100">{says}</dd>
        </div>
      ))}
    </dl>
  );
}

/** B: three labelled rows, behind an info button. `open`: drawn open in place, for the gallery. */
function WhoDoesWhat({ runner, provider, open }: { runner: Runner; provider?: string; open?: boolean }) {
  if (open)
    return (
      <div className="rounded-lg border border-border bg-background p-3" data-testid="who-runs-B">
        <p className="pb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Who runs this</p>
        <FactRows runner={runner} provider={provider} />
      </div>
    );
  return (
    <Popover>
      <PopoverTrigger
        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-brand-link dark:text-slate-400"
        data-testid="who-runs-B"
      >
        <Info className="h-3.5 w-3.5" aria-hidden /> Who runs this
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <FactRows runner={runner} provider={provider} />
      </PopoverContent>
    </Popover>
  );
}

/** D, where an AI is only running: A's line, pressable, opening B's rows. */
function LineThatOpens({ runner, provider }: { runner: Runner; provider?: string }) {
  return (
    <Popover>
      <PopoverTrigger
        className="inline-flex items-center gap-1 text-left text-xs text-slate-500 hover:text-brand-link dark:text-slate-400"
        data-testid="who-runs-D"
      >
        {factsFor(runner, provider).line}
        <Info className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <FactRows runner={runner} provider={provider} />
      </PopoverContent>
    </Popover>
  );
}

/** C: a picture and two words. Your own picture when you run it; the Assistant's mark when it does. */
export function Identity({ runner, size = 24 }: { runner: Runner; size?: number }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
      data-testid="who-runs-C"
    >
      <span
        aria-hidden
        style={{ width: size, height: size }}
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full",
          runner === "you"
            ? "bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-200"
            : "bg-brand-primary/10",
        )}
      >
        {runner === "you" ? (
          <UserRound style={{ width: size * 0.6, height: size * 0.6 }} />
        ) : (
          <BrainLogo size={size * 0.6} />
        )}
      </span>
      {factsFor(runner).who}
    </span>
  );
}

/** The marker, as the variant draws it. */
export function WhoRuns({
  variant,
  runner,
  provider,
  open,
}: {
  variant: Variant;
  runner: Runner;
  provider?: string;
  /** B and D: the card drawn open in place. For D that is every place a person chooses who runs. */
  open?: boolean;
}) {
  if (variant === "A") return <StatusLine runner={runner} provider={provider} />;
  if (variant === "B") return <WhoDoesWhat runner={runner} provider={provider} open={open} />;
  if (variant === "D")
    return open ? (
      <WhoDoesWhat runner={runner} provider={provider} open />
    ) : (
      <LineThatOpens runner={runner} provider={provider} />
    );
  return <Identity runner={runner} />;
}

/** The bar that flips between variants and names, at the foot of whatever is being looked at. */
export function PrototypeSwitcher({ fixed = true }: { fixed?: boolean }) {
  const [path, navigate] = useLocation();
  const search = useSearch();
  const asked = new URLSearchParams(search);
  const variant = asked.get("variant")?.toUpperCase() ?? "";
  const name = asked.get("name") ?? "";
  const go = (key: string, value: string) => {
    const next = new URLSearchParams(search);
    if (value) next.set(key, value);
    else next.delete(key);
    navigate(`${path}?${next.toString()}`, { replace: true });
  };
  const pill = (on: boolean) =>
    cn(
      "whitespace-nowrap rounded-full px-2.5 py-1 text-xs",
      on ? "bg-white text-slate-900" : "text-slate-200 hover:bg-white/10",
    );
  return (
    <div
      className={cn(
        "z-[100] flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-2xl bg-slate-900/95 px-3 py-2 shadow-lg ring-1 ring-white/15",
        fixed ? "fixed inset-x-2 bottom-20 mx-auto w-fit max-w-xl md:bottom-3" : "mx-auto w-fit",
      )}
      data-testid="prototype-switcher"
    >
      <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-300">Prototype</span>
      <span className="flex items-center gap-1">
        {VARIANTS.map((v) => (
          <button key={v.id} type="button" onClick={() => go("variant", v.id)} className={pill(variant === v.id)}>
            {v.id}
            <span className="hidden sm:inline"> · {v.says}</span>
          </button>
        ))}
      </span>
      <span className="flex flex-wrap items-center justify-center gap-1">
        <button type="button" onClick={() => go("name", "")} className={pill(!name)}>
          Built-in name
        </button>
        {NAMES.map((n, i) => (
          <button
            key={n}
            type="button"
            onClick={() => go("name", String(i + 1))}
            className={pill(name === String(i + 1))}
          >
            {n}
          </button>
        ))}
      </span>
    </div>
  );
}
