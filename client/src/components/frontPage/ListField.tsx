import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ITEM_MAX, LIST_MOST } from "@/lib/frontPage/readerSettings";
import { cn } from "@/lib/utils";

/**
 * A short list a reader keeps about their paper (their teams, what they love reading
 * about): what it holds, each with its own Remove, a field that adds one, and optionally a
 * few ideas to press. It holds five at most (lib/frontPage/readerSettings). Controlled: the
 * caller keeps the list and decides when it is saved.
 */
export function ListField({
  label,
  items,
  onChange,
  placeholder,
  ideas = [],
  disabled = false,
  large = false,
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
}) {
  const [text, setText] = useState("");
  const held = (item: string) => items.some((i) => i.toLowerCase() === item.toLowerCase());
  const full = items.length >= LIST_MOST;
  const add = (raw: string) => {
    const item = raw.trim();
    if (!item || full) return;
    setText("");
    if (!held(item)) onChange([...items, item]);
  };
  const offered = ideas.filter((idea) => !held(idea));
  return (
    <div className="flex flex-col gap-2" data-testid="list-field">
      {items.length > 0 && (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li
              key={item}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-brand-accent/10 py-0.5 pl-2.5 pr-1 text-sm text-foreground"
            >
              <span className="min-w-0 break-words">{item}</span>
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
          ))}
        </ul>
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
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={placeholder}
            aria-label={label}
            maxLength={ITEM_MAX}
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
