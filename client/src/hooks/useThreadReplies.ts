import { useEffect, useMemo, useState } from "react";
import type { Filter } from "applesauce-core/helpers/filter";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { replyRefs, type MinimalEvent } from "@/lib/noteRefs";
import {
  askBelow,
  askReplies,
  askThread,
  NIP22_KINDS,
  repliesKey,
  replyFilters,
  REPLIES_WINDOW,
  underFilters,
} from "@/services/threadReplies";

const NONE: string[] = [];

/** Every comment of a page's conversation, however deep, oldest first. */
export function useThreadReplies(
  eventId: string,
  addressCoord: string | undefined,
  /** More coordinates whose comments belong here, one to a line: a book's chapters. */
  scopeKey: string,
  relays: string[],
): {
  replies: MinimalEvent[];
  loading: boolean;
  /** The whole of it was looked for: a comment missing now wasn't found. */
  settled: boolean;
} {
  const filters = useMemo(() => replyFilters(eventId, addressCoord), [eventId, addressCoord]);
  const pageQuery = useStoreEvents(
    eventId ? repliesKey(eventId, addressCoord) : null,
    eventId ? filters : null,
    () => askReplies(eventId, addressCoord, relays),
    REPLIES_WINDOW,
  );
  // A book's chapters' comments, asked on their own once the book knows its
  // chapters: joining the thread's own ask would send it again, and bring its
  // spinner back, when the scope arrives. The search relay holds most of them.
  const scopeFilters = useMemo((): Filter[] => {
    if (!scopeKey) return [];
    const coords = scopeKey.split("\n");
    return [
      { "#A": coords, kinds: NIP22_KINDS, limit: 150 },
      { "#a": coords, kinds: NIP22_KINDS, limit: 150 },
    ];
  }, [scopeKey]);
  const scopeQuery = useStoreEvents(
    eventId && scopeKey ? `thread-scope:${eventId}:${scopeKey}` : null,
    scopeFilters.length ? scopeFilters : null,
    () => askThread(scopeFilters, relays),
    REPLIES_WINDOW,
  );
  const onPage = useMemo(
    () => merged(eventId, pageQuery.events, scopeQuery.events),
    [eventId, pageQuery.events, scopeQuery.events],
  );

  // What is under those, once they are all in: asked about as they arrive, it would be an ask each.
  // Kept as they were then: one published since has nothing under it yet, and isn't worth asking it all again.
  const ready = pageQuery.settled && (!scopeKey || scopeQuery.settled);
  const asked = useMemo(
    () => (ready ? onPage : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, eventId, addressCoord, scopeKey, pageQuery.answer, scopeQuery.answer],
  );
  const belowKey = useMemo(() => idsKey(asked), [asked]);
  const belowQuery = useStoreEvents(
    belowKey ? `thread-under:${eventId}:${belowKey}` : null,
    null,
    () => askBelow(eventId, asked, relays),
    REPLIES_WINDOW,
  );

  // The same, live from the store: a level shows as it lands, and so does a reply published meanwhile.
  // Each one found is looked under in turn. Reads only, so it costs the relays nothing.
  const [seen, setSeen] = useState({ on: eventId, ids: NONE });
  const ids = seen.on === eventId ? seen.ids : NONE;
  const heldFilters = useMemo(() => underFilters(ids), [ids]);
  const held = useStoreEvents(null, heldFilters.length ? heldFilters : null, async () => []).events as MinimalEvent[];
  const replies = useMemo(() => {
    const known = new Set(ids);
    return merged(
      eventId,
      onPage,
      belowQuery.events,
      held.filter((e) => known.has(replyRefs(e).parentId ?? "")),
    );
  }, [eventId, onPage, belowQuery.events, held, ids]);
  const key = useMemo(() => idsKey(replies), [replies]);
  useEffect(() => setSeen({ on: eventId, ids: key ? key.split(",") : NONE }), [eventId, key]);

  return { replies, loading: pageQuery.loading, settled: ready && (!belowKey || belowQuery.settled) };
}

const idsKey = (events: MinimalEvent[]) =>
  events
    .map((e) => e.id)
    .sort()
    .join(",");

/** All of them once each, less the page itself, oldest first. */
function merged(pageId: string, ...lists: MinimalEvent[][]): MinimalEvent[] {
  const byId = new Map(lists.flat().map((e) => [e.id, e]));
  byId.delete(pageId);
  return [...byId.values()].sort((a, b) => a.created_at - b.created_at);
}
