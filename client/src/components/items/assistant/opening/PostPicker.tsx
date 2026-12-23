/**
 * Which post to reply to or quote, picked from real ones: who answered the person, what they opened
 * lately, the latest of the people they follow; or found by a name or words. A link pasted there
 * finds its post, and nobody is asked for one.
 */
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { ArrowLeft, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { AttachedPost } from "@/hooks/useAssistant";
import { openedPosts } from "@/lib/openedPosts";
import type { PostOn } from "@/lib/postTemplate";
import { isTouchScreen } from "@/lib/touchScreen";
import { canAnswer, isPostLink, postsFor } from "@/services/assistant/pickPost";
import type { Waiting } from "@/services/assistant/waiting";
import { PostRows, RowsToCome } from "./PostRows";

/** Long enough that a word is typed and not its letters. */
const TYPED_MS = 350;

/** The posts for what was typed: null while they are looked for. */
function usePostsFor(said: string, me: string): PostOn[] | "failed" | null {
  const [got, setGot] = useState<{ said: string; posts: PostOn[] | "failed" } | null>(null);
  useEffect(() => {
    if (!said) return;
    let gone = false;
    const wait = setTimeout(
      () =>
        void postsFor(said, me)
          .catch(() => "failed" as const)
          .then((posts) => !gone && setGot({ said, posts })),
      isPostLink(said) ? 0 : TYPED_MS,
    );
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [said, me]);
  return got?.said === said ? got.posts : null;
}

type Picks = { onPick: (picked: AttachedPost) => void; onOpen: (e: MouseEvent) => void };

export function PostPicker({
  me,
  waiting,
  feed,
  onPick,
  onOpen,
  onClose,
}: Picks & { me: string; waiting: Waiting[] | null; feed: PostOn[] | null; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const said = typed.trim().length > 1 ? typed.trim() : "";
  const found = usePostsFor(said, me);
  const groups = useMemo(() => {
    const seen = new Set<string>();
    const fresh = (posts: PostOn[]) =>
      posts.filter((p) => canAnswer(p) && !seen.has(p.event.id) && !!seen.add(p.event.id));
    return [
      { title: "Answered you", posts: fresh((waiting ?? []).map((w) => w.post)) },
      { title: "You opened", posts: fresh(openedPosts()).slice(0, 5) },
      { title: "From people you follow", posts: fresh(feed ?? []) },
    ].filter((g) => g.posts.length);
  }, [waiting, feed]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="assistant-pick-post">
      <div className="space-y-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to the chat"
            className="-ml-2 flex min-h-9 min-w-9 items-center justify-center rounded-full text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </button>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Which post?</h2>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            // A phone's keyboard would come up over the posts there are to pick from.
            autoFocus={!isTouchScreen()}
            placeholder="A name, or words from the post"
            aria-label="Find a post"
            className="pl-9"
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-4" aria-live="polite">
        {said ? (
          found === null ? (
            <RowsToCome testId="assistant-pick-finding" />
          ) : found === "failed" ? (
            <p className="px-3 py-4 text-sm text-slate-600 dark:text-slate-300">
              The search couldn&apos;t be made just now. Try again in a moment.
            </p>
          ) : found.length ? (
            <PostRows posts={found} onPick={onPick} onOpen={onOpen} />
          ) : (
            <p className="px-3 py-4 text-sm text-slate-600 dark:text-slate-300">
              No post found for “{said}”. Try who wrote it, or other words from it.
            </p>
          )
        ) : (
          <>
            {groups.map(({ title, posts }) => (
              <section key={title}>
                <h3 className="px-3 pt-4 text-xs font-semibold text-slate-500 dark:text-slate-400">{title}</h3>
                <PostRows posts={posts} onPick={onPick} onOpen={onOpen} />
              </section>
            ))}
            {!waiting || !feed ? (
              <RowsToCome testId="assistant-pick-reading" />
            ) : (
              !groups.length && (
                <p className="px-3 py-4 text-sm text-slate-600 dark:text-slate-300">
                  Search for a post by who wrote it, or by words from it.
                </p>
              )
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The post a link pasted in the message box is to, to answer or quote before anything is sent. */
export function LinkedPost({ link, me, onPick, onOpen }: Picks & { link: string; me: string }) {
  const found = usePostsFor(link, me);
  if (!found || found === "failed" || !found.length) return null;
  return (
    <div className="mb-2 rounded-2xl border border-border" data-testid="assistant-linked">
      <PostRows posts={found} onPick={onPick} onOpen={onOpen} />
    </div>
  );
}
