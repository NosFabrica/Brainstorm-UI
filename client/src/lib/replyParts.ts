/** Words are shown plain, whatever model wrote them: its marks for bold are dropped. */
const plain = (words: string) => words.replace(/\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/g, "$1");

/**
 * A reply as words and code: a fenced block (three backticks, a language, the code, three
 * backticks, or all of it on one line with no language) is code, the rest is words. An unclosed fence is code to the end, as a cut-off answer has it.
 */
export function replyParts(text: string): { code: boolean; text: string }[] {
  const parts: { code: boolean; text: string }[] = [];
  // A language is what follows the fence on its own line; on one line (```npm i x```) what follows is the code.
  const fence = /```(?:[^\n`]*\n)?([\s\S]*?)(?:```|$)/g;
  let at = 0;
  for (const m of text.matchAll(fence)) {
    const words = text.slice(at, m.index).trim();
    if (words) parts.push({ code: false, text: plain(words) });
    if (m[1].trim()) parts.push({ code: true, text: m[1].replace(/\n$/, "") });
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) parts.push({ code: false, text: plain(rest) });
  return parts;
}
