/** What a conversation holds, for a draft to be held to it (./check, ./ask). */
import { THEIR_WAY } from "@/lib/assistant/posts/around";
import type { AgentMessage } from "@/lib/assistant/types";

/** A drafting tool's own answers say nothing the person or the web said. */
const DRAFTING = /^(?:draft_|change_|mend_|plan_)/;

/** What an answer says, without how it was sent: its texts and its numbers. */
const wordsOf = (output: unknown): string[] =>
  typeof output === "string" || typeof output === "number"
    ? [String(output)]
    : output && typeof output === "object"
      ? Object.values(output).flatMap(wordsOf)
      : [];

/** What a conversation holds, as a draft is held to it. */
export function heardIn(messages: AgentMessage[]): { said: string; read: string; mine: string[] } {
  const [said, read, mine]: string[][] = [[], [], []];
  for (const m of messages) {
    if (m.role === "user") said.push(m.text);
    if (m.role !== "tool" || DRAFTING.test(m.name)) continue;
    const { [THEIR_WAY]: theirs, ...rest } = (
      m.output && typeof m.output === "object" ? m.output : { is: m.output }
    ) as Record<string, unknown>;
    if (Array.isArray(theirs)) mine.push(...theirs.filter((one) => typeof one === "string"));
    read.push(...wordsOf(rest));
  }
  return { said: said.join("\n"), read: read.join("\n"), mine: [...new Set(mine)] };
}
