/**
 * Answering a post, or quoting it, where it is read. A page's own post has a row to start from
 * (`AnswerRow`), a comment and a card in a list two small icons (`AnswerIcons`, `AnswerOnCard`), and
 * each has a place under it
 * (`AnswerPlace`) where the box opens and where what was published from it shows. On a phone the
 * box comes up from the bottom, with the post in it. One is open at a time (lib/answerBox).
 *
 * Signed out, it is all there: pressed, it asks for sign-in, and the box is open on the way back.
 */
import { Suspense, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Check, Loader2, MessageCircle, Quote, Trash2 } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { signingProblem } from "@/accounts/signing";
import type { AccountDisplay } from "@/accounts/display";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { Face } from "@/components/share/answer/Face";
import { Button } from "@/components/ui/button";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useIsMobile } from "@/hooks/use-mobile";
import { useLoginHref } from "@/hooks/useLoginHref";
import {
  addSaid,
  closeAnswer,
  openAnswer,
  saidDeleted,
  takeWanted,
  useAnswerPlace,
  useOpenAnswer,
  useSaid,
  wantAnswer,
  type SaidHere,
} from "@/lib/answerBox";
import { useAnswerDrafts } from "@/lib/answerDrafts";
import { answerWays, commentedOn, isReplyTo, type AnswerAs } from "@/lib/answerWays";
import { mentionPubkeysFromContent, type MinimalEvent } from "@/lib/noteRefs";
import { lazyWithReload } from "@/lib/lazyWithReload";
import { loginHref } from "@/lib/loginHref";
import { nameIn, shortNpub } from "@/lib/displayName";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";

// Fetched when a reader reaches for it: a feed is mostly read, and is on the first page people open.
const AnswerOpen = lazyWithReload(() => import("@/components/share/answer/AnswerOpen"));
const reachFor = { onPointerEnter: () => void AnswerOpen.preload(), onFocus: () => void AnswerOpen.preload() };

/**
 * Opens the box under a post, at one of its places where that is said; signed out, asks for sign-in
 * first, and comes back to this page, or to `back`.
 */
export function useStartAnswer(on: string, at?: string, back?: string): (as: AnswerAs) => void {
  const me = useActiveAccountDisplay()?.pubkey;
  const [, navigate] = useLocation();
  const here = useLoginHref();
  return (as) => {
    if (me) return openAnswer(on, as, at);
    wantAnswer(on, as);
    navigate(back ? loginHref(back, "") : here);
  };
}

/** Under a comment: two small icons, always there to see. */
export function AnswerIcons({
  event,
  author,
  at,
  back,
}: {
  event: MinimalEvent;
  author: string;
  /** The place under it that they open, and where a reader who has to sign in comes back to. */
  at?: string;
  back?: string;
}) {
  const start = useStartAnswer(event.id, at, back);
  const ways = answerWays(event);
  if (!ways.length) return null;
  return (
    <div className="-mb-1.5 -ml-2 mt-1 flex items-center gap-1" data-testid="answer-icons" data-noopen="" {...reachFor}>
      {ways.map((as) => {
        const Icon = as === "quote" ? Quote : MessageCircle;
        const word = as === "quote" ? "Quote" : isReplyTo(event) ? "Reply" : "Comment";
        return (
          <button
            key={as}
            type="button"
            onClick={() => start(as)}
            aria-label={
              as === "quote"
                ? `Quote ${author}`
                : isReplyTo(event)
                  ? `Reply to ${author}`
                  : `Comment on ${commentedOn({ event, author })}`
            }
            title={word}
            className="flex h-9 min-w-9 items-center justify-center rounded-full text-slate-500 hover:bg-brand-primary/10 hover:text-brand-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 dark:text-slate-400"
            data-testid={`answer-icon-${as}`}
          >
            <Icon className="h-4 w-4" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

/**
 * Along the foot of a post's or an article's card in a list: the two icons, and the box under them,
 * in the card. What was published from it is said in a line: the card stays the post's.
 */
export function AnswerOnCard({
  event,
  author: said,
  beside,
}: {
  event: MinimalEvent;
  /** Its author's name, where the page has it; else it is looked up. */
  author?: string;
  /** Said on the icons' line, across from them; there whether or not it can be answered. */
  beside?: ReactNode;
}) {
  const at = useId();
  const offered = answerWays(event).length > 0;
  const unnamed = useMemo(() => (said || !offered ? [] : [event.pubkey]), [said, offered, event.pubkey]);
  const found = useLiveProfiles(unnamed).get(event.pubkey);
  if (!offered) return <>{beside}</>;
  const author = said || nameIn(found) || shortNpub(event.pubkey);
  return (
    // The card opens the post's page on a click anywhere in it, and hears the ones in the sheet too.
    <div onClick={(e) => e.stopPropagation()}>
      {/* Signed in from here, a reader comes back to the post's own page: a feed has moved on by then. */}
      <div className="flex items-center justify-between gap-2" data-testid="answer-foot">
        <AnswerIcons event={event} author={author} at={at} back={eventPath(event)} />
        {/* Level with the icons, which sit low in the line to keep the card's foot tight. */}
        {beside && <div className="translate-y-1">{beside}</div>}
      </div>
      <AnswerPlace event={event} author={author} at={at} onCard />
    </div>
  );
}

/** Under the post a page is about: somewhere to write that looks it, and Quote. The box takes its place. */
export function AnswerRow({
  event,
  author,
  none = false,
}: {
  event: MinimalEvent;
  author: string;
  /** Nobody has answered it yet, as far as is known. */
  none?: boolean;
}) {
  const me = useActiveAccountDisplay();
  const start = useStartAnswer(event.id);
  const open = useOpenAnswer();
  const narrow = useIsMobile();
  const drafts = useAnswerDrafts(me?.pubkey);
  const ways = answerWays(event);
  if (!ways.length) return null;
  const answer = ways.find((as) => as !== "quote");
  const begun = answer && drafts.find((d) => d.on.event.id === event.id && d.as === answer)?.text;
  const word = isReplyTo(event) ? "reply" : "comment";
  return (
    <div className="space-y-2">
      {(narrow || open?.on !== event.id) && (
        <div className="flex items-center gap-2" data-testid="answer-row" {...reachFor}>
          {answer && (
            <>
              <Face picture={me?.picture} />
              <button
                type="button"
                onClick={() => start(answer)}
                className="flex h-11 min-w-0 flex-1 items-center rounded-full border border-slate-200 bg-white px-4 text-left text-sm text-slate-500 transition-colors hover:border-brand-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                data-testid="answer-start"
              >
                <span className="truncate">
                  {begun ? (
                    <>
                      <span className="font-medium text-slate-700 dark:text-slate-200">Your draft:</span> {begun}
                    </>
                  ) : none ? (
                    `Be the first to ${word}`
                  ) : (
                    `Write a ${word}…`
                  )}
                </span>
              </button>
            </>
          )}
          {ways.includes("quote") && (
            <Button
              type="button"
              variant="outline"
              onClick={() => start("quote")}
              className="h-11 shrink-0 rounded-full"
              data-testid="answer-quote"
            >
              <Quote aria-hidden /> Quote
            </Button>
          )}
        </div>
      )}
      <AnswerPlace event={event} author={author} />
    </div>
  );
}

/** Where the box for a post opens, and what was published from it shows. */
export function AnswerPlace({
  event,
  author,
  at,
  onCard = false,
}: {
  event: MinimalEvent;
  author: string;
  /** Which place this is, where the post may have several on the page. */
  at?: string;
  onCard?: boolean;
}) {
  const me = useActiveAccountDisplay();
  const narrow = useIsMobile();
  const own = useId();
  const open = useAnswerPlace(event.id, at ?? own);
  const said = useSaid().filter((s) => s.on === event.id && s.event.pubkey === me?.pubkey);
  const signedIn = !!me;
  // Pressed before signing in, and back: the box is open.
  useEffect(() => {
    const as = signedIn ? takeWanted(event.id) : null;
    if (as) openAnswer(event.id, as);
  }, [signedIn, event.id]);
  const as = me && open && answerWays(event).includes(open) ? open : null;
  if (!me || (!as && !said.length)) return null;
  return (
    <div className={cn("space-y-2", onCard && "mb-2 mt-2")} data-testid="answer-place">
      {as && (
        // Nothing to see for the moment the box takes to arrive.
        <Suspense fallback={null}>
          <AnswerOpen
            key={`${me.pubkey}:${as}`}
            me={me}
            on={{ event: event as NostrEvent, author }}
            as={as}
            sheet={narrow}
            onClose={closeAnswer}
            onPublished={(published) => {
              addSaid({ on: event.id, as, event: published });
              closeAnswer();
            }}
          />
        </Suspense>
      )}
      {said.map((s) => (
        <SaidUnder key={s.event.id} said={s} me={me} brief={onCard} />
      ))}
    </div>
  );
}

/** What was just published: an answer as it reads in the conversation, a quote by its link; with Delete. */
function SaidUnder({
  said: { event, as, deleted },
  me,
  brief,
}: {
  said: SaidHere;
  me: AccountDisplay;
  /** In a line, without what was said. */
  brief: boolean;
}) {
  const [asked, setAsked] = useState(false);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const named = useMemo(() => mentionPubkeysFromContent(event.content), [event.content]);
  const profiles = useLiveProfiles(named);
  const word = as === "quote" ? "quote" : as;
  if (deleted)
    return (
      <p
        className="rounded-xl border border-border p-3 text-sm text-slate-600 dark:text-slate-300"
        data-testid="answer-deleted"
      >
        Relays were asked to delete your {word}. Copies may remain on relays that don&apos;t follow the request.
      </p>
    );
  const remove = async () => {
    setWorking(true);
    setProblem(null);
    try {
      const { deletePost } = await import("@/services/notes");
      await deletePost(event);
      saidDeleted(event.id);
    } catch (e) {
      setProblem(signingProblem(e, "Relays couldn't be asked just now. Try again."));
      setWorking(false);
    }
  };
  return (
    <div data-testid="answer-said" role="status">
      <div className="flex min-h-9 flex-wrap items-center gap-x-1 text-xs text-slate-600 dark:text-slate-300">
        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <span className="font-semibold">
          {as === "quote" ? "Quoted" : brief ? (as === "reply" ? "Replied" : "Commented") : `Your ${word} is published`}
        </span>
        <Button size="sm" variant="ghost" className="h-9 px-2 text-xs" asChild>
          <Link href={eventPath(event)}>See it</Link>
        </Button>
        {!asked && (
          <Button size="sm" variant="ghost" className="h-9 px-2 text-xs" onClick={() => setAsked(true)}>
            Delete
          </Button>
        )}
      </div>
      {asked && (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <span>Relays are asked to remove it. Most do, but copies may remain.</span>
          <Button size="sm" variant="destructive" onClick={() => void remove()} disabled={working}>
            {working ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete it
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setAsked(false)} disabled={working}>
            Keep it
          </Button>
        </div>
      )}
      {problem && (
        <p role="alert" className="mb-2 text-xs text-red-700 dark:text-red-300">
          {problem}
        </p>
      )}
      {as !== "quote" && !brief && (
        <EmbeddedNoteCard
          event={event}
          author={{ display_name: me.displayName, picture: me.picture, nip05: me.nip05 }}
          profiles={profiles}
          href={eventPath(event)}
        />
      )}
    </div>
  );
}
