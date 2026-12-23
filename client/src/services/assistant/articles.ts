/**
 * The articles the person is writing, for the chat (lib/assistant/articles): the drafts kept in this
 * browser. What is Markdown to the editor comes with it, only once an article is worked on.
 */
import { hasWords, newArticle, type ArticleDraft } from "@/lib/articles/article";
import { articleDraft, articleDrafts, keepArticle, newArticleId } from "@/lib/articles/drafts";
import type { ArticleBench } from "@/lib/assistant/articles/articles";
import { syncSoon } from "@/services/articleSync";

/** Kept, and on its way to the writer's other devices, whether or not the writing page is open. */
function keep(me: string, draft: ArticleDraft): boolean {
  const kept = keepArticle(me, draft);
  if (kept) syncSoon(me);
  return kept;
}

const tidy = async (markdown: string) => (await import("@/lib/articles/markdown")).tidy(markdown);

export const articlesOf = (me: string, here: string | null): ArticleBench => ({
  here,
  // One opened from what was published and not touched is no draft yet, but where it is on screen.
  begun: () => articleDrafts(me).filter((d) => !d.untouched || d.id === here),
  keep: (draft) => keep(me, { ...draft, untouched: undefined }),
  tidy,
  newId: newArticleId,
});

/** An outline's title and headings as a draft to write under, in the empty one on screen or a new one: its id. */
export async function beginArticle(
  me: string,
  here: string | null,
  { title, outline }: { title: string; outline: string[] },
): Promise<string | null> {
  const body = await tidy(outline.map((part) => `## ${part}`).join("\n\n"));
  const open = here ? articleDraft(me, here) : undefined;
  const id = here && !(open && hasWords(open)) ? here : newArticleId();
  return keep(me, { ...newArticle(id), title, body }) ? id : null;
}
