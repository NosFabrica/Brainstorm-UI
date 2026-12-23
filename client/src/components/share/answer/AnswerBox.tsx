/**
 * The box an answer to a post, or a quote of it, is written in, where the post is read: its words,
 * and Publish, under the reader's own name (services/notes). It needs no model. What is typed is
 * kept as it is typed (lib/answerDrafts), so shutting it loses nothing. A reply or a quote can go on
 * into a thread: published in order, and where it stops partway, gone on with from there.
 */
import { forwardRef, useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { Check, Globe, Loader2, Plus, Undo2, X } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { signingProblem } from "@/accounts/signing";
import { BrainLogo } from "@/components/BrainLogo";
import { AnswerWords } from "@/components/share/answer/AnswerWords";
import { Face } from "@/components/share/answer/Face";
import { PostOnCard } from "@/components/share/answer/PostOnCard";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AccountDisplay } from "@/accounts/display";
import { FEATURES } from "@/config/featureFlags";
import { useAssistant } from "@/hooks/useAssistant";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import {
  answerDraftFor,
  dropAnswerDraft,
  keepAnswerDraft,
  setGoing,
  useAnswerDrafts,
  useGoing,
} from "@/lib/answerDrafts";
import { answeringWhat, isReplyTo, type AnswerAs } from "@/lib/answerWays";
import type { HelpHow } from "@/lib/assistant/help";
import { nameInText, textsOf, THREAD_MOST, type PostOn, type PostPerson } from "@/lib/postTemplate";
import { cn } from "@/lib/utils";
import { publishNote, publishThread, type ThreadSent } from "@/services/notes";

const NOT_SENT = "It wasn't published. Your words are kept here.";
const CHANGES: { how: HelpHow; label: string }[] = [
  { how: "ideas", label: "Other ideas" },
  { how: "draft", label: "Write it from my notes" },
  { how: "mine", label: "More like me" },
  { how: "shorter", label: "Make it shorter" },
  { how: "clearer", label: "Make it clearer" },
  { how: "spelling", label: "Fix spelling" },
];
/** What asks the reader's AI model for help: Brainstorm's mark, and the words. */
const HelpButton = forwardRef<HTMLButtonElement, ComponentPropsWithoutRef<typeof Button>>(function HelpButton(
  { children, ...rest },
  ref,
) {
  return (
    <Button
      ref={ref}
      type="button"
      size="sm"
      variant="ghost"
      className="-ml-2 px-2 text-brand-link"
      data-testid="answer-help"
      {...rest}
    >
      <span aria-hidden className="flex">
        <BrainLogo size={15} mono />
      </span>
      {children}
    </Button>
  );
});

/** Said where a change was asked for and the words were fine as they were. */
const SAME: Record<Exclude<HelpHow, "ideas">, string> = {
  draft: "Your AI model would leave this as you wrote it.",
  mine: "This already sounds like you.",
  shorter: "This is about as short as it gets.",
  clearer: "This already reads clearly.",
  spelling: "No spelling mistakes found.",
};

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
  /** What is out, and every post of it where it went on into a thread. */
  onPublished: (event: NostrEvent, thread?: NostrEvent[]) => void;
}) {
  const [draft] = useState(() => answerDraftFor(me.pubkey, on.event.id, as));
  const [texts, setTexts] = useState<string[]>(draft ? textsOf(draft) : [""]);
  // The post being written, of those there are: what help is for.
  const [cursor, setCursor] = useState(0);
  const at = Math.min(cursor, texts.length - 1);
  const text = texts[at];
  const fields = useRef<(HTMLTextAreaElement | null)[]>([]);
  const box = () => fields.current[at];
  const [people, setPeople] = useState<PostPerson[]>(draft?.people ?? []);
  // Kept with the draft and not here: it goes on with the box shut, and a box opened again knows of it.
  const sending = useGoing(me.pubkey, on.event.id, as);
  const kept = useAnswerDrafts(me.pubkey).find((d) => d.on.event.id === on.event.id && d.as === as);
  // And here too, for a browser that keeps nothing.
  const [begun, setBegun] = useState<ThreadSent | undefined>(draft?.sent);
  const sent = kept?.sent ?? begun;
  const out = sent?.out.length ?? 0;
  // What is out, or signed and perhaps out, is past changing.
  const fixed = out + (sent?.signed ? 1 : 0);
  const long = texts.length > 1;
  const [problem, setProblem] = useState<string | null>(null);
  const [unsent, setUnsent] = useState(false);
  const profiles = useLiveProfiles([on.event.pubkey]);

  const keep = (all: string[], who: PostPerson[], how?: ThreadSent) => {
    const [first = "", ...then] = all;
    keepAnswerDraft(me.pubkey, {
      as,
      on,
      text: first,
      people: who,
      ...(then.length && { then }),
      ...(how && { sent: how }),
    });
  };
  const writeAll = (all: string[], nextPeople = people) => {
    setTexts(all);
    setPeople(nextPeople);
    setProblem(null);
    setSame(null);
    setUnsent(false);
    keep(all, nextPeople, sent);
  };
  const write = (nextText: string, nextPeople = people, post = at) =>
    writeAll(
      texts.map((was, i) => (i === post ? nextText : was)),
      nextPeople,
    );
  // Help with the words, from the reader's own AI model: asked for, stopped, and undone here.
  const assistant = useAssistant();
  const [helping, setHelping] = useState<{ stop: AbortController; how: HelpHow } | null>(null);
  const [before, setBefore] = useState<{ at: number; text: string; helped: string } | null>(null);
  const [noModel, setNoModel] = useState(false);
  const [same, setSame] = useState<string | null>(null);
  // A few to pick from, instead of the words they were asked over (or of none), and shown while those
  // are in the box; and every one shown so far, so more are others.
  const [ideas, setIdeas] = useState<{ all: string[]; voiced: boolean; over: string } | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const stopping = useRef<AbortController | null>(null);
  useEffect(() => () => stopping.current?.abort(), []);
  const help = async (how: HelpHow) => {
    if (!assistant || helping) return;
    const stop = new AbortController();
    stopping.current = stop;
    setHelping({ stop, how });
    setProblem(null);
    setNoModel(false);
    setSame(null);
    try {
      const answer = await assistant.help(
        { how, as, text, on, ...(how === "ideas" && seen.length > 0 && { seen }) },
        stop.signal,
      );
      if (stop.signal.aborted) return;
      if ("setup" in answer) setNoModel(true);
      else if ("ideas" in answer) {
        setIdeas({ all: answer.ideas, voiced: answer.voiced, over: text.trim() });
        setSeen((before) => [...before, ...answer.ideas]);
      } else if ("same" in answer) {
        if (how !== "ideas") setSame(SAME[how]);
      } else {
        write(answer.text);
        setBefore({ at, text, helped: answer.text });
      }
    } catch (e) {
      if (!stop.signal.aborted)
        setProblem(e instanceof Error && e.message ? e.message : "That didn't work. Try again.");
    } finally {
      setHelping(null);
    }
  };
  const pick = (idea: string) => {
    write(idea);
    setBefore({ at, text, helped: idea });
    box()?.focus({ preventScroll: true });
  };
  const word = at > 0 ? "post" : as === "quote" ? "quote" : isReplyTo(on.event) ? "reply" : "comment";
  const blank = !text.trim();
  const thinking = helping?.how === "ideas";
  // Ideas are for what to answer: a later post goes on from one's own words.
  const picking = !helping && at === 0 && ideas?.over === text.trim() ? ideas : null;
  const toChat = useRef(false);
  const inChat = () => assistant?.open({ text: texts.filter((t) => t.trim()).join("\n\n"), on: { as, post: on } });

  // The cursor goes to the end of what was written before, and the box to where it can be seen.
  useEffect(() => {
    const el = fields.current.find(Boolean);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    if (!sheet) el.closest("[data-answer-box]")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [sheet]);
  // Ideas make it taller: all of it stays where it can be seen.
  const taller = thinking || !!picking;
  useEffect(() => {
    if (taller && !sheet)
      fields.current
        .find(Boolean)
        ?.closest("[data-answer-box]")
        ?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [taller, ideas, sheet]);
  // One just added takes the cursor.
  const added = useRef(false);
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    const el = fields.current[texts.length - 1];
    el?.focus({ preventScroll: true });
    el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [texts.length]);

  // What follows a comment would not be posts, so only a reply or a quote goes on.
  const canGoOn =
    FEATURES.chatThreads &&
    as !== "comment" &&
    texts.length < THREAD_MOST &&
    !!texts[texts.length - 1].trim() &&
    !sending &&
    !helping &&
    !picking;
  // One left empty is let go of.
  const said = texts.map((t) => t.trim()).filter(Boolean);
  const publish = async () => {
    if (sending || helping || !said.length) return;
    setGoing(me.pubkey, on.event.id, as, true);
    setProblem(null);
    setTexts(said);
    const who = people.filter((p) => said.some((t) => nameInText(p.name).test(t)));
    const [first, ...then] = said;
    const post = { text: first, ...(as === "quote" ? { quotes: on } : { answers: on }), people: who };
    let far = out;
    try {
      // One begun as a thread is never sent as a post of its own: its first is out already.
      const all =
        then.length || sent
          ? await publishThread({ ...post, ...(then.length && { then }) }, sent, (now) => {
              far = now.out.length;
              setBegun(now);
              keep(said, who, now);
            })
          : [await publishNote(post)];
      dropAnswerDraft(me.pubkey, on.event.id, as);
      onPublished(all[0], all.length > 1 ? all : undefined);
    } catch (e) {
      // Turned down at their signer is their own answer: the words wait as they were.
      const why = signingProblem(e, far ? "The next post didn't go out." : NOT_SENT);
      setProblem(why);
      setUnsent(!!why);
    } finally {
      setGoing(me.pubkey, on.event.id, as, false);
    }
  };

  return (
    <section
      aria-label={answeringWhat(as, on)}
      data-answer-box=""
      data-noopen=""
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
                    !sending && "Signed. No relay has confirmed it yet."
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
                    label={i === 0 ? answeringWhat(as, on) : `Post ${i + 1}`}
                    placeholder={i > 0 ? "And then?" : as === "quote" ? "Add your words" : `Write your ${word}`}
                    busy={sending || !!helping}
                    helping={!!helping && i === at}
                    field={(el) => void (fields.current[i] = el)}
                    onChange={(next, who) => write(next, who, i)}
                    onFocus={() => setCursor(i)}
                    onPublish={() => void publish()}
                  />
                </div>
                {long && !sending && !helping && (
                  <button
                    type="button"
                    onClick={() => {
                      setBefore(null);
                      writeAll(texts.filter((_, post) => post !== i));
                    }}
                    aria-label={`Take out post ${i + 1}`}
                    title="Take it out"
                    className="-mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                  >
                    <X className="h-4 w-4" aria-hidden />
                  </button>
                )}
              </div>
            )}
            {as === "quote" && i === 0 && (
              <div className="mt-2 rounded-xl border border-border p-2.5">
                <PostOnCard on={on} profiles={profiles} />
              </div>
            )}
          </div>
        </div>
      ))}
      {canGoOn && (
        <button
          type="button"
          onClick={() => {
            added.current = true;
            writeAll([...texts, ""]);
          }}
          className="ml-[2.625rem] mt-1 flex min-h-9 items-center gap-1 rounded text-sm font-medium text-brand-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
          data-testid="answer-add-post"
        >
          <Plus className="h-4 w-4" aria-hidden /> Add another post
        </button>
      )}
      {out > 0 && !sending && (
        <p role="status" className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {out} of {texts.length} published. The rest are kept here.
        </p>
      )}
      {thinking && (
        <div className="mt-2 space-y-2" aria-hidden data-testid="answer-ideas-coming">
          {["w-3/5", "w-4/5", "w-1/2"].map((width) => (
            <div key={width} className="rounded-xl border border-border px-3 py-3">
              <div className={cn("h-3 animate-pulse rounded-full bg-slate-200 dark:bg-slate-700", width)} />
            </div>
          ))}
        </div>
      )}
      {picking && (
        <div role="group" aria-label={`Ideas for your ${word}`} className="mt-2 space-y-2" data-testid="answer-ideas">
          {picking.all.map((idea) => (
            <button
              key={idea}
              type="button"
              onClick={() => pick(idea)}
              className="block min-h-11 w-full whitespace-pre-line rounded-xl border border-border px-3 py-2.5 text-left text-sm leading-snug text-slate-800 transition-colors hover:border-brand-primary/50 hover:bg-brand-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 dark:text-slate-100"
              data-testid="answer-idea"
            >
              {idea}
            </button>
          ))}
          <p className="text-xs text-slate-500 dark:text-slate-400">
            From this conversation{picking.voiced && " and how you write"}. Pick one, then make it yours.
          </p>
        </div>
      )}
      {same && (
        <p role="status" className="mt-2 text-xs text-slate-600 dark:text-slate-300" data-testid="answer-same">
          {same}
        </p>
      )}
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
        {/* Once some of it is out, what is left is the reader's to finish. */}
        {assistant &&
          !sent &&
          (helping ? (
            <>
              <span role="status" className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />{" "}
                {thinking ? "Reading the conversation…" : "Writing…"}
              </span>
              <Button type="button" size="sm" variant="ghost" onClick={() => helping.stop.abort()}>
                Stop
              </Button>
            </>
          ) : at > 0 && blank ? null : blank || picking ? (
            <>
              <HelpButton onClick={() => void help("ideas")}>{picking ? "More ideas" : "Help me write"}</HelpButton>
              {picking && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="px-2 text-slate-600 dark:text-slate-300"
                  onClick={() => {
                    if (!blank) return setIdeas(null);
                    inChat();
                    onClose();
                  }}
                >
                  {blank ? "Continue in chat" : "Keep mine"}
                </Button>
              )}
            </>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <HelpButton disabled={sending}>Help me write</HelpButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                onCloseAutoFocus={(e) => {
                  e.preventDefault();
                  // The box takes the cursor back, not the button; or the chat does. Only now, with the
                  // menu gone: taken away together, the two leave the page behind them locked.
                  if (!toChat.current) return box()?.focus({ preventScroll: true });
                  toChat.current = false;
                  setTimeout(() => {
                    inChat();
                    onClose();
                  }, 0);
                }}
              >
                {CHANGES.filter(({ how }) => at === 0 || how !== "ideas").map(({ how, label }) => (
                  <DropdownMenuItem key={how} onSelect={() => void help(how)}>
                    {label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void (toChat.current = true)}>Continue in chat</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ))}
        {before && before.at === at && before.helped === text && !helping && (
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
          {(sent || said.length > 0) && !sending && !helping && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-slate-600 dark:text-slate-300"
              onClick={() => {
                dropAnswerDraft(me.pubkey, on.event.id, as);
                // What is out stays out: the thread ends there.
                if (sent && out) onPublished(sent.out[0], out > 1 ? sent.out : undefined);
                else onClose();
              }}
            >
              {out ? "Stop here" : "Discard"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="rounded-full px-4"
            onClick={() => void publish()}
            disabled={sending || !!helping || !said.length}
            data-testid="answer-publish"
          >
            {sending ? (
              <>
                <Loader2 className="animate-spin" /> Publishing
                {long ? ` ${Math.min(out + 1, texts.length)} of ${texts.length}…` : "…"}
              </>
            ) : sent ? (
              "Continue"
            ) : unsent ? (
              "Try again"
            ) : said.length > 1 ? (
              `Publish all ${said.length}`
            ) : (
              "Publish"
            )}
          </Button>
        </div>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Public, under your name.{on.event.pubkey !== me.pubkey && ` ${on.author} is tagged.`}
        {long && " Your signer may ask once for each post."}
      </p>
    </section>
  );
}
