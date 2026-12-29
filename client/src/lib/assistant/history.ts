/**
 * Room in a long conversation. All of it is sent with every call to the model, several times a turn,
 * and each time counts against the person's plan. So one that has grown long lets its oldest turns
 * go, a good part of them at once (a conversation cut a little every turn would never be the same
 * start twice, and a provider's cache of it no use), and a note at its head says what they were:
 * what the person asked, and how it was answered. Made here, with no model.
 *
 * What the person sees is kept apart (components/items/assistant/entries) and loses nothing.
 */
import type { AgentMessage } from "@/lib/assistant/types";

/** Past this many characters (some 12,000 tokens), turns are let go until it is down to `ROOM_TO`. */
export const ROOM_MOST = 48_000;
const ROOM_TO = 24_000;
/** The newest turns, never let go: what the person is in the middle of. */
const TURNS_KEPT = 2;

const HEAD = "[Earlier in this conversation, left out here to keep it short:";
const FOOT = "\n]\n\n";
/** How much of each thing said the note keeps, and how many turns. */
const SAID_AT_MOST = 200;
const TOLD_AT_MOST = 20;

const sizeOf = (messages: AgentMessage[]) => messages.reduce((n, m) => n + JSON.stringify(m).length, 0);

/**
 * The id of the post a tool's answer says was drafted; null for any other answer, and for one written
 * into the post on the Create page (posts/onPage), which the chat holds no card of.
 */
export function draftedPostId(m: Extract<AgentMessage, { role: "tool" }>): string | null {
  const { id, status } = (m.output ?? {}) as { id?: unknown; status?: unknown };
  if (!/^draft_(post|event|poll)$/.test(m.name) || status === "written") return null;
  return typeof id === "string" ? id : null;
}

/** The ids of the posts drafted in a conversation, those of turns let go among them. */
export function postsDrafted(messages: AgentMessage[]): Set<string> {
  return new Set(
    messages.flatMap((m) => {
      if (m.role === "tool") return draftedPostId(m) ?? [];
      if (m.role !== "user") return [];
      return apart(m.text).told.flatMap((l) => l.match(/ \/ Posts drafted: (.+)$/)?.[1].split(", ") ?? []);
    }),
  );
}

const inShort = (text: string) => {
  // On one line, so nothing said can read as the note's end.
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > SAID_AT_MOST ? `${line.slice(0, SAID_AT_MOST).trimEnd()}…` : line;
};

/** What was said, apart from a note put before it by an earlier cut, and that note's lines. */
function apart(text: string): { told: string[]; said: string } {
  const end = text.startsWith(HEAD) ? text.indexOf(FOOT) : -1;
  return end < 0
    ? { told: [], said: text }
    : { told: text.slice(HEAD.length, end).split("\n").filter(Boolean), said: text.slice(end + FOOT.length) };
}

export function withRoom(messages: AgentMessage[], most = ROOM_MOST, to = ROOM_TO): AgentMessage[] {
  if (sizeOf(messages) <= most) return messages;
  // A turn starts at what the person said.
  const starts = messages.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const last = starts.length - TURNS_KEPT;
  let turn = 0;
  while (turn < last && sizeOf(messages.slice(starts[turn])) > to) turn++;
  if (!turn) return messages;

  const told: string[] = [];
  for (let i = 0; i < turn; i++) {
    const gone = messages.slice(starts[i], starts[i + 1]);
    const first = gone[0] as Extract<AgentMessage, { role: "user" }>;
    const { told: before, said } = apart(first.text);
    const reply = gone.findLast((m) => m.role === "assistant" && !!m.text);
    // A post still on its card can be put right by its id: the note is all that names it now.
    const posts = gone.flatMap((m) => (m.role === "tool" ? (draftedPostId(m) ?? []) : []));
    told.push(
      ...before,
      `- They said: ${inShort(said)}${reply?.role === "assistant" ? ` / You answered: ${inShort(reply.text ?? "")}` : ""}${posts.length ? ` / Posts drafted: ${posts.join(", ")}` : ""}`,
    );
  }
  // Before what the person said next, not a message of its own: some models take only turn about.
  const [next, ...rest] = messages.slice(starts[turn]);
  const note = `${HEAD}\n${told.slice(-TOLD_AT_MOST).join("\n")}${FOOT}`;
  return [{ role: "user", text: note + (next as Extract<AgentMessage, { role: "user" }>).text }, ...rest];
}
