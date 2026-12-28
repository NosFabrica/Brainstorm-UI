/** One post's words, as they are written (ThreadWords), and the names to pick from as someone is named in them. */
import { useId, useRef } from "react";
import { personLabel } from "@/components/messages/usePeopleSearch";
import { Face } from "@/components/share/answer/Face";
import { useNaming } from "@/components/share/answer/useNaming";
import type { PostPerson } from "@/lib/postTemplate";
import { shortNpub } from "@/lib/displayName";
import { cn } from "@/lib/utils";

export function AnswerWords({
  me,
  text,
  people,
  label,
  placeholder,
  busy,
  helping,
  roomy = false,
  rows = 2,
  field,
  onChange,
  onFocus,
  onPublish,
}: {
  me: string;
  text: string;
  people: PostPerson[];
  label: string;
  placeholder: string;
  /** It can't be written in just now; `helping`, because an AI model is writing in it. */
  busy: boolean;
  helping: boolean;
  /** On a page of its own: larger, and as tall as its words. */
  roomy?: boolean;
  /** How tall it is with nothing in it. */
  rows?: number;
  /** Where it is, for whoever puts the cursor in it. */
  field: (el: HTMLTextAreaElement | null) => void;
  onChange: (text: string, people?: PostPerson[]) => void;
  onFocus: () => void;
  onPublish: () => void;
}) {
  const box = useRef<HTMLTextAreaElement | null>(null);
  const names = useId();
  const naming = useNaming({ me, box, text, people, onChange });
  return (
    <>
      {/* The same words again, unseen behind the box, hold it as tall as they are at any width. Measuring it
          instead shrinks it for a moment at each key, and the page jumps. */}
      <div
        data-words={text}
        className={cn(
          // 16px, or an iPhone zooms the page in to it.
          "grid grid-cols-1 text-base after:invisible after:whitespace-pre-wrap after:break-words after:content-[attr(data-words)_'_']",
          roomy
            ? "leading-relaxed sm:text-lg sm:leading-relaxed"
            : "leading-snug after:max-h-[260px] after:overflow-hidden",
          "after:col-start-1 after:row-start-1 after:min-w-0 after:py-1",
        )}
      >
        <textarea
          ref={(el) => {
            box.current = el;
            field(el);
          }}
          value={text}
          rows={rows}
          disabled={busy}
          aria-busy={helping}
          onChange={(e) => {
            onChange(e.target.value);
            naming.moved();
          }}
          onFocus={onFocus}
          onSelect={naming.moved}
          onKeyDown={(e) => {
            if (naming.key(e)) return;
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              onPublish();
            }
          }}
          placeholder={placeholder}
          aria-label={label}
          aria-controls={naming.shown.length ? names : undefined}
          aria-activedescendant={naming.shown.length ? `${names}-${naming.chosen}` : undefined}
          className={cn(
            "col-start-1 row-start-1 block w-full min-w-0 resize-none bg-transparent py-1 text-slate-900 outline-none [font:inherit] placeholder:text-slate-500 disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-400",
            roomy ? "overflow-hidden" : "max-h-[260px]",
          )}
          data-testid="answer-text"
        />
      </div>
      {naming.shown.length > 0 && (
        <ul
          id={names}
          role="listbox"
          aria-label="People"
          className="mt-1 overflow-hidden rounded-xl border border-border bg-background shadow-md"
        >
          {naming.shown.map((person, i) => (
            <li
              key={person.pubkey}
              id={`${names}-${i}`}
              role="option"
              aria-selected={i === naming.chosen}
              // The box keeps the cursor: the name goes in at it.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => naming.pick(person)}
              className={cn(
                "flex min-h-11 cursor-pointer items-center gap-2.5 px-2.5 py-1.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800",
                i === naming.chosen && "bg-slate-100 dark:bg-slate-800",
              )}
            >
              <Face picture={person.picture} className="h-7 w-7" />
              <span className="truncate font-medium">{personLabel(person)}</span>
              <span className="ml-auto shrink-0 font-mono text-xs text-slate-500 dark:text-slate-400">
                {shortNpub(person.pubkey)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
