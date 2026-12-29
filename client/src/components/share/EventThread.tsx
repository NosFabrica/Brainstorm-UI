import { useMemo, useState, useEffect } from "react";
import { useEntryState } from "@/hooks/useEntryState";
import { Link } from "wouter";
import { MessageSquare, ArrowRight, SlidersHorizontal, Loader2 } from "lucide-react";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useIsMobile } from "@/hooks/use-mobile";
import { useThreadReplies } from "@/hooks/useThreadReplies";
import { threadRelays } from "@/services/threadReplies";
import { ThreadBranch } from "@/components/share/ThreadBranch";
import { triggerScoringAndAnchor } from "@/services/trustAnchor";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useVerifiedNoFollows } from "@/hooks/useVerifiedNoFollows";
import { useCommenterScores } from "@/hooks/useCommenterScores";
import { collectRefs, type MinimalEvent } from "@/lib/noteRefs";
import { AnswerRow } from "@/components/share/answer/Answer";
import { useOpenAnswer, useSaid, wantedOn } from "@/lib/answerBox";
import { answerWays } from "@/lib/answerWays";
import { eventsIn, firstOf, sieve, threadTree, without } from "@/lib/threadTree";
import { DEFAULT_VERIFIED_LINE, TIER_THRESHOLDS, TIER_LABELS } from "@/services/trustThreshold";
import { useTierGranularity } from "@/hooks/useTierGranularity";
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
// Without the people who aren't verified in the reader's Perspective: where a thread starts.
const CURATED = { key: "curated", label: "Curated", min: DEFAULT_VERIFIED_LINE } as const;
const ALL = { key: "all", label: "All", min: 0 } as const;
const TRUST_FILTERS = [
  CURATED,
  { key: "trusted", label: `${TIER_LABELS.trusted}+`, min: TIER_THRESHOLDS.medium_high },
  { key: "high", label: TIER_LABELS.high, min: TIER_THRESHOLDS.high },
  ALL,
] as const;
// Decision 7: under the Simple ladder there is one line worth filtering on.
const SIMPLE_TRUST_FILTERS = [CURATED, ALL] as const;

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
 * The reply thread for an event. Anonymous viewers see a teaser (top few) then a
 * signup gate; logged-in viewers get the full thread. Both start without the
 * comments of people who aren't verified in the reader's Perspective, and both
 * can move that line, or show everyone (a decentralized, user-owned discussion
 * filter). Scores, the house's or the reader's own, come in one batched lookup.
 */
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

  const relays = useMemo(() => threadRelays(relayHints), [relayHints]);
  // The scope as a value: a new Map with the same coordinates is the same ask.
  const scopeKey = scope ? [...scope.keys()].sort().join("\n") : "";
  const { replies, loading, settled } = useThreadReplies(eventId, addressCoord, scopeKey, relays);

  const refs = useMemo(() => collectRefs(replies), [replies]);
  const authorPubkeys = useMemo(
    () => Array.from(new Set([...replies.map((r) => r.pubkey), ...refs.pubkeys])),
    [replies, refs],
  );
  const profiles = useLiveProfiles(authorPubkeys) as Map<string, ProfileLite>;

  // --- Trust filter --------------------------------------------------------
  const [minTrust, setMinTrust] = useEntryState<number>("thread.minTrust", CURATED.min);
  const [granularity] = useTierGranularity();
  // Every commenter is scored whatever the filter: each comment wears its ring.
  const commenters = useMemo(() => replies.map((r) => r.pubkey), [replies]);
  const { personal: usePersonal, scoreOf: scoreFor, standing } = useCommenterScores(commenters);

  const tree = useMemo(() => threadTree(eventId, replies), [eventId, replies]);
  // What was just published from this page shows under what it answers (AnswerPlace), so not here as well.
  const said = useSaid();
  const listed = useMemo(
    () => without(tree, new Set(said.flatMap((s) => (s.thread ?? [s.event]).map((e) => e.id)))),
    [tree, said],
  );
  // Comments being answered here, or just answered: the box and the answer show under them, so they stay in sight.
  const writingOn = useOpenAnswer()?.on;
  const [wanted] = useState(wantedOn);
  const kept = useMemo(
    () => new Set([writingOn, wanted, ...said.map((s) => s.on)].filter((id): id is string => !!id)),
    [writingOn, wanted, said],
  );
  const { filtered, waiting } = useMemo(() => {
    // Not drawn before their score is in: a comment shown and then taken away is worse than one a moment late.
    const waiting = new Set<string>();
    const filtered = sieve(listed, (r) => {
      // The reader's own is never theirs to be kept from.
      if (r.pubkey === myPubkey || kept.has(r.id)) return true;
      const stands = standing(r.pubkey, minTrust);
      if (stands === "waiting") waiting.add(r.id);
      return stands === "passes";
    });
    return { filtered, waiting: waiting.size };
  }, [listed, minTrust, standing, myPubkey, kept]);

  const passing = eventsIn(filtered).length;
  const hiddenCount = eventsIn(listed).length - passing - waiting;
  const shown = loggedIn ? filtered : firstOf(filtered, TEASER_COUNT);
  const deepest = useIsMobile() ? 2 : 3;
  const look = { profiles, scoreOf: scoreFor, relayHints, deepest, kept };
  const gatedCount = passing + waiting - TEASER_COUNT;
  const isAnonGated = !loggedIn && gatedCount > 0;

  // Tell the page whether our signup gate is showing (so it drops its own funnel).
  useEffect(() => {
    onGateChange?.(isAnonGated);
    return () => onGateChange?.(false);
  }, [isAnonGated, onGateChange]);

  const start = answer && answerWays(answer.event).length > 0 && (
    <AnswerRow event={answer.event} author={answer.author} none={!loading && replies.length === 0} />
  );
  if (loading) {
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
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <MessageSquare className="h-4 w-4 text-slate-400 dark:text-slate-500" /> Comments{" "}
          <span className="font-semibold text-slate-400 dark:text-slate-500">({replies.length})</span>
        </h2>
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
      </div>

      {loggedIn && !usePersonal && (
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-filter-unlock">
          {calcTriggered ? (
            <span className="inline-flex items-center gap-1 text-brand-deep">
              <Loader2 className="h-3 w-3 animate-spin" /> Calculating your network. The filter switches to your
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

      {(waiting > 0 || hiddenCount > 0) && (
        <p className="mb-2 text-xs text-slate-500 dark:text-slate-400" data-testid="thread-filter-status">
          {waiting > 0 ? (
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
        {shown.map((node) => (
          <ThreadBranch
            key={node.event.id}
            // Not said to be missing while it is still being looked for.
            node={settled ? node : { ...node, lost: false }}
            look={look}
            // A comment left on one of the scope's parts says which.
            on={scope ? scopeOf(node.event, scope, addressCoord) : null}
          />
        ))}
      </div>

      {isAnonGated && (
        <div
          className="mt-3 rounded-2xl border border-brand-accent/25 bg-gradient-to-br from-brand-deep/[0.04] to-brand-accent/[0.06] p-5 text-center"
          data-testid="thread-gate"
        >
          <p className="text-sm font-bold text-slate-900 dark:text-slate-100">See the whole conversation</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-300">
            Create a free account to read all {replies.length} comments and{" "}
            <span className="font-semibold text-brand-deep">filter the thread through your own network</span>.
          </p>
          <Link
            href={loginHref}
            className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-brand-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover"
            data-testid="thread-gate-cta"
          >
            Create your free account <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500">Free, and you don&apos;t need an email</p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Already have an account?{" "}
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
