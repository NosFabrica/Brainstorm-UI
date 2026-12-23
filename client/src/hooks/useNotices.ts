/** The reader's notifications, live from the EventStore: whose count, and what waits with the others. */
import { useMemo } from "react";
import type { NostrEvent } from "nostr-tools";
import { useAuthorScores } from "@/hooks/useAuthorScores";
import { useMutedPeople } from "@/hooks/useDirectMessages";
import { useMyFollows } from "@/hooks/useMyFollows";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { addrCoord, type AddressRef } from "@/lib/noteRefs";
import {
  addressesOf,
  grouped,
  NOTICE_KINDS,
  noticeOf,
  reaches,
  referredTo,
  type Held,
  type Notice,
  type NoticeRow,
} from "@/lib/notices";
import { fetchEventsByAuthors } from "@/services/nostr";
import { fetchNotices } from "@/services/notices";

/** The most posts of theirs asked for at once, to say which was answered. */
const MAX_REFERRED = 200;
/** A clock ahead of ours by more than this would keep a post at the top, and new, for good. */
const AHEAD_S = 10 * 60;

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
  const people = useMemo(() => [...new Set(events.map((e) => e.pubkey))].filter((pk) => pk !== me), [events, me]);
  const scoreOf = useAuthorScores(people);

  const placed = settled && (!ids.length || posts.settled) && (!addresses.length || things.settled);

  return useMemo(() => {
    const idMap = new Map(posts.events.map((e) => [e.id, e]));
    const addressMap = new Map(
      things.events.map((e) => [
        addrCoord({ kind: e.kind, pubkey: e.pubkey, identifier: e.tags.find((t) => t[0] === "d")?.[1] ?? "" }),
        e,
      ]),
    );
    const held: Held = {
      event: (id) => idMap.get(id),
      address: (ref: AddressRef) => addressMap.get(addrCoord(ref)),
    };
    const latest = Date.now() / 1000 + AHEAD_S;
    const you: Notice[] = [];
    const others: Notice[] = [];
    let deciding = !ready;
    for (const event of events) {
      if (event.created_at > latest) continue;
      const where = reaches(event.pubkey, { follows, scoreOf, mutedOf });
      if (where === "never") continue;
      const notice = noticeOf(event, me, held);
      if (!notice) continue;
      if (where === "waiting") deciding = true;
      else (where === "you" ? you : others).push(notice);
    }
    return {
      you: grouped(you),
      others: grouped(others),
      deciding,
      loading,
      placed,
      aboutOf: ({ about }) => (!about ? undefined : "id" in about ? held.event(about.id) : held.address(about.address)),
      oldest: events.at(-1)?.created_at,
    };
  }, [events, posts.events, things.events, follows, ready, scoreOf, mutedOf, me, loading, placed]);
}
