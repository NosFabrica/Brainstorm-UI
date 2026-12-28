/**
 * What the chat's opening screen and its post picker show without being asked: who waits for an
 * answer, and the latest of the people they follow. Read from the relays while either is on screen,
 * and by no model. Neither read is needed: one that fails is nothing to show.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { FEATURES } from "@/config/featureFlags";
import { askAnswer } from "@/lib/askOnce";
import { eventStore } from "@/lib/eventStore";
import { COMMENT_KIND, replyRefs } from "@/lib/noteRefs";
import type { PostOn } from "@/lib/postTemplate";
import { readFeed } from "@/services/assistant/feed";
import { readWaiting, type Waiting } from "@/services/assistant/waiting";

/** Shown again within this, it is what was read. */
const WINDOW = { minMs: 60_000 };
const FEED_MOST = 6;

/** Null until read. */
function useRead<T>(on: boolean, ask: () => Promise<T[] | undefined>): T[] | null {
  const [rows, setRows] = useState<T[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let gone = false;
    void ask()
      .catch(() => undefined)
      .then((got) => !gone && setRows(got ?? []));
    return () => {
      gone = true;
    };
  }, [on, ask]);
  return rows;
}

/** Less those answered since they were read, from here or from under the post. */
function stillWaiting(waiting: Waiting[], me: string): Waiting[] {
  if (!waiting.length) return waiting;
  const mine = eventStore.getByFilters({
    kinds: [1, COMMENT_KIND],
    authors: [me],
    "#e": waiting.map((w) => w.post.event.id),
  } as never);
  const answered = new Set([...mine].map((e) => replyRefs(e).parentId));
  return waiting.filter((w) => !answered.has(w.post.event.id));
}

/** `opening`: the opening screen shows; `picking`: the picker does, which has the feed either way. */
export function useOpening(me: string, { opening, picking }: { opening: boolean; picking: boolean }) {
  const read = useRead<Waiting>(
    opening || picking,
    useCallback(
      async () => (FEATURES.notices ? askAnswer(`chat-waiting:${me}`, WINDOW, () => readWaiting(me)) : []),
      [me],
    ),
  );
  // Looked at again as either comes on screen.
  const waiting = useMemo(
    () => read && (opening || picking ? stillWaiting(read, me) : read),
    [read, me, opening, picking],
  );
  const feed = useRead<PostOn>(
    picking || (opening && waiting?.length === 0),
    useCallback(
      async () => (await askAnswer(`chat-opening-feed:${me}`, WINDOW, () => readFeed(me, { limit: FEED_MOST })))?.notes,
      [me],
    ),
  );
  return { waiting, feed };
}
