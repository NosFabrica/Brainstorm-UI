/**
 * Which of a conversation's comments were answered: how many replies each has, and who by. The same
 * ones its own page lists, so the number is what opening it shows.
 */
import type { MinimalEvent } from "@/lib/noteRefs";

export interface RepliesUnder {
  count: number;
  /** Who wrote them, each once, the first to answer first. */
  by: string[];
}

export function repliesUnder(ids: Iterable<string>, events: MinimalEvent[]): Map<string, RepliesUnder> {
  const asked = new Set(ids);
  const under = new Map<string, RepliesUnder>();
  const once = [...new Map(events.map((e) => [e.id, e])).values()].sort((a, b) => a.created_at - b.created_at);
  for (const event of once) {
    // A post named in passing isn't answered by it (NIP-10's "mention").
    const answered = event.tags.filter((t) => t[0] === "e" && t[3] !== "mention" && asked.has(t[1])).map((t) => t[1]);
    for (const id of new Set(answered)) {
      if (id === event.id) continue;
      const at = under.get(id) ?? { count: 0, by: [] };
      at.count++;
      if (!at.by.includes(event.pubkey)) at.by.push(event.pubkey);
      under.set(id, at);
    }
  }
  return under;
}
