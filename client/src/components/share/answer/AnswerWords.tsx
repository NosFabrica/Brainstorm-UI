/** One post's words, as they are written in the box (AnswerBox), and the names to pick from as someone is named in them. */
import { useEffect, useId, useRef } from "react";
import { personLabel } from "@/components/messages/usePeopleSearch";
import { Face } from "@/components/share/answer/Face";
import { useNaming } from "@/components/share/answer/useNaming";
import type { PostPerson } from "@/lib/postTemplate";
import { shortNpub } from "@/lib/displayName";
import { cn } from "@/lib/utils";

/** The tallest it grows with its words, then it scrolls. */
const TALLEST = 260;

export function AnswerWords({
  me,
  text,
  people,
  label,
  placeholder,
  busy,
  helping,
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
  /** Where it is, for whoever puts the cursor in it. */
  field: (el: HTMLTextAreaElement | null) => void;
  onChange: (text: string, people?: PostPerson[]) => void;
  onFocus: () => void;
  onPublish: () => void;
}) {
  const box = useRef<HTMLTextAreaElement | null>(null);
  const names = useId();
  const naming = useNaming({ me, box, text, people, onChange });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, TALLEST)}px`;
  }, [text]);
  return (
    <>
      <textarea
        ref={(el) => {
          box.current = el;
          field(el);
        }}
        value={text}
        rows={2}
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
        // 16px, or an iPhone zooms the page in to it.
        className="block w-full resize-none bg-transparent py-1 text-base leading-snug text-slate-900 outline-none placeholder:text-slate-500 disabled:opacity-60 dark:text-slate-100 dark:placeholder:text-slate-400"
        data-testid="answer-text"
      />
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
