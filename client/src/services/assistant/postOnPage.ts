/**
 * What is on the Create page's screen, for the chat (lib/assistant/posts/onPage, lib/assistant/making):
 * the draft kept in this browser.
 */
import type { MadeOnPage } from "@/lib/assistant/making/making";
import type { PostOnPage } from "@/lib/assistant/posts/onPage";
import { isMade, myZone, newMaking, type Making } from "@/lib/making";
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

export function madeOnPage(
  me: string,
  { id, what, begun }: { id: string; what: Making["what"]; begun: boolean },
): MadeOnPage {
  // One with nothing said in it isn't kept, so it is there though no draft is; one that was kept and isn't is gone.
  let was = begun;
  const now: MadeOnPage["now"] = () => {
    const draft = postDraft(me, id);
    if (!draft || !isMade(draft)) return was ? null : { text: "", makes: newMaking(what, myZone()) };
    was = true;
    return { text: draft.text, makes: draft.makes };
  };
  return {
    id,
    now,
    write: (words) => keepPostDraft(me, { id, people: [], ...words }),
    suggest: (suggested) => {
      const stands = now();
      return !!stands && keepPostDraft(me, { id, people: [], ...stands, suggested });
    },
  };
}
