import { useEffect, useRef, useState } from "react";
import { Loader2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ITEM_MAX, LIST_MOST } from "@/lib/frontPage/readerSettings";
import { cn } from "@/lib/utils";
import type { InterestCheck } from "@/services/frontPage";

/** What is known of one item: still being asked, or the check's answer. */
type Checked = InterestCheck | { state: "checking" };

/** One thing the field can offer while the reader types. */
export interface Suggestion {
  name: string;
  /** What pressing it adds, where that isn't the name: a team as people write it. */
  adds?: string;
  /** A line that tells it from its namesakes: a team's sport and country. */
  line?: string;
}

const posts = (n: number) => `${n} ${n === 1 ? "post" : "posts"}`;

/**
 * A short list a reader keeps about their paper (their teams, what they love reading
 * about, the outlets they follow): what it holds, each with its own Remove, a field that adds one, and optionally a
 * few ideas to press. It holds five at most (lib/frontPage/readerSettings). Controlled: the
 * caller keeps the list and decides when it is saved.
 *
 * With `check`, each item is asked about once, as it appears: how many posts a print would
 * have found for it this week, shown on the item, or a warning under the list when there
 * were none (a misspelling looks exactly like that, so the warning says to check it, unless
 * the name is `listed`). A warning never refuses an item: a team can simply have had a quiet
 * week. A check that couldn't be made says nothing.
 */
export function ListField({
  label,
  items,
  onChange,
  placeholder,
  ideas = [],
  disabled = false,
  large = false,
  check,
  suggest,
  listed,
  accept,
  refusal,
  quiet,
  max = ITEM_MAX,
}: {
  /** Names the field and the list for a screen reader. */
  label: string;
  items: readonly string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  /** Suggestions, shown while they aren't in the list. */
  ideas?: readonly string[];
  disabled?: boolean;
  /** The first-run's size: one question fills the screen. */
  large?: boolean;
  /** What a print would find for an item (services/interestCheck). */
  check?: (item: string, signal: AbortSignal) => Promise<InterestCheck>;
  /** What matches the text typed so far. Only ever an offer: anything `accept` takes can still be added. */
  suggest?: (text: string) => readonly Suggestion[];
  /** Whether an item is a name the suggestions' list holds: its spelling is then not in doubt. */
  listed?: (item: string) => boolean;
  /**
   * What typed text, or a pressed suggestion, is added as; null when the list can't take it
   * (an outlet needs a site). Without it, anything typed is added as it stands.
   */
  accept?: (text: string) => string | null;
  /** What to say when `accept` takes nothing. */
  refusal?: string;
  /** What to say of an item a check found nothing for, in place of the line about its spelling. */
  quiet?: (item: string) => React.ReactNode;
  /** How much can be typed: an address is longer than a name. */
  max?: number;
}) {
  const [text, setText] = useState("");
  const [refused, setRefused] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const offers = useRef<HTMLDivElement>(null);
  const [checked, setChecked] = useState<Record<string, Checked>>({});
  // One check an item for as long as the field is shown; answers still out when it goes are dropped.
  const asked = useRef(new Set<string>());
  const leaving = useRef<AbortController | null>(null);
  const latest = useRef(check);
  latest.current = check;
  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    asked.current = new Set();
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const ask = latest.current;
    const controller = leaving.current;
    if (!ask || !controller) return;
    for (const item of items) {
      const key = item.toLowerCase();
      if (asked.current.has(key)) continue;
      asked.current.add(key);
      const settle = (answer: Checked) => {
        if (!controller.signal.aborted) setChecked((known) => ({ ...known, [key]: answer }));
      };
      settle({ state: "checking" });
      ask(item, controller.signal).then(settle, () => settle({ state: "unknown" }));
    }
  }, [items]);
  const of = (item: string): Checked | undefined => (check ? checked[item.toLowerCase()] : undefined);
  const amiss = items.filter((item) => ["quiet", "unsearchable"].includes(of(item)?.state ?? ""));
  const held = (item: string) => items.some((i) => i.toLowerCase() === item.toLowerCase());
  const full = items.length >= LIST_MOST;
  const add = (raw: string) => {
    const typed = raw.trim();
    if (!typed || full) return;
    const item = accept ? accept(typed) : typed;
    setRefused(item === null);
    if (item === null) return;
    setText("");
    if (!held(item)) onChange([...items, item]);
  };
  const offered = ideas.filter((idea) => !held(idea));
  const suggested = suggest && !full ? suggest(text).filter((s) => !held(s.adds ?? s.name)) : [];
  // Arrow keys walk from the field down the suggestions and back; Escape returns to the field.
  const offer = (n: number) => offers.current?.querySelectorAll<HTMLButtonElement>("button")[n];
  const walk = (e: React.KeyboardEvent, from: number) => {
    const to = e.key === "ArrowDown" ? Math.min(from + 1, suggested.length - 1) : e.key === "ArrowUp" ? from - 1 : null;
    if (to === null && e.key !== "Escape") return;
    if (from < 0 && (e.key !== "ArrowDown" || suggested.length === 0)) return;
    e.preventDefault();
    (to === null || to < 0 ? field.current : offer(to))?.focus();
  };
  return (
    <div className="flex flex-col gap-2" data-testid="list-field">
      {items.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {items.map((item) => {
            const known = of(item);
            const warned = known?.state === "quiet" || known?.state === "unsearchable";
            return (
              <li
                key={item}
                className={cn(
                  "inline-flex max-w-full items-center gap-1 rounded-full py-0.5 pl-2.5 pr-1 text-sm text-foreground",
                  warned ? "bg-amber-500/15" : "bg-brand-accent/10",
                )}
              >
                {warned && (
                  <TriangleAlert className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                )}
                <span className="min-w-0 break-words">{item}</span>
                {known?.state === "checking" && (
                  <>
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                    <span className="sr-only">Checking</span>
                  </>
                )}
                {known?.state === "found" && (
                  <span
                    className="shrink-0 whitespace-nowrap text-xs tabular-nums text-muted-foreground"
                    title={`${posts(known.posts)} this week from the people you trust`}
                  >
                    {posts(known.posts)}
                    <span className="sr-only"> this week</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => onChange(items.filter((i) => i !== item))}
                  disabled={disabled}
                  aria-label={`Remove ${item}`}
                  // Small to look at, a fingertip to press: the area around it presses it too.
                  className="relative grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted-foreground before:absolute before:-inset-1.5 hover:bg-brand-accent/20 hover:text-foreground disabled:opacity-50"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {check && (
        <div aria-live="polite" className="empty:hidden">
          {amiss.length > 0 && (
            <ul className="space-y-1 text-xs text-amber-700 dark:text-amber-300" data-testid="list-field-quiet">
              {amiss.map((item) => (
                <li key={item} className="break-words">
                  {of(item)?.state === "unsearchable" ? (
                    <>
                      <strong className="font-semibold">{item}</strong> isn't something we can search for, so your paper
                      leaves it out.
                    </>
                  ) : quiet ? (
                    quiet(item)
                  ) : (
                    <>
                      Nothing about <strong className="font-semibold">{item}</strong> from the people you trust this
                      week. {listed?.(item) ? "Keep it" : "Check the spelling, or keep it"} if it's just been quiet.
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {!full && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add(text);
          }}
        >
          <Input
            ref={field}
            onKeyDown={(e) => walk(e, -1)}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setRefused(false);
            }}
            placeholder={placeholder}
            aria-label={label}
            maxLength={max}
            autoComplete="off"
            enterKeyHint="done"
            disabled={disabled}
            className={cn("min-w-0 flex-1", large ? "h-12 text-base" : "h-9")}
          />
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            className={cn("shrink-0", large ? "h-12 px-4" : "h-9")}
            disabled={disabled || !text.trim()}
          >
            Add
          </Button>
        </form>
      )}
      {refused && refusal && (
        <p className="text-xs text-amber-700 dark:text-amber-300" role="alert">
          {refusal}
        </p>
      )}
      {suggested.length > 0 && (
        <div
          ref={offers}
          role="group"
          aria-label="Suggestions"
          className="flex flex-col overflow-hidden rounded-lg border border-border"
        >
          {suggested.map((s, n) => (
            <button
              onKeyDown={(e) => walk(e, n)}
              // Two clubs can share a name; the line is what tells them apart.
              key={`${s.name}|${s.line ?? ""}`}
              type="button"
              disabled={disabled}
              onClick={() => {
                add(s.adds ?? s.name);
                field.current?.focus();
              }}
              className="flex min-w-0 flex-col items-start px-3 py-1.5 text-left hover:bg-muted focus-visible:bg-muted focus-visible:outline-none disabled:opacity-40"
            >
              <span className="max-w-full truncate text-sm text-foreground">{s.name}</span>
              {s.line && <span className="max-w-full truncate text-xs text-muted-foreground">{s.line}</span>}
            </button>
          ))}
        </div>
      )}
      <span className="text-xs text-muted-foreground" data-testid="list-field-count">
        {items.length} of {LIST_MOST}
      </span>
      {offered.length > 0 && (
        <div role="group" aria-label="Ideas" className="flex flex-wrap gap-1.5">
          {offered.map((idea) => (
            <button
              key={idea}
              type="button"
              disabled={disabled || full}
              onClick={() => add(idea)}
              className="rounded-full border border-border px-2.5 py-0.5 text-sm text-muted-foreground hover:border-brand-accent/50 hover:text-foreground disabled:opacity-40"
            >
              {idea}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
