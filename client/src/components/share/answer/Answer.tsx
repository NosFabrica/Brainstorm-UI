/**
 * Answering a post, or quoting or reposting it, where it is read. A page's own post has a row to start from
 * (`AnswerRow`), a comment and a card in a list small icons (`AnswerIcons`, `AnswerOnCard`), saving it among them, and
 * each has a place under it
 * (`AnswerPlace`) where the box opens and where what was published from it shows. A card whose post was
 * answered says how many did, and unfolds a few of them under it (`CardAnswers`). On a phone the
 * box comes up from the bottom, with the post in it. One is open at a time (lib/answerBox).
 *
 * Signed out, it is all there: pressed, it asks for sign-in, and the box is open on the way back.
 */
import { Suspense, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { MessageCircle, Quote, Repeat2 } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { Face } from "@/components/share/answer/Face";
import { RepostOrQuote } from "@/components/share/answer/RepostOrQuote";
import { SaidUnder } from "@/components/share/answer/SaidUnder";
import { SaveButton } from "@/components/share/SaveButton";
import { Button } from "@/components/ui/button";
import { useAnswers } from "@/hooks/useAnswers";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useIsMobile } from "@/hooks/use-mobile";
import { useLoginHref } from "@/hooks/useLoginHref";
import {
  addSaid,
  closeAnswer,
  openAnswer,
  takeWanted,
  useAnswerPlace,
  useOpenAnswer,
  useSaid,
  wantAnswer,
} from "@/lib/answerBox";
import { firstWords, useAnswerDrafts } from "@/lib/answerDrafts";
import { commentedOn, isReplyTo, saidCount, shortCount, underWays, type UnderAs } from "@/lib/answerWays";
import type { MinimalEvent } from "@/lib/noteRefs";
import { lazyWithReload } from "@/lib/lazyWithReload";
import { loginHref } from "@/lib/loginHref";
import { nameIn, shortNpub } from "@/lib/displayName";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";

// Fetched when a reader reaches for it: a feed is mostly read, and is on the first page people open.
const AnswerOpen = lazyWithReload(() => import("@/components/share/answer/AnswerOpen"));
const CardAnswers = lazyWithReload(() => import("@/components/share/answer/CardAnswers"));
const reach = () => void Promise.all([AnswerOpen.preload(), CardAnswers.preload()]);
const reachFor = { onPointerEnter: reach, onFocus: reach };

/**
 * Opens the box under a post, at one of its places where that is said; signed out, asks for sign-in
 * first, and comes back to this page, or to `back`.
 */
export function useStartAnswer(on: string, at?: string, back?: string): (as: UnderAs) => void {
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
  answers = 0,
  onAnswers,
  unfolded,
  at,
  back,
}: {
  event: MinimalEvent;
  author: string;
  /** How many answered it: said on the bubble, which then shows them (`onAnswers`) rather than ask for another. */
  answers?: number;
  onAnswers?: () => void;
  /** They are showing, where they show in place. */
  unfolded?: boolean;
  /** The place under it that they open, and where a reader who has to sign in comes back to. */
  at?: string;
  back?: string;
}) {
  const start = useStartAnswer(event.id, at, back);
  const all = underWays(event);
  if (!all.length) return null;
  // Passing it on is one icon, which asks which way.
  const ways = all.includes("repost") ? all.filter((as) => as !== "quote") : all;
  return (
    <div className="-mb-1.5 -ml-2 mt-1 flex items-center gap-1" data-testid="answer-icons" data-noopen="" {...reachFor}>
      {ways.map((as) => {
        const repost = as === "repost";
        const Icon = repost ? Repeat2 : as === "quote" ? Quote : MessageCircle;
        const count = !repost && as !== "quote" && onAnswers ? answers : 0;
        const word = repost ? "Repost or quote" : as === "quote" ? "Quote" : isReplyTo(event) ? "Reply" : "Comment";
        const button = (
          <button
            key={as}
            type="button"
            onClick={repost ? undefined : count ? onAnswers : () => start(as)}
            aria-expanded={count ? unfolded : undefined}
            aria-label={
              repost
                ? `Repost or quote ${author}`
                : as === "quote"
                  ? `Quote ${author}`
                  : isReplyTo(event)
                    ? `${count ? saidCount(event, count) : "Reply"} to ${author}`
                    : `${count ? saidCount(event, count) : "Comment"} on ${commentedOn({ event, author })}`
            }
            title={count ? saidCount(event, count) : word}
            className={cn(
              "flex h-9 min-w-9 items-center justify-center gap-1 rounded-full hover:bg-brand-primary/10 hover:text-brand-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40",
              count ? "px-2.5 text-brand-link" : "text-slate-500 dark:text-slate-400",
            )}
            data-testid={`answer-icon-${as}`}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {count > 0 && <span className="text-xs font-semibold tabular-nums">{shortCount(count)}</span>}
          </button>
        );
        return repost ? (
          <RepostOrQuote key={as} event={event} at={at} back={back}>
            {button}
          </RepostOrQuote>
        ) : (
          button
        );
      })}
      <SaveButton event={event} of={isReplyTo(event) ? `${author}'s post` : commentedOn({ event, author })} />
    </div>
  );
}

/**
 * Along the foot of a post's or an article's card in a list: the two icons, and the box under them,
 * in the card. What was published from it is said in a line: the card stays the post's.
 */
export function AnswerOnCard({ beside, ...card }: OnCard) {
  // Where it can't be answered there is nothing to look up either.
  return underWays(card.event).length ? <AnswerableCard {...card} beside={beside} /> : <>{beside}</>;
}

type OnCard = {
  event: MinimalEvent;
  /** Its author's name, where the page has it; else it is looked up. */
  author?: string;
  /** Said on the icons' line, across from them; there whether or not it can be answered. */
  beside?: ReactNode;
  /** Its answers are a page away, not unfolded here: it is an answer in a card itself. */
  leads?: boolean;
};

function AnswerableCard({ event, author: said, beside, leads = false }: OnCard) {
  const at = useId();
  const [, navigate] = useLocation();
  const [unfolded, setUnfolded] = useState(false);
  const narrow = useIsMobile();
  const writing = useAnswerPlace(event.id, at);
  const start = useStartAnswer(event.id, at, eventPath(event));
  const answer = underWays(event).find((as) => as !== "quote" && as !== "repost");
  const unnamed = useMemo(() => (said ? [] : [event.pubkey]), [said, event.pubkey]);
  const found = useLiveProfiles(unnamed).get(event.pubkey);
  const answers = useAnswers(event);
  const author = said || nameIn(found) || shortNpub(event.pubkey);
  return (
    // The card opens the post's page on a click anywhere in it, and hears the ones in the sheet too.
    <div onClick={(e) => e.stopPropagation()}>
      {/* Signed in from here, a reader comes back to the post's own page: a feed has moved on by then. */}
      <div className="flex items-center justify-between gap-2" data-testid="answer-foot">
        <AnswerIcons
          event={event}
          author={author}
          answers={answers.length}
          onAnswers={() => (leads ? navigate(eventPath(event)) : setUnfolded((shown) => !shown))}
          unfolded={leads ? undefined : unfolded}
          at={at}
          back={eventPath(event)}
        />
        {/* Level with the icons, which sit low in the line to keep the card's foot tight. */}
        {beside && <div className="translate-y-1">{beside}</div>}
      </div>
      <AnswerPlace event={event} author={author} at={at} onCard />
      {unfolded && answers.length > 0 && (
        <Suspense fallback={null}>
          <CardAnswers
            event={event}
            answers={answers}
            // The box, open in the card, is the place to write.
            onWrite={answer && (narrow || !writing) ? () => start(answer) : undefined}
          />
        </Suspense>
      )}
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
  const ways = underWays(event);
  if (!ways.length) return null;
  const answer = ways.find((as) => as !== "quote" && as !== "repost");
  const draft = drafts.find((d) => d.on.event.id === event.id && d.as === answer);
  const begun = draft && firstWords(draft);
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
          {ways.includes("repost") ? (
            <RepostOrQuote event={event}>
              <Button
                type="button"
                variant="outline"
                aria-label="Repost or quote"
                className="h-11 min-w-11 rounded-full px-3 sm:px-4"
                data-testid="answer-repost"
              >
                <Repeat2 aria-hidden /> <span className="hidden sm:inline">Repost</span>
              </Button>
            </RepostOrQuote>
          ) : (
            ways.includes("quote") && (
              <Button
                type="button"
                variant="outline"
                onClick={() => start("quote")}
                className="h-11 shrink-0 rounded-full"
                data-testid="answer-quote"
              >
                <Quote aria-hidden /> Quote
              </Button>
            )
          )}
          <SaveButton event={event} of={isReplyTo(event) ? `${author}'s post` : commentedOn({ event, author })} large />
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
  const as = me && open && underWays(event).includes(open) ? open : null;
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
            onClose={() => closeAnswer()}
            onPublished={(published, thread) => {
              addSaid({ on: event.id, as, event: published, ...(thread && { thread }) });
              closeAnswer(event.id);
            }}
          />
        </Suspense>
      )}
      {/* Asked about again, the box itself says it was reposted. */}
      {said
        .filter((s) => as !== "repost" || s.as !== "repost")
        .map((s) => (
          <SaidUnder key={s.event.id} said={s} me={me} brief={onCard} />
        ))}
    </div>
  );
}
