/** What the conversation holds of the things a turn found (lib/assistant/find), and how much of it is kept. */
import type { FindRead, FoundThing } from "@/lib/assistant/find/find";

export type FoundEntry = { kind: "found"; read: FindRead };

export const foundEntries = (found: FindRead[]): FoundEntry[] => found.map((read) => ({ kind: "found", read }));

/** Of an event, how much is kept, in characters: a long article's words are on its page. */
const EVENT_MOST = 8_000;

/** The cards stay as they were. Only the latest find keeps what its ⋯ menu answers and passes on, whole: a repost carries it. */
export function keepFound<E extends { kind: string }>(entries: E[]): E[] {
  const last = entries.findLastIndex((e) => e.kind === "found");
  return entries.map((entry, i): E => {
    if (entry.kind !== "found") return entry;
    const { read } = entry as unknown as FoundEntry;
    const bare = ({ text: _text, event, keep, ...thing }: FoundThing): FoundThing => ({
      ...thing,
      ...(event && i === last && JSON.stringify(event).length <= EVENT_MOST && { event }),
      ...(keep && i === last && { keep }),
    });
    const kept: FoundEntry = {
      kind: "found",
      read: { ...read, things: read.things.map(bare), feeds: read.feeds.map(bare) },
    };
    return kept as unknown as E;
  });
}
