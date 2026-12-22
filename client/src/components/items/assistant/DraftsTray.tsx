/**
 * The person's drafts tray: everything drafted for them that isn't published yet, whichever
 * conversation it was drafted in. Each opens at its card in its conversation, which is where it is
 * read over and published: nothing is published from a list of first lines.
 */
import { ChevronRight } from "lucide-react";
import type { WaitingDraft } from "@/components/items/assistant/conversationStore";
import { postKindOf } from "@/lib/postTemplate";
import { relativeTime } from "@/lib/relativeTime";

const NAMES = { post: "Post", reply: "Reply", comment: "Comment", quote: "Quote" } as const;

export function DraftsTray({
  waiting,
  listName,
  onOpen,
}: {
  waiting: WaitingDraft[];
  /** What a list calls one of its things, for a list in hand. */
  listName: (at: string) => string | undefined;
  onOpen: (chat: string, key: string) => void;
}) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-2" data-testid="assistant-drafts">
      <p className="px-2 pb-2 pt-1 text-sm text-slate-600 dark:text-slate-300">
        {waiting.length
          ? "Not published yet. They're kept in this browser until you publish or discard them."
          : "Nothing waiting. What I draft for you is kept here until you publish or discard it."}
      </p>
      <ul className="space-y-0.5">
        {waiting.map((draft) => {
          const { chat } = draft;
          const held = "post" in draft ? draft.post : draft.item;
          const what = "post" in draft ? NAMES[postKindOf(draft.post)] : (listName(draft.item.list) ?? "List item");
          const on = "post" in draft ? (draft.post.answers ?? draft.post.quotes)?.author : undefined;
          const words = "post" in draft ? draft.post.text : Object.values(draft.item.values).find((v) => v?.trim());
          return (
            <li key={`${chat.id}:${held.key}`}>
              <button
                type="button"
                onClick={() => onOpen(chat.id, held.key)}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-muted"
                data-testid="assistant-draft-open"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {what}
                    {on && ` · ${on}`} · {relativeTime(Math.floor(chat.at / 1000))}
                  </span>
                  <span className="line-clamp-2 break-words text-sm text-slate-800 dark:text-slate-100">{words}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
