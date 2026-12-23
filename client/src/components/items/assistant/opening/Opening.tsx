/**
 * What the opening screen leads with: who answered the person and waits, and the draft they left
 * last; or, with neither, a few posts of the people they follow.
 */
import type { MouseEvent, ReactNode } from "react";
import { ChevronRight, FilePen } from "lucide-react";
import { Link } from "wouter";
import type { AttachedPost } from "@/hooks/useAssistant";
import type { PostOn } from "@/lib/postTemplate";
import type { Waiting } from "@/services/assistant/waiting";
import { PostRows, RowsToCome } from "./PostRows";

/** The draft left last, wherever it is: under a post, or in a conversation. */
export interface LeftDraft {
  /** "reply to Ana", "post". */
  what: string;
  words: string;
  open: () => void;
}

/** Two leave room for what there is to make, under them, on a small phone. */
const FEED_SHOWN = 2;

function Section({
  title,
  more,
  testId,
  children,
}: {
  title: string;
  more?: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <section className="w-full max-w-md" data-testid={testId}>
      <div className="flex items-baseline justify-between gap-3 px-1 pb-1.5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
        {more}
      </div>
      <div className="overflow-hidden rounded-2xl border border-border bg-background">{children}</div>
    </section>
  );
}

export function Opening({
  waiting,
  feed,
  draft,
  onPick,
  onOpen,
}: {
  waiting: Waiting[] | null;
  feed: PostOn[] | null;
  draft: LeftDraft | null;
  onPick: (picked: AttachedPost) => void;
  onOpen: (e: MouseEvent) => void;
}) {
  if (waiting?.length || draft)
    return (
      <Section
        title="Waiting for you"
        testId="assistant-opening-waiting"
        more={
          !!waiting?.length && (
            <Link href="/notifications" onClick={onOpen} className="text-xs text-brand-link hover:underline">
              All notifications
            </Link>
          )
        }
      >
        <div className="divide-y divide-border">
          {!!waiting?.length && (
            <PostRows
              posts={waiting.map(({ post, what }) => ({ ...post, did: what === "reply" ? "replied" : "commented" }))}
              onPick={onPick}
              onOpen={onOpen}
            />
          )}
          {draft && (
            <button
              type="button"
              onClick={draft.open}
              className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted"
            >
              <span
                aria-hidden
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-primary/10 text-brand-primary dark:text-brand-link"
              >
                <FilePen className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-slate-500 dark:text-slate-400">Your unfinished {draft.what}</span>
                <span className="block truncate text-sm text-slate-700 dark:text-slate-200">{draft.words}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            </button>
          )}
        </div>
      </Section>
    );
  if (!waiting || !feed)
    return (
      <div className="w-full max-w-md rounded-2xl border border-border">
        <RowsToCome testId="assistant-opening-reading" />
      </div>
    );
  if (!feed.length) return null;
  return (
    <Section title="From people you follow" testId="assistant-opening-feed">
      <PostRows posts={feed.slice(0, FEED_SHOWN)} onPick={onPick} onOpen={onOpen} />
    </Section>
  );
}
