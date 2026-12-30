/**
 * Drafts of one conversation that say something of each other: a feed drafted beside its outlet,
 * whichever came first. Worked out anew each time the drafts are shown or published, so a draft put
 * right, thrown away or published since is what the other one goes by.
 */
import type { NostrEvent } from "nostr-tools";
import type { HeldDraft } from "@/components/items/assistant/conversationStore";
import { readyOf, type Beside, type ReadyList } from "@/components/items/assistant/lists/readyLists";
import type { ItemValues } from "@/lib/listItem";

/** `draft` with what the conversation's drafts and what it published (`out`, by draft) say of it. */
export function besideOthers(
  draft: HeldDraft,
  held: HeldDraft[],
  out: Record<string, NostrEvent>,
  readyAt: (list: string) => ReadyList | undefined,
): HeldDraft {
  const follows = readyAt(draft.list)?.follows;
  if (!follows) return draft;
  const theirs = (list: string) => readyAt(list) === readyOf(follows.list);
  // What is out is gone by before what is a draft: it can be linked to.
  const beside: Beside[] = [
    ...Object.values(out).flatMap((event) => {
      const onto = event.tags?.find((t) => t[0] === "z")?.[1];
      const d = event.tags?.find((t) => t[0] === "d")?.[1];
      if (!onto || !d || !theirs(onto)) return [];
      const values: ItemValues = Object.fromEntries(event.tags.filter((t) => t[1]).map((t) => [t[0], t[1]]));
      return [{ values, at: `${event.kind}:${event.pubkey}:${d}` }];
    }),
    ...held.filter((h) => !out[h.key] && theirs(h.list)).map((h) => ({ values: h.values, at: null })),
  ];
  return beside.length ? { ...draft, ...follows.take(draft, beside) } : draft;
}

/** The order to publish drafts in: what another may link to goes before it. */
export function linkedFirst<T extends HeldDraft>(drafts: T[], readyAt: (list: string) => ReadyList | undefined): T[] {
  const after = (d: T) => Number(!!readyAt(d.list)?.follows);
  return [...drafts].sort((a, b) => after(a) - after(b));
}
