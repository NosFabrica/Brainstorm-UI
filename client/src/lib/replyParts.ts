/**
 * A reply as words and code: a fenced block (three backticks, a language, the code, three
 * backticks) is code, the rest is words. An unclosed fence is code to the end, as a cut-off answer has it.
 */
export function replyParts(text: string): { code: boolean; text: string }[] {
  const parts: { code: boolean; text: string }[] = [];
  const fence = /```[^\n`]*\n?([\s\S]*?)(?:```|$)/g;
  let at = 0;
  for (const m of text.matchAll(fence)) {
    const words = text.slice(at, m.index).trim();
    if (words) parts.push({ code: false, text: words });
    if (m[1].trim()) parts.push({ code: true, text: m[1].replace(/\n$/, "") });
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) parts.push({ code: false, text: rest });
  return parts;
}
