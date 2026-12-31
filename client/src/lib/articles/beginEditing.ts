import type { NostrEvent } from "nostr-tools";
import { articleDrafts, dropArticle, keepArticle, newArticleId } from "@/lib/articles/drafts";
import { draftOf } from "@/lib/articles/template";

/**
 * A published article put among its writer's drafts to be changed, or the changes already begun to it:
 * its draft's id. Null where the browser has no room for it. `plain`: it was written as plain text,
 * not Markdown.
 */
export function beginEditing(
  me: string,
  event: Pick<NostrEvent, "kind" | "tags" | "content" | "created_at">,
  plain: boolean,
): string | null {
  const fresh = draftOf(event, newArticleId(), { plain });
  // Opened before and left as it was is not begun: the article may have changed since.
  articleDrafts(me)
    .filter((d) => d.untouched)
    .forEach((d) => dropArticle(me, d.id));
  const begun = articleDrafts(me).find((d) => d.published?.d === fresh.published?.d);
  if (!begun && !keepArticle(me, { ...fresh, untouched: true })) return null;
  return (begun ?? fresh).id;
}
