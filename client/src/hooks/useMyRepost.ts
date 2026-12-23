/** The reader's own repost of something, where they have made one: this visit, or any day before. */
import { useMemo } from "react";
import type { NostrEvent } from "nostr-tools";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { fetchEventsByAuthors } from "@/services/nostr";

export function useMyRepost(me: string, on: string): NostrEvent | null {
  const asked = useMemo(() => ({ kinds: [6, 16], "#e": [on], limit: 5 }), [on]);
  const { events } = useStoreEvents(`my-repost:${me}:${on}`, [{ ...asked, authors: [me] }], () =>
    fetchEventsByAuthors([me], asked),
  );
  return events[0] ?? null;
}
