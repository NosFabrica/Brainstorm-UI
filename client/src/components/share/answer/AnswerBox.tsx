/**
 * The box an answer to a post, or a quote of it, is written in, where the post is read: its words,
 * and Publish, under the reader's own name (services/notes). It needs no model. What is typed is
 * kept as it is typed (lib/answerDrafts), so shutting it loses nothing.
 */
import { useEffect, useId, useRef, useState } from "react";
import { Globe, Loader2, Undo2, X } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { signingProblem } from "@/accounts/signing";
import { personLabel } from "@/components/messages/usePeopleSearch";
import { BrainLogo } from "@/components/BrainLogo";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { PostOnCard } from "@/components/share/answer/PostOnCard";
import { useNaming } from "@/components/share/answer/useNaming";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AccountDisplay } from "@/accounts/display";
import { useAssistant } from "@/hooks/useAssistant";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { answerDraftFor, dropAnswerDraft, keepAnswerDraft } from "@/lib/answerDrafts";
import { isReplyTo, type AnswerAs } from "@/lib/answerWays";
import type { HelpHow } from "@/lib/assistant/help";
import { nameInText, type PostOn, type PostPerson } from "@/lib/postTemplate";
import { shortNpub } from "@/lib/displayName";
import { kindLabel } from "@/lib/kindLabel";
import type { MinimalEvent } from "@/lib/noteRefs";
import { cn } from "@/lib/utils";
import { publishNote } from "@/services/notes";

const NOT_SENT = "It wasn't published. Your words are kept here.";
const CHANGES: { how: HelpHow; label: string }[] = [
  { how: "shorter", label: "Make it shorter" },
  { how: "clearer", label: "Make it clearer" },
  { how: "spelling", label: "Fix spelling" },
];
/** The tallest it grows with its words, then it scrolls. */
const TALLEST = 260;

export function Face({ picture, className }: { picture?: string; className?: string }) {
  return (
    <Avatar className={cn("h-8 w-8 shrink-0 rounded-full ring-1 ring-slate-200 dark:ring-slate-800", className)}>
      {picture ? <AvatarImage src={picture} alt="" className="object-cover" /> : null}
      <AvatarFallback className="overflow-hidden rounded-full">
        <DefaultAvatarImg />
      </AvatarFallback>
    </Avatar>
  );
}

/** What a comment is on, in words: "Ana's article". */
export const commentedOn = ({ event, author }: { event: MinimalEvent; author: string }): string => {
  const kind = kindLabel(event);
  return `${author}'s ${kind.charAt(0).toLowerCase()}${kind.slice(1)}`;
};

/** What it is, in words: "Replying to Ana". */
export const answeringWhat = (as: AnswerAs, on: PostOn): string =>
  as === "quote"
    ? `Quoting ${on.author}`
    : isReplyTo(on.event)
      ? `Replying to ${on.author}`
      : `Commenting on ${commentedOn(on)}`;

export function AnswerBox({
  me,
  on,
  as,
  sheet = false,
  onClose,
  onPublished,
}: {
  me: AccountDisplay;
  on: PostOn;
  as: AnswerAs;
  /** On a phone it is a sheet of its own, away from the post: which is then shown in it. */
  sheet?: boolean;
  onClose: () => void;
  onPublished: (event: NostrEvent) => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const names = useId();
  const [draft] = useState(() => answerDraftFor(me.pubkey, on.event.id, as));
  const [text, setText] = useState(draft?.text ?? "");
  const [people, setPeople] = useState<PostPerson[]>(draft?.people ?? []);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [unsent, setUnsent] = useState(false);
  const profiles = useLiveProfiles([on.event.pubkey]);

  const write = (nextText: string, nextPeople = people) => {
    setText(nextText);
    setPeople(nextPeople);
    setProblem(null);
    setUnsent(false);
    keepAnswerDraft(me.pubkey, { as, on, text: nextText, people: nextPeople });
  };
  // Help with the words, from the reader's own AI model: asked for, stopped, and undone here.
  const assistant = useAssistant();
  const [helping, setHelping] = useState<AbortController | null>(null);
  const [before, setBefore] = useState<{ text: string; helped: string } | null>(null);
  const [noModel, setNoModel] = useState(false);
  const stopping = useRef<AbortController | null>(null);
  useEffect(() => () => stopping.current?.abort(), []);
  const help = async (how: HelpHow) => {
    if (!assistant || helping) return;
    const stop = new AbortController();
    stopping.current = stop;
    setHelping(stop);
    setProblem(null);
    setNoModel(false);
    try {
      const answer = await assistant.help({ how, as, text, on }, stop.signal);
      if (stop.signal.aborted) return;
      if ("setup" in answer) setNoModel(true);
      else {
        write(answer.text);
        setBefore({ text, helped: answer.text });
      }
    } catch (e) {
      if (!stop.signal.aborted)
        setProblem(e instanceof Error && e.message ? e.message : "That didn't work. Try again.");
    } finally {
      setHelping(null);
    }
  };
  const toChat = useRef(false);
  const inChat = () => assistant?.open({ text, on: { as, post: on } });
  const naming = useNaming({ me: me.pubkey, box, text, people, onChange: write });

  // The cursor goes to the end of what was written before, and the box to where it can be seen.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    if (!sheet) el.closest("[data-answer-box]")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [sheet]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, TALLEST)}px`;
  }, [text]);

  const publish = async () => {
    if (sending || helping || !text.trim()) return;
    setSending(true);
    setProblem(null);
    try {
      const said = text.trim();
      const event = await publishNote({
        text: said,
        ...(as === "quote" ? { quotes: on } : { answers: on }),
        people: people.filter((p) => nameInText(p.name).test(said)),
      });
      dropAnswerDraft(me.pubkey, on.event.id, as);
      onPublished(event);
    } catch (e) {
      // Turned down at their signer is their own answer: the words wait as they were.
      const why = signingProblem(e, NOT_SENT);
      setProblem(why);
      setUnsent(!!why);
      setSending(false);
    }
  };

  return (
    <section
      aria-label={answeringWhat(as, on)}
      data-answer-box=""
      data-testid="answer-box"
      className={cn(
        "text-left",
        !sheet && "rounded-2xl border border-brand-primary/40 bg-white p-3 shadow-sm dark:bg-slate-900 sm:p-4",
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-xs font-semibold text-slate-600 dark:text-slate-300">
          {answeringWhat(as, on)}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close. Your words are kept."
          className="-m-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      {sheet && as !== "quote" && <PostOnCard on={on} profiles={profiles} leads />}
      <div className="flex gap-2.5">
        <Face picture={me.picture} />
        <div className="min-w-0 flex-1">
          <textarea
            ref={box}
            value={text}
            rows={2}
            disabled={sending || !!helping}
            aria-busy={!!helping}
            onChange={(e) => {
              write(e.target.value);
              naming.moved();
            }}
            onSelect={naming.moved}
            onKeyDown={(e) => {
              if (naming.key(e)) return;
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void publish();
              }
            }}
            placeholder={
              as === "quote" ? "Add your words" : isReplyTo(on.event) ? "Write your reply" : "Write your comment"
            }
            aria-label={answeringWhat(as, on)}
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
          {as === "quote" && (
            <div className="mt-2 rounded-xl border border-border p-2.5">
              <PostOnCard on={on} profiles={profiles} />
            </div>
          )}
        </div>
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {problem}
        </p>
      )}
      {noModel && (
        <p role="status" className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Help with writing needs an AI model.{" "}
          <button type="button" onClick={inChat} className="font-semibold text-brand-link hover:underline">
            Choose an AI model
          </button>{" "}
          or go on without: you can publish what you write yourself.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-2">
        {assistant &&
          (helping ? (
            <>
              <span role="status" className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Writing…
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => helping.abort()}>
                Stop
              </Button>
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={sending}
                  className="-ml-2 px-2 text-brand-link"
                  data-testid="answer-help"
                >
                  <span aria-hidden className="flex">
                    <BrainLogo size={15} mono />
                  </span>
                  Help me write
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  // The box takes the cursor back, not the button; or the chat does. Only now, with the
                  // menu gone: taken away together, the two leave the page behind them locked.
                  if (!toChat.current) return box.current?.focus({ preventScroll: true });
                  toChat.current = false;
                  setTimeout(() => {
                    inChat();
                    onClose();
                  }, 0);
                }}
              >
                <DropdownMenuItem onSelect={() => void help("draft")}>
                  {text.trim() ? "Write it from my notes" : "Write a draft"}
                </DropdownMenuItem>
                {text.trim() &&
                  CHANGES.map(({ how, label }) => (
                    <DropdownMenuItem key={how} onSelect={() => void help(how)}>
                      {label}
                    </DropdownMenuItem>
                  ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void (toChat.current = true)}>Continue in chat</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ))}
        {before && before.helped === text && !helping && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={sending}
            onClick={() => {
              write(before.text);
              setBefore(null);
            }}
          >
            <Undo2 aria-hidden /> Undo
          </Button>
        )}
        <div className="ml-auto flex items-center gap-1">
          {text.trim() && !sending && !helping && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-slate-600 dark:text-slate-300"
              onClick={() => {
                dropAnswerDraft(me.pubkey, on.event.id, as);
                onClose();
              }}
            >
              Discard
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="rounded-full px-4"
            onClick={() => void publish()}
            disabled={sending || !!helping || !text.trim()}
            data-testid="answer-publish"
          >
            {sending ? (
              <>
                <Loader2 className="animate-spin" /> Publishing…
              </>
            ) : unsent ? (
              "Try again"
            ) : (
              "Publish"
            )}
          </Button>
        </div>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Public, under your name.{on.event.pubkey !== me.pubkey && ` ${on.author} is tagged.`}
      </p>
    </section>
  );
}
