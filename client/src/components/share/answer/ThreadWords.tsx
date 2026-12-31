/**
 * The posts of a thread, or the one there is, as they are written: in the box under a post (AnswerBox)
 * and on the Create page (components/write/WritePost). Those already out are read, and not written in.
 */
import { useEffect, useRef, type MutableRefObject, type ReactNode } from "react";
import { Check, Plus, X } from "lucide-react";
import type { AccountDisplay } from "@/accounts/display";
import { AnswerWords } from "@/components/share/answer/AnswerWords";
import { Face } from "@/components/share/answer/Face";
import type { PostPerson } from "@/lib/postTemplate";
import { cn } from "@/lib/utils";

export function ThreadWords({
  me,
  texts,
  people,
  out,
  fixed,
  sending,
  helpingAt = null,
  roomy = false,
  label,
  placeholder,
  fields,
  under,
  beside,
  onWrite,
  onTakeOut,
  onAdd,
  onFocus,
  onPublish,
}: {
  me: AccountDisplay;
  texts: string[];
  people: PostPerson[];
  /** How many are out, and how many are past changing: one signed may be out too. */
  out: number;
  fixed: number;
  sending: boolean;
  /** The post an AI model is writing in, where one is. */
  helpingAt?: number | null;
  /** On a page of its own: larger, and as tall as its words. */
  roomy?: boolean;
  /** The first post's; the others are "Post 2" and on. */
  label: string;
  placeholder: string;
  /** Each post's field, for whoever puts the cursor in one. */
  fields: MutableRefObject<(HTMLTextAreaElement | null)[]>;
  /** Under the first post: what it quotes. */
  under?: ReactNode;
  /** Under each that can be written in: other words for it. */
  beside?: (post: number) => ReactNode;
  onWrite: (text: string, people: PostPerson[] | undefined, post: number) => void;
  onTakeOut: (post: number) => void;
  /** Without it, no other post can follow just now. */
  onAdd?: () => void;
  onFocus?: (post: number) => void;
  onPublish: () => void;
}) {
  const helping = helpingAt !== null;
  // One just added takes the cursor.
  const added = useRef(false);
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    const el = fields.current[texts.length - 1];
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [texts.length, fields]);
  return (
    <>
      {texts.map((words, i) => (
        <div key={i} className="flex gap-2.5">
          <div className="flex flex-col items-center">
            <Face picture={me.picture} />
            {i < texts.length - 1 && <span aria-hidden className="my-1 w-px flex-1 bg-slate-200 dark:bg-slate-700" />}
          </div>
          <div className={cn("min-w-0 flex-1", i < texts.length - 1 && "pb-3")}>
            {i < fixed ? (
              <>
                <p className="whitespace-pre-line break-words py-1 text-base leading-snug text-slate-900 dark:text-slate-100">
                  {words}
                </p>
                <p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  {i < out ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" aria-hidden /> Published
                    </>
                  ) : (
                    !sending && "Signed, but no relay has confirmed it yet."
                  )}
                </p>
              </>
            ) : (
              <div className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <AnswerWords
                    me={me.pubkey}
                    text={words}
                    people={people}
                    label={i === 0 ? label : `Post ${i + 1}`}
                    placeholder={i > 0 ? "And then?" : placeholder}
                    busy={sending || helping}
                    helping={helpingAt === i}
                    roomy={roomy}
                    rows={roomy && texts.length === 1 && !under ? 4 : 2}
                    field={(el) => void (fields.current[i] = el)}
                    onChange={(next, who) => onWrite(next, who, i)}
                    onFocus={() => onFocus?.(i)}
                    onPublish={onPublish}
                  />
                </div>
                {texts.length > 1 && !sending && !helping && (
                  <button
                    type="button"
                    onClick={() => onTakeOut(i)}
                    aria-label={`Take out post ${i + 1}`}
                    title="Take it out"
                    className="-mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            )}
            {i === 0 && under}
            {i >= fixed && beside?.(i)}
          </div>
        </div>
      ))}
      {onAdd && (
        <button
          type="button"
          onClick={() => {
            added.current = true;
            onAdd();
          }}
          className="ml-[2.625rem] mt-1 flex min-h-9 items-center gap-1 rounded text-sm font-medium text-brand-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
          data-testid="answer-add-post"
        >
          <Plus className="h-4 w-4" aria-hidden /> Add another post
        </button>
      )}
    </>
  );
}
