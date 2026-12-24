/** Reading tag events: the hub ∪ the viewer's read relays, with what the store already holds. */
import { fetchEventsByFilter } from "@/services/nostr";
import { dedupeRelays, readRelaysFor } from "@/lib/relayRouting";
import { eventStore } from "@/lib/eventStore";
import { tagRelays } from "@/config/tagging";
import { activeAccount } from "@/accounts/signing";
import type { NostrEvent } from "./shared";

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

const READ_TIMEOUT_MS = 6000;

/** `hubMustAnswer`: reject when nothing came and no tag relay answered, so "none" is never a dead relay's silence. */
export async function fetchTagEvents(
  filter: Record<string, unknown>,
  { hubMustAnswer = false }: { hubMustAnswer?: boolean } = {},
): Promise<NostrEvent[]> {
  const relays = await tagReadRelays();
  const found = (await (hubMustAnswer
    ? fetchEventsByFilter(filter, relays, READ_TIMEOUT_MS, { mustAnswer: tagRelays() })
    : fetchEventsByFilter(filter, relays))) as NostrEvent[];
  return withLocal(found, filter);
}

/** How long the reader's own relays get once the hub's history is in, as any read's stragglers do (lib/relayPool). */
const OWN_RELAYS_GRACE_MS = 1200;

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
 * Bounded on both ends: a walk stops on an empty page, on one that brings
 * nothing new, on a timestamp that doesn't advance, or at `maxRounds` — a relay that keeps replaying the same
 * window must not spin here. The corpus was 7,403 taggings on 2026-12-24, 8
 * pages; `maxRounds` is there to stop a loop, not to size the corpus, so
 * reaching it is logged: past it the oldest taggings are missing.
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
  { pageSize = 1000, maxRounds = 60 } = {},
): Promise<{ events: NostrEvent[]; whole: boolean }> {
  const seen = new Map<string, NostrEvent>();

  /** One relay's history, newest first. False when it was cut short: a page that failed twice, or the cap. */
  const walk = async (relay: string): Promise<boolean> => {
    let until: number | undefined;
    const had = new Set<string>();
    // Relay-only: local events would skew `oldest` and the stop conditions.
    const page = () =>
      fetchEventsByFilter({ ...filter, limit: pageSize, ...(until ? { until } : {}) }, [relay], READ_TIMEOUT_MS, {
        mustAnswer: [relay],
      }) as Promise<NostrEvent[]>;
    for (let round = 0; round < maxRounds; round++) {
      let batch: NostrEvent[];
      try {
        batch = await page().catch(page);
      } catch {
        return false; // keep whatever we already have rather than losing the page
      }
      if (!batch.length) return true;

      let oldest = Infinity;
      let anyNew = false;
      for (const ev of batch) {
        anyNew ||= !had.has(ev.id);
        had.add(ev.id);
        seen.set(ev.id, ev);
        if (ev.created_at < oldest) oldest = ev.created_at;
      }
      if (!Number.isFinite(oldest)) return true;
      // The oldest second is asked again, since a page can end in the middle of one: the last
      // page is then the one that brings nothing new. A page filled by a single second steps past it.
      if (!anyNew && batch.length < pageSize) return true;
      const next = anyNew ? oldest : oldest - 1;
      if (next === until && !anyNew) return true; // relay isn't advancing; stop rather than loop
      until = next;
    }
    console.warn(`[tags] ${relay}: stopped after ${maxRounds} pages of ${pageSize}; older taggings are missing`);
    return false;
  };

  const hub = dedupeRelays(tagRelays());
  const own = dedupeRelays(await tagReadRelays()).filter((url) => !hub.includes(url));
  const ownWalks = Promise.all(own.map(walk));
  const whole = (await Promise.all(hub.map(walk))).every(Boolean);
  if (own.length) {
    await Promise.race([ownWalks, new Promise((resolve) => setTimeout(resolve, OWN_RELAYS_GRACE_MS))]);
  }
  return { events: withLocal(Array.from(seen.values()), filter), whole };
}
