/**
 * The person's own way of writing, for what the chat drafts for them: posts they published
 * (posts/around `ownPosts`), told last in the prompt. No tools. `TurnDeps.voice` reads them, and
 * reads none where the person would rather it didn't; with none, drafts are held to the
 * instructions alone.
 *
 * They are for the manner only. That nothing in them is said again as news is asked for here and
 * looked for in code (./check).
 */
import type { CapabilityModule } from "@/lib/assistant/types";

const THEIR_WAY =
  "How the person writes, from their own posts. When you draft for them to publish, write as they do: their capitals, punctuation, line breaks, hashtags, emoji and language, as warm or as dry as they are. Take their manner only: no fact, name, plan or sentence in these goes into a draft unless they say it again now. Your own replies to them stay as they are.";

/** Each as it was laid out: from JSON's escapes, a model learnt to write "\\n" for a line break. */
const shown = (posts: readonly string[]) =>
  posts.map((post) => `<post>\n${post.replace(/<\/?post>/gi, "")}\n</post>`).join("\n");

export const voice: CapabilityModule = {
  id: "voice",
  open: (deps, turn) =>
    deps.voice
      ? {
          id: "voice",
          tools: [],
          rules: [],
          get context() {
            return turn.mine.length ? [`${THEIR_WAY}\n${shown(turn.mine)}`] : [];
          },
          run: () => ({ status: "none" }),
        }
      : null,
};
