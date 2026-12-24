/**
 * The person's drafts tray: everything drafted for them that isn't published yet, whichever
 * conversation it was drafted in, the answers they began where a post is read (lib/answerDrafts), and
 * the articles and posts they are writing (lib/articles/drafts, lib/postDrafts).
 * Each opens where it is read over and published, at its card in its conversation or under its
 * post: nothing is published from a list of first lines.
 */
import { ChevronRight } from "lucide-react";
import type { WaitingDraft } from "@/components/items/assistant/conversationStore";
import type { ArticleDraft } from "@/lib/articles/article";
import { firstWords, type AnswerDraft } from "@/lib/answerDrafts";
import type { PostDraft } from "@/lib/postDrafts";
import { postKindOf, textsOf } from "@/lib/postTemplate";
import { relativeTime } from "@/lib/relativeTime";

const NAMES = { post: "Post", reply: "Reply", comment: "Comment", quote: "Quote" } as const;
const MADE = { event: "Event", poll: "Poll" } as const;

function Row({
  what,
  on,
  at,
  words,
  onOpen,
}: {
  what: string;
  on?: string;
  at: number;
  words?: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-muted"
        data-testid="assistant-draft-open"
      >
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-slate-500 dark:text-slate-400">
            {what}
            {on && ` · ${on}`} · {relativeTime(Math.floor(at / 1000))}
          </span>
          <span className="line-clamp-2 break-words text-sm text-slate-800 dark:text-slate-100">{words}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
      </button>
    </li>
  );
}

export function DraftsTray({
  waiting,
  answers,
  articles,
  posts,
  listName,
  onOpen,
  onOpenAnswer,
  onOpenCreated,
}: {
  waiting: WaitingDraft[];
  answers: AnswerDraft[];
  articles: ArticleDraft[];
  /** Those begun on the Create page. */
  posts: PostDraft[];
  /** What a list calls one of its things, for a list in hand. */
  listName: (at: string) => string | undefined;
  onOpen: (chat: string, key: string) => void;
  onOpenAnswer: (draft: AnswerDraft) => void;
  /** One of the Create page's, by its id. */
  onOpenCreated: (id: string) => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2" data-testid="assistant-drafts">
      <p className="px-2 pb-2 pt-1 text-sm text-slate-600 dark:text-slate-300">
        {waiting.length + answers.length + articles.length + posts.length
          ? "Not published yet. They're kept until you publish or discard them."
          : "Nothing waiting. What you or I draft is kept here until you publish or discard it."}
      </p>
      <ul className="space-y-0.5">
        {articles.map((draft) => (
          <Row
            key={`article:${draft.id}`}
            what="Article"
            at={draft.at}
            words={draft.title.trim() || draft.body.trim()}
            onOpen={() => onOpenCreated(draft.id)}
          />
        ))}
        {posts.map((draft) => (
          <Row
            key={`post:${draft.id}`}
            what={draft.then?.length ? "Thread" : "Post"}
            at={draft.at}
            words={textsOf(draft).find((text) => text.trim())}
            onOpen={() => onOpenCreated(draft.id)}
          />
        ))}
        {answers.map((draft) => (
          <Row
            key={`${draft.on.event.id}:${draft.as}`}
            what={NAMES[draft.as]}
            on={draft.on.author}
            at={draft.at}
            words={firstWords(draft)}
            onOpen={() => onOpenAnswer(draft)}
          />
        ))}
        {waiting.map((draft) => {
          const { chat } = draft;
          const held = "post" in draft ? draft.post : draft.item;
          return (
            <Row
              key={`${chat.id}:${held.key}`}
              what={
                "post" in draft
                  ? draft.post.makes
                    ? MADE[draft.post.makes.what]
                    : draft.post.then
                      ? "Thread"
                      : NAMES[postKindOf(draft.post)]
                  : (listName(draft.item.list) ?? "List item")
              }
              on={"post" in draft ? (draft.post.answers ?? draft.post.quotes)?.author : undefined}
              at={chat.at}
              words={"post" in draft ? draft.post.text : Object.values(draft.item.values).find((v) => v?.trim())}
              onOpen={() => onOpen(chat.id, held.key)}
            />
          );
        })}
      </ul>
    </div>
  );
}
