/** Publishing taggings to the hub and the author's outbox, and reading the tagging back to confirm it. */
import { pool, fetchEventsByFilter } from "@/services/nostr";
import { dedupeRelays, outboxRelays } from "@/lib/relayRouting";
import { eventStore } from "@/lib/eventStore";
import { LAST_WAIT_MS, publishUntilEnough, saidNothing } from "@/lib/publishQuorum";
import { tagRelays } from "@/config/tagging";
import type { NostrEvent } from "./shared";

/**
 * Publish to (tag hub ∪ the author's own write relays), per the kit's routing
 * rule — and to NOTHING else.
 *
 * Deliberately not `publishRelaysFor`, which floors every publish with
 * `PROFILE_RELAYS`. That floor is right for an ordinary note and wrong here: it
 * would scatter tag assertions across five general relays that no tag reader
 * queries, and it would override a user who narrowed their set through
 * `setTagRelays`. The hub is the fallback this surface has; it needs no other.
 *
 * (The subject's inbox is not in the union either, and that is also on purpose:
 * a tag assertion is a claim ABOUT someone — see `NOT_ADDRESSED_TO_P_TAGS`.)
 *
 * `also` names relays a record's own contract adds — a place review goes to
 * the index too, where the other app that reads it looks.
 */
export async function publishTagEvent(
  signed: Record<string, unknown>,
  also: string[] = [],
): Promise<{ accepted: number; total: number }> {
  return publishTo(signed, [...tagRelays(), ...also]);
}

/**
 * A record that is no list event — a review (kind 34259), its removal — to the
 * author's own write relays and `also` (the index, where the other apps read
 * reviews), never the hub: it keeps list kinds and reactions only, and refuses
 * the rest (the places and books contracts). An author with no relay list
 * reaches `also` alone.
 */
export async function publishToOutbox(
  signed: Record<string, unknown>,
  also: string[],
): Promise<{ accepted: number; total: number }> {
  return publishTo(signed, also);
}

/** How long a relay that says nothing is waited for, once another has taken the event. It is still sent the event; it just holds nobody up. */
const PUBLISH_TIMEOUT_MS = 8000;

/**
 * Send to `readers` (where this kind of record is looked for: the hub, or the
 * index) and to the author's own write relays, and answer once one of each has
 * taken it, or none of a side will. While nobody has, it waits on, up to 30 s
 * (lib/publishQuorum `giveUpMs`). The rest are still being sent it: waiting
 * for them held the button for as long as the slowest relay on the list.
 */
async function publishTo(
  signed: Record<string, unknown>,
  readers: string[],
): Promise<{ accepted: number; total: number }> {
  const first = dedupeRelays(readers);
  const own = (await outboxRelays(signed.pubkey as string, [])).filter((url) => !first.includes(url));
  const send = async (relay: string) => {
    const [answer] = await pool.publish([relay], signed as never, { timeout: LAST_WAIT_MS });
    return answer ?? { ok: false, from: relay };
  };
  const {
    accepted: { length: accepted },
    failed,
    total,
  } = await publishUntilEnough([...first, ...own], send, {
    need: (_, { accepted, failed }) => {
      const settled = (side: string[]) =>
        side.some((url) => accepted.includes(url)) || side.every((url) => failed.some((f) => f.from === url));
      return settled(first) && settled(own) ? 0 : Infinity;
    },
    timeoutMs: PUBLISH_TIMEOUT_MS,
    giveUpMs: LAST_WAIT_MS,
  });
  if (!accepted) {
    throw new Error(
      failed.find((f) => f.message && !saidNothing(f))?.message ||
        (failed.some(saidNothing)
          ? "The relays haven't answered yet. It may still go through, so check before you try again."
          : "No relay accepted the event"),
    );
  }
  eventStore.add(signed as never);
  return { accepted, total };
}

/** How often a tagging is asked for before it is called unconfirmed, how long between, and how long each ask may take. */
const CONFIRM_TRIES = 3;
const CONFIRM_TIMEOUT_MS = 2500;
/** Test seam: the wait between asks is wall-clock, so a test whose relays never keep the tagging shrinks it. */
export const __confirmWait = { ms: 600 };

/**
 * "Did my tag save?" A publish succeeds when ONE relay says OK, and a relay can
 * say OK and not keep an event (a write policy, a restart, a sync that never
 * ran). To the person tagging, that read exactly like a tagging that saved,
 * until it was missing the next day.
 *
 * So the tagging — the last event of the sequence, the one that points at the
 * target — is read back by id from the relays every tag page reads, past the
 * local store, which holds our own publish whether a relay kept it or not. A
 * relay can take a moment to serve what it just took, so it is asked a few
 * times. `confirmed` answering false is not a failure: the relays accepted it
 * and we could not see it there, which the caller says in those words.
 *
 * `confirmed` is a promise, never rejected: the tagging is published when this
 * returns, and looking for it, up to 9 s when it isn't there, is no reason to
 * keep the person waiting. Until it answers, a caller says it is being saved,
 * not that it was.
 */
export function readBack<T extends { published: { id: string }[]; failedAt?: unknown }>(
  result: T,
): T & { confirmed: Promise<boolean> } {
  const tagging = result.failedAt ? undefined : result.published[result.published.length - 1];
  return { ...result, confirmed: tagging ? isThere(tagging.id) : Promise.resolve(false) };
}

async function isThere(id: string): Promise<boolean> {
  for (let attempt = 0; attempt < CONFIRM_TRIES; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, __confirmWait.ms));
    const found = await (
      fetchEventsByFilter({ ids: [id] }, tagRelays(), CONFIRM_TIMEOUT_MS) as Promise<NostrEvent[]>
    ).catch(() => [] as NostrEvent[]);
    if (found.some((e) => e.id === id)) return true;
  }
  return false;
}
