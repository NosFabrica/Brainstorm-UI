import { memo, useMemo, useState, useRef, useEffect, useCallback } from "react";
import { EventMenu } from "@/components/share/eventPage/EventMenu";
import { useAssistant } from "@/hooks/useAssistant";
import { eventShortLink, useMintShortLink } from "@/hooks/useShortLink";
import type { Filter } from "applesauce-core/helpers/filter";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { Link } from "wouter";
import { MessageSquare, ArrowRight, SlidersHorizontal, Loader2 } from "lucide-react";
import { fetchEventsByFilter, fetchFromSearchRelayByFilters } from "@/services/nostr";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { askReplies, NIP22_KINDS, repliesKey, replyFilters, REPLIES_WINDOW } from "@/services/threadReplies";
import { PROFILE_RELAYS } from "@/lib/relays";
import { triggerScoringAndAnchor } from "@/services/trustAnchor";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useVerifiedNoFollows } from "@/hooks/useVerifiedNoFollows";
import { apiClient } from "@/services/api";
import { lookupTrustSignals } from "@/services/trustSignals";
import { collectRefs, type MinimalEvent } from "@/lib/noteRefs";
import { AnswerIcons, AnswerPlace, AnswerRow } from "@/components/share/answer/Answer";
import { CommentReplies, FACES } from "@/components/share/CommentReplies";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { useSaid } from "@/lib/answerBox";
import { answerWays } from "@/lib/answerWays";
import { nameOf } from "@/lib/displayName";
import { repliesUnder } from "@/lib/repliesUnder";
import { neventFor, nostrUriForEvent, eventPath } from "@/lib/shareId";
import { DEFAULT_VERIFIED_LINE, TIER_THRESHOLDS, TIER_LABELS } from "@/services/trustThreshold";
import { useTierGranularity } from "@/hooks/useTierGranularity";
import { useActivePerspective } from "@/hooks/useActivePerspective";
import { useCanSearchMywot } from "@/hooks/useCanSearchMywot";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useHasSession } from "@/hooks/useHasSession";

type ProfileLite = { name?: string; display_name?: string; picture?: string; nip05?: string };

const TEASER_COUNT = 5;
/** Comments one filter asks the replies of: relays turn down very long ones. */
const UNDER_BATCH = 100;
const TRUST_FILTERS = [
  { key: "all", label: "All", min: 0 },
  { key: "trusted", label: `${TIER_LABELS.trusted}+`, min: TIER_THRESHOLDS.medium_high },
  { key: "high", label: TIER_LABELS.high, min: TIER_THRESHOLDS.high },
] as const;
// Decision 7: under the Simple ladder there is one line worth filtering on.
const SIMPLE_TRUST_FILTERS = [
  { key: "all", label: "All", min: 0 },
  { key: "verified", label: "Verified", min: DEFAULT_VERIFIED_LINE },
] as const;

/**
 * The reply thread for an event. Anonymous viewers see a teaser (top few) then a
 * signup gate; logged-in viewers get the full thread plus a CLIENT-CONTROLLED
 * trust filter — hide comments from people below their Web-of-Trust bar (the
 * game-changer: a decentralized, user-owned discussion filter). House scores
 * come from one batched lookup; personal scores are still per-pubkey.
 */
/** The name of the scoped coordinate a comment is on — its parent's (`a`) before its root's (`A`) — unless it is on the page's own. */
function scopeOf(reply: MinimalEvent, scope: ReadonlyMap<string, string>, own?: string): string | null {
  for (const name of ["a", "A"]) {
    for (const t of reply.tags) {
      if (t[0] !== name || !t[1]) continue;
      if (t[1] === own) return null;
      const label = scope.get(t[1]);
      if (label) return label;
    }
  }
  return null;
}

/**
 * One comment. Memoised, and handed its own score as a value: each batch of
 * scores (setScoreVersion) re-renders the thread, and only the rows whose
 * commenter was just scored draw again.
 *
 * Skipped while offscreen (`content-visibility: auto`), a thread can hold a
 * few hundred: nothing in a row measures its layout or the scroll, and the
 * remembered size (`auto`) keeps the scrollbar from jumping once a row has
 * been seen.
 */
/** A comment's ⋯: there for whoever has a chat to ask about it. The same rows as on the comment's own page. */
function CommentMenu({ reply, author, href }: { reply: MinimalEvent; author: string; href: string }) {
  const nevent = neventFor(reply.id, [], reply.pubkey);
  const mint = useMintShortLink(eventShortLink(reply, { relays: [] }));
  const { origin } = window.location;
  return (
    <EventMenu
      note={reply}
      author={author}
      id={reply.id}
      nevent={nevent}
      naddr={null}
      uri={nostrUriForEvent(reply.id, [], reply.pubkey)}
      shareUrl={`${origin}${href}`}
      mint={mint}
      origin={false}
    />
  );
}

const CommentRow = memo(function CommentRow({
  reply,
  on,
  author,
  profiles,
  href,
  score,
  replies,
  repliers,
}: {
  reply: MinimalEvent;
  on: string | null;
  author: ProfileLite | undefined;
  profiles: Map<string, ProfileLite>;
  href: string;
  score: number | null | undefined;
  /** How many replies it has, and who by (pubkeys, comma-joined: a value, for the memo). */
  replies: number;
  repliers: string;
}) {
  const name = nameOf(reply.pubkey, profiles);
  const assistant = !!useAssistant();
  const icons = (
    <div className="flex min-w-0 items-end gap-1">
      <AnswerIcons event={reply} author={name} />
      {replies > 0 && (
        // Level with the icons, which sit low in the line to keep the card's foot tight.
        <div className="-mb-1.5">
          <CommentReplies count={replies} by={repliers.split(",")} to={name} href={href} profiles={profiles} />
        </div>
      )}
    </div>
  );
  return (
    <>
      <div className="[contain-intrinsic-size:auto_180px] [content-visibility:auto]" data-testid="thread-comment">
        {on && (
          <p className="mb-1 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-comment-on">
            on <span className="font-semibold text-slate-700 dark:text-slate-200">{on}</span>
          </p>
        )}
        <EmbeddedNoteCard
          event={reply}
          author={author}
          profiles={profiles}
          href={href}
          trustScore01={score}
          footer={
            assistant ? (
              <div className="flex items-end justify-between gap-2" data-noopen="">
                {icons}
                <CommentMenu reply={reply} author={name} href={href} />
              </div>
            ) : (
              icons
            )
          }
        />
      </div>
      {/* Beside the row, not in it: a row is skipped while it's offscreen, and what is being written in it isn't. */}
      <AnswerPlace event={reply} author={name} />
    </>
  );
});

export function EventThread({
  eventId,
  addressCoord,
  authorNpub,
  relayHints,
  onGateChange,
  scope,
  answer,
}: {
  eventId: string;
  /** For addressable roots (e.g. NIP-23 articles): the `kind:pubkey:dtag`
      coordinate, so NIP-22 comments tagging `#A`/`#a` are fetched too. */
  addressCoord?: string;
  /** More coordinates whose comments belong in this thread — a book's
      sections and parts — each with the name it is shown under ("on Section 3"). */
  scope?: ReadonlyMap<string, string>;
  authorNpub: string;
  relayHints: string[];
  /** Reports whether the anon signup gate is showing, so the page can hide its
      own (now-redundant) funnel. */
  onGateChange?: (gated: boolean) => void;
  /** What the conversation is on, to be answered or quoted from its head; left out where it isn't to be. */
  answer?: { event: MinimalEvent; author: string };
}) {
  const loggedIn = useHasSession();
  const [pov] = useActivePerspective();
  const { canUseMywot } = useCanSearchMywot();
  const usePersonal = loggedIn && canUseMywot && pov === "mywot";
  const povTag = usePersonal ? "mywot" : "house";

  // Return-here-after-auth: the current /e URL, so signup/onboarding brings them
  // straight back to this thread.
  const here = typeof window !== "undefined" ? window.location.pathname : "";
  const nextQ = here ? `next=${encodeURIComponent(here)}` : "";
  const loginHref = `/login?${[authorNpub ? `invite=${authorNpub}` : "", nextQ].filter(Boolean).join("&")}`;
  const buildWotHref = `/welcome${nextQ ? `?${nextQ}` : ""}`;

  // Existing users with follows just need to CALCULATE; an Account with no follows yet needs to
  // build a network first. Relay-verified rather than the raw local floor (which
  // is 0 whenever the login-time fetch failed); while the check runs, offer the
  // calculate CTA — /welcome is guarded now anyway, so misrouting there is the
  // cheaper mistake than telling a connected user to start over.
  const myPubkey = useActiveAccountDisplay()?.pubkey || "";
  const followVerification = useVerifiedNoFollows(myPubkey || undefined);
  const hasFollows = followVerification !== "none";
  const [calcTriggered, setCalcTriggered] = useState(false);
  // Kicking off a calculation is a ~5-minute, queue-consuming operation, so it
  // asks first — same contract as the dashboard's Recalculate. This link used to
  // fire triggerScoringAndAnchor on the first tap with no confirmation.
  const [confirmCalc, setConfirmCalc] = useState(false);

  const relays = useMemo(() => Array.from(new Set([...relayHints, ...PROFILE_RELAYS])), [relayHints]);
  // The scope as a value: a new Map with the same coordinates is the same ask.
  const scopeKey = scope ? [...scope.keys()].sort().join("\n") : "";
  const scopeFilters = useMemo((): Filter[] => {
    if (!scopeKey) return [];
    const coords = scopeKey.split("\n");
    return [
      { "#A": coords, kinds: NIP22_KINDS, limit: 150 },
      { "#a": coords, kinds: NIP22_KINDS, limit: 150 },
    ];
  }, [scopeKey]);

  const filters = useMemo(() => replyFilters(eventId, addressCoord), [eventId, addressCoord]);
  const repliesQuery = useStoreEvents(
    eventId ? repliesKey(eventId, addressCoord) : null,
    eventId ? filters : null,
    () => askReplies(eventId, addressCoord, relays),
    REPLIES_WINDOW,
  );
  // A book's chapters' comments, asked on their own once the book knows its
  // chapters: joining the thread's own ask would send it again, and bring its
  // spinner back, when the scope arrives. The search relay holds most of them.
  const scopeQuery = useStoreEvents(
    eventId && scopeKey ? `thread-scope:${eventId}:${scopeKey}` : null,
    scopeFilters.length ? scopeFilters : null,
    async () => {
      const [results, indexed] = await Promise.all([
        Promise.all(scopeFilters.map((f) => fetchEventsByFilter(f as Record<string, unknown>, relays, 7000))),
        fetchFromSearchRelayByFilters(scopeFilters as Record<string, unknown>[], 7000).catch(() => []),
      ]);
      return [...results.flat(), ...indexed];
    },
    { minMs: 60_000 },
  );

  const replies = useMemo(() => {
    const byId = new Map<string, MinimalEvent>();
    for (const e of [...repliesQuery.events, ...scopeQuery.events] as MinimalEvent[])
      if (e.id !== eventId) byId.set(e.id, e);
    return [...byId.values()].sort((a, b) => a.created_at - b.created_at);
  }, [repliesQuery.events, scopeQuery.events, eventId]);

  // Which of them were answered. A reply that names only the comment it answers never comes with the
  // post's own thread, so the comments are asked about too: all in one ask, once they are in.
  const underKey = repliesQuery.loading
    ? ""
    : replies
        .map((r) => r.id)
        .sort()
        .join(",");
  const underFilters = useMemo((): Filter[] => {
    const ids = underKey ? underKey.split(",") : [];
    const filters: Filter[] = [];
    for (let i = 0; i < ids.length; i += UNDER_BATCH)
      filters.push({ "#e": ids.slice(i, i + UNDER_BATCH), kinds: [1, ...NIP22_KINDS], limit: 300 });
    return filters;
  }, [underKey]);
  const underQuery = useStoreEvents(
    underKey ? `thread-under:${underKey}` : null,
    underFilters.length ? underFilters : null,
    async () => {
      const [results, indexed] = await Promise.all([
        Promise.all(underFilters.map((f) => fetchEventsByFilter(f as Record<string, unknown>, relays, 7000))),
        fetchFromSearchRelayByFilters(underFilters as Record<string, unknown>[], 7000).catch(() => []),
      ]);
      return [...results.flat(), ...indexed];
    },
    REPLIES_WINDOW,
  );
  const under = useMemo(
    () =>
      repliesUnder(
        replies.map((r) => r.id),
        [...replies, ...(underQuery.events as MinimalEvent[])],
      ),
    [replies, underQuery.events],
  );

  const refs = useMemo(() => collectRefs(replies), [replies]);
  const authorPubkeys = useMemo(
    () =>
      Array.from(
        new Set([
          ...replies.map((r) => r.pubkey),
          ...refs.pubkeys,
          ...[...under.values()].flatMap(({ by }) => by.slice(0, FACES)),
        ]),
      ),
    [replies, refs, under],
  );
  const profiles = useLiveProfiles(authorPubkeys) as Map<string, ProfileLite>;

  // --- Trust filter (logged-in) -------------------------------------------
  const [minTrust, setMinTrust] = useState(0);
  const [granularity] = useTierGranularity();
  const scoreCache = useRef(new Map<string, number | null>());
  const [scoreVersion, setScoreVersion] = useState(0);
  const [scoring, setScoring] = useState(false);

  const fetchScores = useCallback(
    async (pubkeys: string[]) => {
      const key = (pk: string) => `${povTag}:${pk}`;
      const todo = pubkeys.filter((pk) => !scoreCache.current.has(key(pk)));
      if (!todo.length) return;
      setScoring(true);
      if (!usePersonal) {
        const res = await Promise.all(todo.map(async (pk) => ({ pk, s: (await lookupTrustSignals(pk)).influence })));
        res.forEach((r) => scoreCache.current.set(key(r.pk), r.s));
        setScoreVersion((v) => v + 1);
        setScoring(false);
        return;
      }
      for (let i = 0; i < todo.length; i += 8) {
        const batch = todo.slice(i, i + 8);
        const res = await Promise.allSettled(
          batch.map(async (pk) => {
            const ov = (await apiClient.getUserOverview(pk)) as { data?: { influence?: unknown } };
            const s = ov?.data?.influence;
            return { pk, s: typeof s === "number" && Number.isFinite(s) ? s : null };
          }),
        );
        res.forEach((r) => {
          if (r.status === "fulfilled") scoreCache.current.set(key(r.value.pk), r.value.s);
        });
        setScoreVersion((v) => v + 1);
      }
      setScoring(false);
    },
    [povTag, usePersonal],
  );

  // Score every commenter as soon as the thread loads — the per-comment trust
  // ring/pill is always-on, not gated behind the filter. Anonymous viewers get
  // house scores (the batched lookup is unauthenticated), so their comment
  // avatars wear rings too.
  useEffect(() => {
    if (replies.length) {
      void fetchScores(Array.from(new Set(replies.map((r) => r.pubkey))));
    }
  }, [replies, fetchScores]);

  const scoreFor = (pk: string) => scoreCache.current.get(`${povTag}:${pk}`);

  // What was just published from this page shows under what it answers (AnswerPlace), so not here as well.
  const said = useSaid();
  const listed = useMemo(() => {
    const here = new Set(said.flatMap((s) => (s.thread ?? [s.event]).map((e) => e.id)));
    return here.size ? replies.filter((r) => !here.has(r.id)) : replies;
  }, [replies, said]);
  const filtered = useMemo(() => {
    if (minTrust <= 0) return listed;
    return listed.filter((r) => {
      // The reader's own is never theirs to be kept from.
      if (r.pubkey === myPubkey) return true;
      const s = scoreFor(r.pubkey);
      return s == null ? true : s >= minTrust; // not-yet-scored stays visible
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listed, minTrust, scoreVersion, povTag, myPubkey]);

  const hiddenCount = listed.length - filtered.length;
  const shown = loggedIn ? filtered : replies.slice(0, TEASER_COUNT);
  const gatedCount = replies.length - TEASER_COUNT;
  const isAnonGated = !loggedIn && gatedCount > 0;

  // Tell the page whether our signup gate is showing (so it drops its own funnel).
  useEffect(() => {
    onGateChange?.(isAnonGated);
    return () => onGateChange?.(false);
  }, [isAnonGated, onGateChange]);

  const start = answer && answerWays(answer.event).length > 0 && (
    <AnswerRow event={answer.event} author={answer.author} none={!repliesQuery.loading && replies.length === 0} />
  );
  if (repliesQuery.loading) {
    return (
      <div className="mt-6">
        {start}
        <div
          className="mt-6 flex items-center gap-2 text-sm text-slate-400 dark:text-slate-500"
          data-testid="thread-loading"
        >
          <Loader2 className="h-4 w-4 animate-spin" /> Loading comments…
        </div>
      </div>
    );
  }
  if (replies.length === 0) return start ? <section className="mt-6">{start}</section> : null;

  return (
    <section className="mt-6" data-testid="event-thread">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <MessageSquare className="h-4 w-4 text-slate-400 dark:text-slate-500" /> Comments{" "}
          <span className="font-semibold text-slate-400 dark:text-slate-500">({replies.length})</span>
        </h2>
        {loggedIn && (
          <div
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-800 dark:bg-slate-900"
            data-testid="thread-trust-filter"
            title="Filter comments by trust in your current perspective"
          >
            <SlidersHorizontal className="ml-1.5 h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
            {(granularity === "simple" ? SIMPLE_TRUST_FILTERS : TRUST_FILTERS).map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setMinTrust(f.min)}
                className={`rounded-md px-2 py-1 text-xs font-semibold transition-colors ${minTrust === f.min ? "bg-brand-primary text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"}`}
                data-testid={`thread-filter-${f.key}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {loggedIn && !usePersonal && (
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-filter-unlock">
          {calcTriggered ? (
            <span className="inline-flex items-center gap-1 text-brand-deep">
              <Loader2 className="h-3 w-3 animate-spin" /> Calculating your network — the filter switches to your
              perspective when it's ready.
            </span>
          ) : hasFollows ? (
            <>
              Filtering by the Brainstorm network.{" "}
              <button
                type="button"
                onClick={() => setConfirmCalc(true)}
                className="font-semibold text-brand-link hover:underline"
                data-testid="thread-calc-wot"
              >
                Use your own network to filter these →
              </button>
            </>
          ) : (
            <>
              Filtering by the Brainstorm network.{" "}
              <Link href={buildWotHref} className="font-semibold text-brand-link hover:underline">
                Follow a few people to filter by your own network →
              </Link>
            </>
          )}
        </p>
      )}

      {loggedIn && minTrust > 0 && (
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-filter-status">
          {scoring ? (
            <span className="inline-flex items-center gap-1">
              <Loader2 className="h-3 w-3 animate-spin" /> Scoring commenters in{" "}
              {usePersonal ? "your network" : "the Brainstorm network"}…
            </span>
          ) : (
            <>
              {hiddenCount} {hiddenCount === 1 ? "comment" : "comments"} hidden by your filter (
              {usePersonal ? "your network" : "the Brainstorm network"}).
            </>
          )}
        </p>
      )}

      {start && <div className="mb-3">{start}</div>}
      <div className="space-y-2">
        {shown.map((reply) => (
          <CommentRow
            key={reply.id}
            reply={reply}
            // A comment left on one of the scope's parts says which.
            on={scope ? scopeOf(reply, scope, addressCoord) : null}
            author={profiles.get(reply.pubkey)}
            profiles={profiles}
            href={eventPath(reply, relayHints)}
            score={scoreFor(reply.pubkey)}
            replies={under.get(reply.id)?.count ?? 0}
            repliers={under.get(reply.id)?.by.join(",") ?? ""}
          />
        ))}
      </div>

      {!loggedIn && gatedCount > 0 && (
        <div
          className="mt-3 rounded-2xl border border-brand-accent/25 bg-gradient-to-br from-brand-deep/[0.04] to-brand-accent/[0.06] p-5 text-center"
          data-testid="thread-gate"
        >
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">See the whole conversation</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-300">
            Create a free account to read all {replies.length} comments, see who engaged, and{" "}
            <span className="font-semibold text-brand-deep">filter the thread through your own network</span>.
          </p>
          <Link
            href={loginHref}
            className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover"
            data-testid="thread-gate-cta"
          >
            Create your free account <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">
            Free, takes a minute — no email required
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Already part of the network?{" "}
            <Link
              href={loginHref}
              className="font-semibold text-brand-link hover:underline"
              data-testid="thread-gate-signin"
            >
              Sign in →
            </Link>
          </p>
        </div>
      )}
      <AlertDialog open={confirmCalc} onOpenChange={setConfirmCalc}>
        <AlertDialogContent data-testid="modal-confirm-thread-calc">
          <AlertDialogHeader>
            <AlertDialogTitle>Build your network?</AlertDialogTitle>
            {/* Deliberately NOT the dashboard's wording: nothing is being replaced
                here, this is a first run. What it shares is the honest cost — the
                wait — and the same ask-before-you-start contract. */}
            <AlertDialogDescription>
              This builds your personal scores from the accounts you follow. It takes about 5 minutes, and this filter
              switches to your own perspective as soon as it's ready.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-thread-calc-cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(ev) => {
                ev.preventDefault();
                setConfirmCalc(false);
                if (myPubkey) {
                  void triggerScoringAndAnchor(myPubkey).then((start) => {
                    if (start.status === "queued") setCalcTriggered(true);
                  });
                }
              }}
              data-testid="button-thread-calc-confirm"
            >
              Calculate
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
