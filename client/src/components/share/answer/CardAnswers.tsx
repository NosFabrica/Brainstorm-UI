/**
 * What was said to a post, unfolded under its card without leaving the page: somewhere to write, a
 * few answers (lib/firstAnswers: the most trusted people's first), and the way to all of them. As on
 * the post's page, people who aren't verified in the reader's Perspective are left out.
 * Each has its own icons; its own answers are on its page, so the card never grows a tree.
 */
import { useMemo } from "react";
import { Link } from "wouter";
import { AnswerOnCard } from "@/components/share/answer/Answer";
import { Face } from "@/components/share/answer/Face";
import { EmbeddedNoteCard } from "@/components/share/EmbeddedNoteCard";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useCommenterScores } from "@/hooks/useCommenterScores";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { isReplyTo, saidCount } from "@/lib/answerWays";
import { nameOf } from "@/lib/displayName";
import { firstAnswers } from "@/lib/firstAnswers";
import { collectRefs, type MinimalEvent } from "@/lib/noteRefs";
import { eventPath } from "@/lib/shareId";
import { DEFAULT_VERIFIED_LINE } from "@/services/trustThreshold";

/** Answers shown under a card, at most. */
const ROOM = 3;

export default function CardAnswers({
  event,
  answers,
  onWrite,
}: {
  event: MinimalEvent;
  answers: MinimalEvent[];
  /** Opens the box; left out while it is open, and where it can't be answered. */
  onWrite?: () => void;
}) {
  const me = useActiveAccountDisplay();
  const authors = useMemo(() => [...new Set(answers.map((a) => a.pubkey))], [answers]);
  const { scoreOf: trustOf, standing } = useCommenterScores(authors, { now: true });
  // Not drawn in one order and then another, or before it is known who is verified: a reader would lose their place.
  const ordered = authors.every((pk) => pk === me?.pubkey || standing(pk, DEFAULT_VERIFIED_LINE) !== "waiting");
  const passing = useMemo(
    () =>
      ordered
        ? // One's own is what they look for first.
          firstAnswers(event, answers, (pk) => (pk === me?.pubkey ? 2 : trustOf(pk)), answers.length).filter(
            (a) => a.pubkey === me?.pubkey || standing(a.pubkey, DEFAULT_VERIFIED_LINE) === "passes",
          )
        : [],
    [ordered, event, answers, me?.pubkey, trustOf, standing],
  );
  const shown = useMemo(() => passing.slice(0, ROOM), [passing]);
  const people = useMemo(() => [...new Set([...shown.map((a) => a.pubkey), ...collectRefs(shown).pubkeys])], [shown]);
  const profiles = useLiveProfiles(people);
  const more = answers.length > shown.length;
  return (
    <div
      className="mb-2 mt-2 space-y-1 border-l-2 border-brand-primary/20 pl-2 duration-200 animate-in fade-in slide-in-from-top-1 motion-reduce:animate-none sm:pl-3"
      data-testid="card-answers"
    >
      {onWrite && (
        <button
          type="button"
          onClick={onWrite}
          className="flex h-10 w-full items-center gap-2 rounded-full border border-slate-200 bg-white px-1.5 pr-4 text-left text-sm text-slate-500 transition-colors hover:border-brand-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
        >
          <Face picture={me?.picture} className="h-7 w-7" />
          Write a {isReplyTo(event) ? "reply" : "comment"}…
        </button>
      )}
      {!ordered && <div className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" aria-busy="true" />}
      {shown.map((answer) => (
        <div key={answer.id} data-testid="card-answer">
          <EmbeddedNoteCard
            event={answer}
            author={profiles.get(answer.pubkey)}
            profiles={profiles}
            href={eventPath(answer)}
            plain
            trustScore01={trustOf(answer.pubkey)}
            footer={<AnswerOnCard event={answer} author={nameOf(answer.pubkey, profiles)} leads />}
          />
        </div>
      ))}
      {ordered && !shown.length && (
        <p className="px-2 py-1 text-xs text-slate-500 dark:text-slate-400" data-testid="card-answers-none">
          Nobody verified has answered yet.
        </p>
      )}
      {ordered && more && (
        <Link
          href={eventPath(event)}
          className="inline-flex h-9 items-center rounded-full px-2 text-sm font-semibold text-brand-link hover:bg-brand-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
          data-testid="card-answers-all"
        >
          See all {saidCount(event, answers.length)}
        </Link>
      )}
    </div>
  );
}
