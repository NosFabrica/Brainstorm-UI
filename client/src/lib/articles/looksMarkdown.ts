/** Written in markdown, not plain text: enough of its syntax to count. */
export function isMarkdown(text: string): boolean {
  const lines = text.split("\n");
  let n = lines.filter(
    (l) => /^\s{0,3}(?:#{1,6} |[-*+] |\d+\. |> |```|\|.*\|)/.test(l) || /^\s*(?:={3,}|-{3,})\s*$/.test(l),
  ).length;
  n += (text.match(/\[[^\]\n]+\]\([^)\s]+\)|\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`/g) ?? []).length;
  // Markdown's quieter marks: "\" line breaks, \_ escapes, <https://…> links.
  n += (text.match(/\\\n|\\[_*`#[\]()!]|<https?:\/\/[^>\s]+>/g) ?? []).length;
  return n >= 2;
}
