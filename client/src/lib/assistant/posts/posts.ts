/**
 * The posts capability: drafting a post (a public note) for the person to read over and publish
 * under their own name (`draft_post`). Nothing here publishes: a draft is handed back in the turn's
 * `posts`, and the person publishes it from its card (components/items/assistant/posts).
 */
import { DRAFTED } from "@/lib/assistant/claims";
import { postsDrafted } from "@/lib/assistant/history";
import type { CapabilityModule, PostDraft, ToolSpec } from "@/lib/assistant/types";

export const DRAFT_POST = "draft_post";

function draftPostTool(): ToolSpec {
  return {
    name: DRAFT_POST,
    description:
      "Draft a post (a public note) for the person to publish under their own name, from the whole text it should say. To change a post drafted earlier, give its id as replaces. Reports drafted, with the draft's id. Drafting publishes nothing: the person reads it over, can change it, and publishes it.",
    inputSchema: {
      type: "object",
      properties: {
        text: { type: "string", description: "The post's whole text, as it would be published." },
        replaces: { type: "string", description: "The id of a post drafted earlier that this one takes the place of." },
      },
      required: ["text"],
      additionalProperties: false,
    },
  };
}

export const posts: CapabilityModule = {
  id: "posts",
  open: (deps, turn) => {
    if (!deps.posting) return null;
    // The posts drafted this turn, by key; a draft put right takes the place of the one it replaces.
    const drafted: PostDraft[] = [];
    const draftedBefore = postsDrafted(turn.history);
    return {
      id: "posts",
      claims: [DRAFTED],
      tools: [draftPostTool()],
      rules: [],
      run: (call) => {
        const input = call.input as { text?: unknown; replaces?: unknown } | null;
        const text = typeof input?.text === "string" ? input.text.trim() : "";
        const replaces = typeof input?.replaces === "string" ? input.replaces.trim() : "";
        if (!text) return { status: "problems", message: "Nothing was drafted: give the post's whole text as text." };
        // One put right keeps its key, so its card is the one that changes; any other is a new draft.
        const known = replaces && (draftedBefore.has(replaces) || drafted.some((p) => p.key === replaces));
        const key = known ? replaces : `post-${turn.tail()}`;
        const at = drafted.findIndex((p) => p.key === key);
        if (at >= 0) drafted.splice(at, 1);
        drafted.push({ key, text });
        return { status: "drafted", id: key, published: false };
      },
      ending: () =>
        !drafted.length
          ? null
          : drafted.length > 1
            ? `I've drafted ${drafted.length} posts. They're yours to read over and publish.`
            : "I've drafted a post. It's yours to read over and publish.",
      parts: () => ({ posts: drafted }),
    };
  },
};
