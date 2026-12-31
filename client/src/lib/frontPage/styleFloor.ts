/**
 * How the writer words its own sentences, whatever the paper's look: a few rules that take out
 * the commonest marks of machine prose. Ours, so it is sent beside the edition's header, above
 * the posts, and not in the brief, which began as Amethyst's text too.
 *
 * Kept short on purpose: longer wordings that asked the writer to check its work cost it room.
 * To take it out, delete this file and its one use in services/frontPage.ts.
 */
export const STYLE_FLOOR = [
  "Style for your own words, headlines included. Write this way as you go; there is no need to check it afterwards.",
  "- No em-dashes.",
  "- Plain nouns, not figures of speech.",
  "- One fact to a headline.",
  "- End a paragraph on a fact or what happens next.",
  "- Keep stories set side by side about the same length.",
  "- Link two posts only when one answers the other.",
  "- Report what people say in your own words. Quote only a sentence that is perfect and has impact.",
  "- Tell a death, an illness, a crime or a loss plainly.",
].join("\n");
