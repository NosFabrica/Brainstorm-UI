/** Posts as the chat offers them to be answered: who, what they said, and the ways to answer. */
import { useMemo, type MouseEvent } from "react";
import { Link } from "wouter";
import { MessageCircle, Quote, Reply } from "lucide-react";
import { Face } from "@/components/share/answer/Face";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { AttachedPost } from "@/hooks/useAssistant";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { answerWays, type AnswerAs } from "@/lib/answerWays";
import { screenStarts } from "@/lib/assistant/screen/screen";
import type { PostOn } from "@/lib/postTemplate";
import { relativeTime } from "@/lib/relativeTime";
import { cn } from "@/lib/utils";
import { eventPath } from "@/lib/shareId";

const WAYS = {
  reply: { label: "Reply", said: (who: string) => `Reply to ${who}`, icon: Reply },
  comment: { label: "Comment", said: (who: string) => `Comment on ${who}'s`, icon: MessageCircle },
  quote: { label: "Quote", said: (who: string) => `Quote ${who}`, icon: Quote },
} satisfies Record<AnswerAs, unknown>;

export function PostRows({
  posts,
  brief,
  onPick,
  onOpen,
}: {
  posts: (PostOn & { did?: string })[];
  /** A line of each, with its ways to answer beside it as marks: where posts are one of several things offered. */
  brief?: boolean;
  onPick: (picked: AttachedPost) => void;
  /** Its page is gone to: the chat steps aside. */
  onOpen: (e: MouseEvent) => void;
}) {
  const profiles = useLiveProfiles(useMemo(() => [...new Set(posts.map((p) => p.event.pubkey))], [posts]));
  const ways = (post: PostOn) =>
    answerWays(post.event).map((as) => {
      const { label, said, icon: Icon } = WAYS[as];
      return (
        <Button
          key={as}
          type="button"
          variant="ghost"
          size={brief ? "icon" : "sm"}
          onClick={() => onPick({ as, post })}
          aria-label={said(post.author)}
          title={brief ? label : undefined}
          className={
            brief
              ? "h-11 w-10 rounded-xl text-slate-600 dark:text-slate-300 sm:h-9 sm:w-9"
              : "h-8 gap-1 rounded-full px-2 text-xs text-brand-primary dark:text-brand-link"
          }
        >
          <Icon aria-hidden />
          {!brief && label}
        </Button>
      );
    });
  return (
    <ul className="divide-y divide-border text-left">
      {posts.map(({ did, ...post }) => (
        <li
          key={post.event.id}
          className={cn("flex gap-2.5 py-2.5 pl-3", brief ? "items-center pr-1.5" : "pr-3")}
          data-testid="assistant-post-row"
        >
          <Face picture={profiles.get(post.event.pubkey)?.picture} className={cn(!brief && "mt-0.5")} />
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{post.author}</span>
              <span className="shrink-0">
                {did && `${did} · `}
                {relativeTime(post.event.created_at)}
              </span>
            </p>
            <Link
              href={eventPath(post.event)}
              onClick={onOpen}
              className={cn(
                "text-sm text-slate-700 hover:underline dark:text-slate-200",
                brief ? "block truncate" : "line-clamp-2 break-words",
              )}
            >
              {screenStarts({ kind: "post", on: post })}
            </Link>
            {!brief && <div className="-ml-2 mt-0.5 flex gap-1">{ways(post)}</div>}
          </div>
          {brief && <div className="flex shrink-0">{ways(post)}</div>}
        </li>
      ))}
    </ul>
  );
}

/** Rows on their way, in the room they will take. */
export function RowsToCome({ testId }: { testId: string }) {
  return (
    <div className="space-y-4 px-3 py-3" aria-hidden data-testid={testId}>
      {[0, 1].map((n) => (
        <div key={n} className="flex gap-2.5">
          <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
