/** Whether what is being written is kept, said in the bar over it, and whether it is on its writer's other devices. */
import { SyncMark } from "@/components/write/SyncMark";
import { postsMet, type PostDraft } from "@/lib/postDrafts";
import { POST_RULES } from "@/lib/postSync";
import type { DraftSync } from "@/services/draftSync";

/** `kept` is false where the browser wouldn't keep it. */
export function SavedStatus({ kept, stored, isNew }: { kept: boolean | null; stored: boolean; isNew: string }) {
  if (kept === false)
    return <span className="text-red-600 dark:text-red-400">Not saved: this browser's storage is full</span>;
  if (!stored) return <>{isNew}</>;
  return (
    <>
      Saved<span className="hidden xl:inline"> · only you can see this</span>
    </>
  );
}

export const PostSyncMark = ({ me, draft, sync }: { me: string; draft: PostDraft; sync: DraftSync }) => (
  <SyncMark
    me={me}
    id={draft.id}
    there={postsMet(me).drafts[draft.id]?.words === POST_RULES.wordsOf(draft)}
    sync={sync}
  />
);
