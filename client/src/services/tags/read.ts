/** Reading tag events: the hub ∪ the viewer's read relays, with what the store already holds. */
import { fetchEventsByFilter } from "@/services/nostr";
import { dedupeRelays, readRelaysFor } from "@/lib/relayRouting";
import { eventStore } from "@/lib/eventStore";
import { tagRelays } from "@/config/tagging";
import { activeAccount } from "@/accounts/signing";
import { fetchAnswered } from "./answered";
import { cameBeforeCut, type NostrEvent, type TagRead } from "./shared";

/**
 * Tag reads: the hub ∪ the viewer's read relays. Kept separate from the trust
 * reader below — the house's TA-signed artifacts are not on the hub.
 *
 * The viewer's half used to be documentation only: this asked `tagRelays()` and
 * nothing else, so the kit's routing rule ("reads query these ∪ the user's read
 * relays") was true of the publish path and false of the read path. A tagging
 * that reached the hub was found; one that only reached the relays the viewer
 * actually reads was not.
 *
 * It is the READ half of their list, per that rule. For the ordinary relay list
 * — unmarked `r` tags, which are both — that also covers everything they write,
 * so their own taggings come back. A list that marks its relays write-only is
 * the one case where it doesn't, and following the rule beats guessing at it.
 *
 * Every tag read in this module funnels through here, so this is the one place
 * the union has to happen.
 */
async function tagReadRelays(): Promise<string[]> {
  const viewer = activeAccount()?.pubkey;
  return viewer ? await readRelaysFor(viewer, tagRelays()) : tagRelays();
}

/**
 * What the store already holds — notably our own publishes, so a read never
 * trails our own write while the relays catch up. `limit` is dropped — it caps
 * the relay page, not what we already hold.
 */
function localTagEvents(filter: Record<string, unknown>): NostrEvent[] {
  const { limit: _limit, ...rest } = filter;
  return eventStore.getByFilters(rest as never) as NostrEvent[];
}

function withLocal(relay: NostrEvent[], filter: Record<string, unknown>): NostrEvent[] {
  const byId = new Map(relay.map((ev) => [ev.id, ev]));
  for (const ev of localTagEvents(filter)) byId.set(ev.id, ev);
  return Array.from(byId.values());
}

/** `hubMustAnswer`: reject when nothing came and no tag relay answered, so "none" is never a dead relay's silence. */
export async function fetchTagEvents(
  filter: Record<string, unknown>,
  { hubMustAnswer = false }: { hubMustAnswer?: boolean } = {},
): Promise<NostrEvent[]> {
  const relays = await tagReadRelays();
  const found = (await (hubMustAnswer
    ? fetchAnswered(filter, relays, tagRelays())
    : fetchEventsByFilter(filter, relays))) as NostrEvent[];
  return withLocal(found, filter);
}

/** How long the reader's own relays get once the hub's history is in, as any read's stragglers do (lib/relayPool). */
const OWN_RELAYS_GRACE_MS = 1200;

/** The tag relays, and the reader's own beside them. */
async function relaysApart(): Promise<{ hub: string[]; own: string[] }> {
  const hub = dedupeRelays(tagRelays());
  return { hub, own: dedupeRelays(await tagReadRelays()).filter((url) => !hub.includes(url)) };
}

/** `read` on every relay at once: the hub's answers waited for, the reader's own given a moment past them. */
async function hubFirst<T>(read: (relay: string) => Promise<T>): Promise<T[]> {
  const { hub, own } = await relaysApart();
  const ownReads = Promise.all(own.map(read));
  const answers = await Promise.all(hub.map(read));
  if (own.length) await Promise.race([ownReads, new Promise((r) => setTimeout(r, OWN_RELAYS_GRACE_MS))]);
  return answers;
}

/** `fetchTagEvents`, saying whether every tag relay finished: with one that didn't, more may be missing. */
export async function readTagEvents(
  filter: Record<string, unknown>,
): Promise<{ events: NostrEvent[]; whole: boolean }> {
  const found: NostrEvent[] = [];
  const finished = await hubFirst(async (relay) => {
    try {
      found.push(...(await fetchAnswered(filter, [relay], [relay], { toTheEnd: true })));
      return true;
    } catch (err) {
      found.push(...cameBeforeCut(err));
      return false;
    }
  });
  return { events: withLocal(found, filter), whole: finished.every(Boolean) };
}

/** How a list built from several reads learns that all of them were whole: it reads through one of these. */
export function tagReader(): { whole: boolean; read: TagRead } {
  const reader = {
    whole: true,
    read: async (filter: Record<string, unknown>) => {
      const { events, whole } = await readTagEvents(filter);
      reader.whole &&= whole;
      return events;
    },
  };
  return reader;
}

/** Taggings a page asks for. */
const PAGE = 5000;
/** The most a page asks for where a relay wouldn't, or couldn't in time, answer a larger one. */
const CAUTIOUS_PAGE = 500;

/**
 * Walk the whole assertion history, not just the newest page.
 *
 * A plain `limit` is useless for the catalogue: most of what the hub holds is
 * QA-harness output published in bursts, so a newest-first page holds few real
 * taggings, and a catalogue built from it silently under-reports (it claimed
 * "Verified Human, 2 people" for a tag that has 4). Relay filters can't express
 * "a real one", so we page backwards through `until` until the relay stops
 * giving us anything.
 *
 * Each relay is walked on its own: a page's oldest event is where THAT relay's
 * next page starts. Asked together, one relay holding a few old taggings (the
 * viewer's own, say) moved `until` back past everything the hub had between.
 *
 * Bounded on both ends: a walk stops on an empty page, on a short one that
 * brings nothing new, or at `maxRounds` — a relay that keeps replaying the same
 * window must not spin here. The corpus was 7,403 taggings on 2026-12-24;
 * `maxRounds` is there to stop a loop, not to size the corpus, so reaching it
 * is logged: past it the oldest taggings are missing.
 *
 * A relay may give fewer than `pageSize` at a time and still have more (the
 * hub's own cap is 10,000), so a page counts as short only beside the longest
 * that relay has given.
 */
export async function fetchAllTagEvents(
  filter: Record<string, unknown>,
  bounds: { pageSize?: number; maxRounds?: number } = {},
): Promise<NostrEvent[]> {
  return (await walkTagEvents(filter, bounds)).events;
}

/** `fetchAllTagEvents`, saying whether every tag relay gave its whole history. */
export async function walkTagEvents(
  filter: Record<string, unknown>,
  { pageSize = PAGE, maxRounds = 60 } = {},
): Promise<{ events: NostrEvent[]; whole: boolean }> {
  const seen = new Map<string, NostrEvent>();

  /** One relay's history, newest first. False when it was cut short: pages that failed twice, or the cap. */
  const walk = async (relay: string): Promise<boolean> => {
    let until: number | undefined;
    let size = pageSize;
    let longest = 0;
    let failed = false;
    const had = new Set<string>();
    for (let round = 0; round < maxRounds; round++) {
      let batch: NostrEvent[];
      let finished = true;
      try {
        // Relay-only: local events would skew `oldest` and the stop conditions.
        batch = await fetchAnswered({ ...filter, limit: size, ...(until ? { until } : {}) }, [relay], [relay], {
          toTheEnd: true,
        });
      } catch (err) {
        batch = cameBeforeCut(err);
        finished = false;
      }
      if (finished && !batch.length) return true;

      let oldest = Infinity;
      let anyNew = false;
      for (const ev of batch) {
        anyNew ||= !had.has(ev.id);
        had.add(ev.id);
        seen.set(ev.id, ev);
        if (ev.created_at < oldest) oldest = ev.created_at;
      }
      if (!finished) {
        // What came is the newest of the page: the walk goes on from there, if anything did.
        if (!anyNew && failed) return false;
        failed = !anyNew;
        size = Math.min(size, CAUTIOUS_PAGE);
        longest = 0;
        if (anyNew) until = oldest;
        continue;
      }
      failed = false;
      longest = Math.max(longest, batch.length);
      // The oldest second is asked again, since a page can end in the middle of one: the last
      // page is then the one that brings nothing new. A page filled by a single second steps past it.
      if (!anyNew && batch.length < longest) return true;
      until = anyNew ? oldest : oldest - 1;
    }
    console.warn(`[tags] ${relay}: stopped after ${maxRounds} pages of ${size}; older taggings are missing`);
    return false;
  };

  const whole = (await hubFirst(walk)).every(Boolean);
  return { events: withLocal(Array.from(seen.values()), filter), whole };
}
