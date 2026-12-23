/**
 * The person's notifications, as the chat reads them (lib/assistant/notices `read_notifications`):
 * the Notifications page's list (hooks/useNotices), read once for a turn. Whose count is the page's
 * rule, from the same sorting (lib/notices `sorted`). Reading here doesn't clear the bell: opening
 * the page does.
 */
import type { NostrEvent } from "nostr-tools";
import { ANSWERS, type NoticesRead } from "@/lib/assistant/notices/notices";
import { nameOf } from "@/lib/displayName";
import { readNoticePrefs } from "@/lib/noticePrefs";
import { aboutIn, addressesOf, heldOf, isNew, referredTo, sorted } from "@/lib/notices";
import { fetchEventsByAuthors, fetchProfileMap } from "@/services/nostr";
import { fetchNotices } from "@/services/notices";
import { readerTrustNow, verifiedScore } from "@/services/readerScores";
import { fetchContactList, fetchMuteList, getFollowedPubkeys, getMutedPubkeys } from "@/services/socialActions";

/** The most posts of theirs asked for at once, to say which was answered. */
const MAX_REFERRED = 200;

/** The posts of theirs that what reached them names. */
async function theirsIn(events: NostrEvent[], me: string): Promise<NostrEvent[]> {
  const ids = referredTo(events).slice(0, MAX_REFERRED);
  const addresses = addressesOf(events, me).slice(0, MAX_REFERRED);
  const [posts, things] = await Promise.all([
    ids.length ? fetchEventsByAuthors([me], { ids, limit: ids.length }) : [],
    addresses.length
      ? fetchEventsByAuthors([me], {
          kinds: [...new Set(addresses.map((a) => a.kind))],
          "#d": addresses.map((a) => a.identifier),
        })
      : [],
  ]);
  return [...posts, ...things] as NostrEvent[];
}

export async function readNotices(
  me: string,
  { limit, answersOnly }: { limit: number; answersOnly: boolean },
): Promise<NoticesRead> {
  const [events, contacts, mutes] = await Promise.all([
    fetchNotices(me) as Promise<NostrEvent[]>,
    fetchContactList(me),
    fetchMuteList(me),
  ]);
  const follows = getFollowedPubkeys(contacts as never);
  const muted = getMutedPubkeys(mutes as never);
  const strangers = [...new Set(events.map((e) => e.pubkey))].filter((pk) => pk !== me && !follows.has(pk));
  const trust = readerTrustNow(me);
  const [held, scores] = await Promise.all([
    theirsIn(events, me).then(heldOf),
    // One ask for them all. Not reached: they are counted with the others, as on the page.
    Promise.all(strangers.map(async (pk) => [pk, verifiedScore(await trust.lookup(pk))] as const)),
  ]);
  const scoreOf = new Map(scores);
  const { you, others } = sorted(events, me, held, {
    follows,
    scoreOf: (pk) => scoreOf.get(pk) ?? null,
    mutedOf: (pk) => muted.has(pk),
  });
  const wanted = <R extends { what: NoticesRead["shown"][number]["row"]["what"] }>(rows: R[]) =>
    answersOnly ? rows.filter((r) => ANSWERS.has(r.what)) : rows;
  const rows = wanted(you);
  const shown = rows.slice(0, limit);
  const profiles = await fetchProfileMap([...new Set(shown.flatMap((r) => r.people))], 4000, { warm: false }).catch(
    () => new Map(),
  );
  const seenAt = readNoticePrefs(me).seenAt ?? Infinity;
  return {
    shown: shown.map((row) => ({
      row,
      about: aboutIn(held, row),
      who: row.people.map((pk) => nameOf(pk, profiles)),
      fresh: isNew(row, seenAt),
    })),
    more: rows.length - shown.length,
    others: wanted(others).length,
  };
}
