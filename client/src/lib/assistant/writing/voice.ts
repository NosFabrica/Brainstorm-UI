/**
 * The person's own way of writing, for what the chat drafts for them, told last in the prompt: posts
 * they published (posts/around `ownPosts`), and for an article, articles they did (./ownArticles).
 * Both are shown wherever there are both, each with what it is for: what is to be drafted is the
 * model's to tell from what they said, and no code here guesses at it. No tools. `TurnDeps.voice`
 * reads them, and reads none where the person would rather it didn't; with none, drafts are held to
 * the instructions alone.
 *
 * They are for the manner only. That nothing in them is said again as news is asked for here and
 * looked for in code (./check).
 */
import type { CapabilityModule, OwnWords } from "@/lib/assistant/types";

const THEIR_WAY =
  "How the person writes, from their own posts. When you draft for them to publish, write as they do: their capitals, punctuation, line breaks, hashtags, emoji and language, as warm or as dry as they are. Take their manner only: no fact, name, plan or sentence in these goes into a draft unless they say it again now. Your own replies to them stay as they are.";

const IN_AN_ARTICLE =
  "How the person writes an article, from the start and end of ones they published. An article you draft should pass for the next of these: open as they open, close as they close, with sentences and paragraphs as long or as short as theirs, headings and lists only as they use them, and the reader spoken to as they do. Where they are plain or clumsy, be plain; end no paragraph on a neat line unless they do. Their manner only: how long it is comes from what they told you now, not from these, it is in the language they ask in, and no fact, name, plan or sentence in these goes into it unless they say it again now.";
/** Where there are posts too, which are for the rest. */
const NOT_THE_POSTS = " Their posts are for everything else.";

/** Each as it was laid out: from JSON's escapes, a model learnt to write "\\n" for a line break. A tag of ours in one opens and closes nothing. */
const shown = (as: "post" | "article", texts: readonly string[]) =>
  texts.map((text) => `<${as}>\n${text.replace(/<(?=\/?(?:post|article)>)/gi, "‹")}\n</${as}>`).join("\n");

const told = ({ posts, articles }: OwnWords): string[] => [
  ...(posts.length ? [`${THEIR_WAY}\n${shown("post", posts)}`] : []),
  ...(articles.length ? [`${IN_AN_ARTICLE}${posts.length ? NOT_THE_POSTS : ""}\n${shown("article", articles)}`] : []),
];

export const voice: CapabilityModule = {
  id: "voice",
  open: (deps, turn) =>
    deps.voice
      ? {
          id: "voice",
          tools: [],
          rules: [],
          get context() {
            return told(turn.mine);
          },
          run: () => ({ status: "none" }),
        }
      : null,
};
