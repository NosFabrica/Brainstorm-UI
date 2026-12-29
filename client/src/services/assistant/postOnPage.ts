/** The post on the Create page's screen, for the chat (lib/assistant/posts/onPage): the draft kept in this browser. */
import type { PostOnPage } from "@/lib/assistant/posts/onPage";
import { fixedOf, keepPostDraft, postDraft } from "@/lib/postDrafts";
import { textsOf } from "@/lib/postTemplate";

export const postOnPage = (me: string, id: string): PostOnPage => ({
  id,
  // Nothing is kept of an empty one.
  now: () => {
    const draft = postDraft(me, id);
    return {
      texts: draft ? textsOf(draft) : [""],
      people: draft?.people ?? [],
      fixed: fixedOf(draft?.sent),
      offers: draft?.offers ?? [],
      as: draft?.as,
    };
  },
  keep: ({ texts, ...change }) => {
    const draft = postDraft(me, id);
    const [text = "", ...then] = texts ?? (draft ? textsOf(draft) : []);
    return keepPostDraft(me, { people: [], ...draft, ...change, id, text, then: then.length ? then : undefined });
  },
});
