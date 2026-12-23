/**
 * Going to an event, on Nostr (Benjamin: "I don't want this to go to
 * Google — keep it Nostr"). A NIP-52 RSVP (kind 31925) under the reader's
 * own key: addressable, naming the event's coordinate and id, status
 * accepted, the host p-tagged. Other clients understand it, and reading it
 * back is how Brainstorm remembers you're going. Withdrawal is the NIP-09
 * delete the vouch uses, naming id and coordinate so relays drop every
 * version. Signed by the Active Account, sent through the normal outbox.
 */
import type { NostrEvent } from "nostr-tools";
import { activeAccount, signAs, signingFailure, type PublishOutcome } from "@/accounts/signing";
import { publishToRelays } from "@/services/nostr";
import { relayHintFor, tagWithHint } from "@/lib/relayRouting";
import { eventStore } from "@/lib/eventStore";
import { searchOnce } from "@/lib/searchOnce";
import { isNewerVersion } from "@/lib/newestPerAddress";
import { capMap } from "@/lib/boundedMap";

export const RSVP_KIND = 31925;
type CalendarLike = { id: string; kind: number; pubkey: string; tags: string[][] };

export type RsvpStatus = "accepted" | "tentative" | "declined";
export interface MyRsvp {
  id: string;
  d: string;
  status: RsvpStatus;
  /** When it was given, in seconds. */
  at: number;
}
export type RsvpOutcome = PublishOutcome & { mine?: MyRsvp };

const tagOf = (event: NostrEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1];
const statusOf = (event: NostrEvent) => (tagOf(event, "status")?.toLowerCase() || "accepted") as RsvpStatus;
const readRsvp = (event: NostrEvent): MyRsvp => ({
  id: event.id,
  d: tagOf(event, "d") ?? "",
  status: statusOf(event),
  at: event.created_at,
});

/** Two relays with it is enough to say so: waiting for every one takes up to half a minute. */
const ENOUGH = { need: 2, timeoutMs: 8000 };

/** The event's addressable coordinate, `kind:pubkey:d`. */
export function calendarAddress(event: CalendarLike): string {
  const d = event.tags.find((t) => t[0] === "d")?.[1] ?? "";
  return `${event.kind}:${event.pubkey}:${d}`;
}

function randomId(): string {
  try {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  } catch {
    return Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  }
}

/** Publish the reader's RSVP (accepted by default), in the place of `was`, the one they gave before. */
export async function publishRsvp(
  event: CalendarLike,
  status: RsvpStatus = "accepted",
  was?: MyRsvp | null,
): Promise<RsvpOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  if (account.pubkey === event.pubkey) return { success: false, error: "You can't RSVP to your own event" };
  // Where the host writes, so a reader of this RSVP can find the event it
  // answers. The publish itself also reaches the host's INBOX — see
  // `publishRelaysFor` — which is what actually delivers the RSVP to them.
  const hint = relayHintFor(event.pubkey);
  try {
    const signed = await signAs(account, {
      kind: RSVP_KIND,
      created_at: Math.max(Math.floor(Date.now() / 1000), (was?.at ?? 0) + 1),
      tags: [
        tagWithHint("a", calendarAddress(event), hint),
        tagWithHint("e", event.id, hint),
        ["d", was?.d || randomId()],
        ["status", status],
        tagWithHint("p", event.pubkey, hint),
        ["alt", `RSVP: ${status}`],
      ],
      content: "",
    });
    const res = await publishToRelays(signed, [], ENOUGH);
    return { ...res, mine: readRsvp(signed) };
  } catch (e) {
    return signingFailure(e);
  }
}

/** Withdraw an RSVP: a NIP-09 delete naming the event AND its coordinate. */
export async function withdrawRsvp(rsvp: { id: string; d: string }, hostPubkey?: string): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  try {
    const signed = await signAs(account, {
      kind: 5,
      tags: [
        // `e` and `a` name the viewer's OWN RSVP, so they hint where the viewer
        // writes. Only the `p` below names the host.
        tagWithHint("e", rsvp.id, relayHintFor(account.pubkey)),
        tagWithHint("a", `${RSVP_KIND}:${account.pubkey}:${rsvp.d}`, relayHintFor(account.pubkey)),
        ["k", String(RSVP_KIND)],
        // The host, so the withdrawal reaches the inbox the RSVP itself reached.
        // Both `e` and `a` here point at the VIEWER's own events, so nothing in
        // the tags would otherwise name the person this actually concerns.
        ...(hostPubkey ? [tagWithHint("p", hostPubkey, relayHintFor(hostPubkey))] : []),
      ],
      content: "RSVP withdrawn",
    });
    return await publishToRelays(signed, [], ENOUGH);
  } catch (e) {
    return signingFailure(e);
  }
}

const cache = new Map<string, Promise<MyRsvp | null>>();
/** Readers × events asked this session; the oldest are forgotten past this. */
const MAX_REMEMBERED = 500;

/**
 * The reader's newest RSVP to this event, from the search relay (wide corpus,
 * one REQ), memoized per event and reader for the session — but only an
 * answer the relay finished: a timeout or a refusal is asked again next time.
 * Only the reader's own RSVPs that the store kept count (lib/searchOnce).
 */
export function fetchMyRsvp(event: CalendarLike, me: string, timeoutMs = 5000): Promise<MyRsvp | null> {
  const key = `${me}|${calendarAddress(event)}`;
  const known = cache.get(key);
  if (known) return known;
  const address = calendarAddress(event);
  const p = searchOnce(
    { kinds: [RSVP_KIND], authors: [me], "#a": [address], search: "include:spam", limit: 10 },
    { timeoutMs },
  ).then(({ events, answered }) => {
    if (!answered && cache.get(key) === p) cache.delete(key);
    let newest: NostrEvent | undefined;
    for (const e of events) {
      if (e.kind !== RSVP_KIND || e.pubkey !== me) continue;
      if (!e.tags.some((t) => t[0] === "a" && t[1] === address)) continue;
      if (isNewerVersion(e, newest)) newest = e;
    }
    return newest ? readRsvp(newest) : null;
  });
  cache.set(key, p);
  capMap(cache, MAX_REMEMBERED);
  return p;
}

/** What the reader has just answered, or taken back (null): known here before the relay has it. */
export function rememberMyRsvp(event: CalendarLike, me: string, mine: MyRsvp | null): void {
  cache.set(`${me}|${calendarAddress(event)}`, Promise.resolve(mine));
}

/** As many as are read of a person's answers, the newest first. */
const ANSWERS_MOST = 200;

/** The reader's newest answer to each event they answered, by its address. Not `answered`: there may be more. */
export async function fetchMyRsvps(
  me: string,
  timeoutMs = 5000,
): Promise<{ answered: boolean; byAddress: Map<string, RsvpStatus> }> {
  const mine = { kinds: [RSVP_KIND], authors: [me] };
  const { events, answered } = await searchOnce(
    { ...mine, search: "include:spam", limit: ANSWERS_MOST },
    { timeoutMs },
  );
  const newest = new Map<string, NostrEvent>();
  // With those the store has: one given a moment ago isn't on the relay yet.
  for (const e of [...events, ...(eventStore.getByFilters(mine) as NostrEvent[])]) {
    const address = tagOf(e, "a");
    if (e.kind === RSVP_KIND && e.pubkey === me && address && isNewerVersion(e, newest.get(address)))
      newest.set(address, e);
  }
  return { answered, byAddress: new Map([...newest].map(([address, e]) => [address, statusOf(e)])) };
}

/** Test seam. */
export function __resetRsvpCache(): void {
  cache.clear();
}
