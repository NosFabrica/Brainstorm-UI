/** The reader's notifications, live from the EventStore: whose count, and what waits with the others. */
import { useMemo } from "react";
import type { NostrEvent } from "nostr-tools";
import { useMutedPeople } from "@/hooks/useDirectMessages";
import { useMyFollows } from "@/hooks/useMyFollows";
import { useReaderScores } from "@/hooks/useReaderScores";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { addrCoord } from "@/lib/noteRefs";
import {
  aboutIn,
  addressesOf,
  heldOf,
  NOTICE_KINDS,
  referredTo,
  sorted,
  type Notice,
  type NoticeRow,
} from "@/lib/notices";
import { fetchEventsByAuthors } from "@/services/nostr";
import { fetchNotices } from "@/services/notices";

/** The most posts of theirs asked for at once, to say which was answered. */
const MAX_REFERRED = 200;

export interface Notices {
  you: NoticeRow[];
  others: NoticeRow[];
  /** Some wait for a score, which says where they go. */
  deciding: boolean;
  loading: boolean;
  /** The reader's posts they name have been asked for, which says what each is. */
  placed: boolean;
  /** The post of theirs one is about. */
  aboutOf(notice: Notice): NostrEvent | undefined;
  /** When the earliest of them was said: what "Show older" goes back from. */
  oldest?: number;
}

export function useNotices(me: string): Notices {
  const toMe = useMemo(() => (me ? [{ kinds: NOTICE_KINDS, "#p": [me] }] : null), [me]);
  const { events, loading, settled } = useStoreEvents(me ? `notices:${me}` : null, toMe, () => fetchNotices(me));

  // The posts they name, asked for among the reader's own: one that isn't there is somebody else's.
  const ids = useMemo(() => referredTo(events).slice(0, MAX_REFERRED), [events]);
  const byId = useMemo(() => (ids.length ? [{ ids }] : null), [ids]);
  const posts = useStoreEvents(settled && ids.length ? `notices-on:${me}:${ids.join(",")}` : null, byId, () =>
    fetchEventsByAuthors([me], { ids, limit: ids.length }),
  );
  const addresses = useMemo(() => addressesOf(events, me).slice(0, MAX_REFERRED), [events, me]);
  const byAddress = useMemo(
    () =>
      addresses.length
        ? [
            {
              kinds: [...new Set(addresses.map((a) => a.kind))],
              authors: [me],
              "#d": addresses.map((a) => a.identifier),
            },
          ]
        : null,
    [addresses, me],
  );
  const things = useStoreEvents(
    settled && byAddress ? `notices-on:${me}:${addresses.map(addrCoord).join(",")}` : null,
    byAddress,
    () => fetchEventsByAuthors([me], { kinds: byAddress![0].kinds, "#d": byAddress![0]["#d"] }),
  );

  const { follows, ready } = useMyFollows();
  const mutedOf = useMutedPeople(me);
  // Asked as they arrive, each once (services/trustSignals gathers them), and only of people their follows and mutes don't already place.
  const people = useMemo(
    () =>
      ready
        ? [...new Set(events.map((e) => e.pubkey))].filter((pk) => pk !== me && !follows.has(pk) && !mutedOf(pk))
        : [],
    [ready, events, me, follows, mutedOf],
  );
  const scoreOf = useReaderScores(me, people);

  const placed = settled && (!ids.length || posts.settled) && (!addresses.length || things.settled);

  return useMemo(() => {
    const held = heldOf([...posts.events, ...things.events]);
    const { you, others, waiting } = sorted(events, me, held, { follows, scoreOf, mutedOf });
    return {
      you,
      others,
      deciding: !ready || waiting,
      loading,
      placed,
      aboutOf: (notice) => aboutIn(held, notice),
      oldest: events.at(-1)?.created_at,
    };
  }, [events, posts.events, things.events, follows, ready, scoreOf, mutedOf, me, loading, placed]);
}
