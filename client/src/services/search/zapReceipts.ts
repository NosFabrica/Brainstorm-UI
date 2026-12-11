/**
 * Zap receipts for many cards at once: a grid of OpenFumes bounty claims, each
 * asking whether it was paid (hooks/useClaimPayment), is one request per relay,
 * not one per card — asks made within a short window go out together, as
 * hooks/useAddressedEvents does for addresses.
 *
 * Where (ADR 0003, lib/relayRouting): a receipt is sent TO someone, so it is
 * looked for in their inbox — the NIP-65 read relays of the person zapped
 * (their wallet publishes it to the relays the zap request names, which a
 * NIP-65 zapper fills with the recipient's inbox) and of the claim's author.
 * Those are planned as every multi-person read is (`planInboxReads`: set
 * cover, eight connections, each relay asked only about the claims whose
 * people read there), over the default floor (`PROFILE_RELAYS`, the search
 * relay among them), which is asked about every claim at once without waiting
 * for the relay lists — the lookup runs beside it, not in front.
 *
 * `complete` per claim: the search relay and every inbox relay asked about it
 * reached EOSE short of a full page. A relay that failed, timed out or filled
 * the page leaves it unknown — never "no receipt".
 *
 * Its own module, imported only by the lazily loaded card and page, so none of
 * it is in the entry chunk.
 */
import type { NostrEvent } from "nostr-tools";
import { dedupeRelays, planInboxReads } from "@/lib/relayRouting";
import { PROFILE_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { requestAllWithReach } from "@/lib/requestAllWithReach";

const WINDOW_MS = 30;
/** Ids in one `#e`: a size relays accept. */
const MAX_BATCH = 100;
/** Receipts asked for per claim: a claim is paid once, a handful at most. */
const PER_ID = 20;
const TIMEOUT_MS = 5000;

export interface ReceiptAsk {
  /** The event the receipts `e`-tag: the claim. */
  id: string;
  /** Whose inbox they reach: the person zapped and the event's author. */
  to: string[];
}

type Answer = { events: NostrEvent[]; complete: boolean };

let queued = new Map<string, Set<string>>();
let waiting: { ids: string[]; resolve: (answer: Answer) => void }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

const receiptsFor = (ids: string[]) => ({ kinds: [9735], "#e": ids, limit: Math.min(2000, ids.length * PER_ID) });
const names = (e: NostrEvent, ids: Set<string>) => e.tags.some((t) => t[0] === "e" && ids.has(t[1]));

/** One chunk of claims: the floor now, each inbox relay once the relay lists are in. */
async function askChunk(chunk: [string, Set<string>][]): Promise<{ events: NostrEvent[]; complete: Set<string> }> {
  const ids = chunk.map(([id]) => id);
  const floor = dedupeRelays(PROFILE_RELAYS);
  const search = dedupeRelays([SEARCH_RELAY])[0];
  const people = [...new Set(chunk.flatMap(([, to]) => [...to]))];

  const fromFloor = requestAllWithReach(floor, receiptsFor(ids), TIMEOUT_MS);
  const fromInboxes = planInboxReads(people, [])
    .catch(() => ({ relays: [] as string[], outboxes: {} as Awaited<ReturnType<typeof planInboxReads>>["outboxes"] }))
    .then(async (plan) => {
      // Per relay, the claims whose people read there.
      const idsOn = new Map<string, string[]>();
      for (const relay of plan.relays) {
        const readers = new Set((plan.outboxes[relay] ?? []).map((u) => u.pubkey));
        const mine = chunk.filter(([, to]) => [...to].some((pk) => readers.has(pk))).map(([id]) => id);
        const key = dedupeRelays([relay])[0];
        if (key && mine.length) idsOn.set(key, mine);
      }
      // A floor relay is already asked about every claim.
      const extra = [...idsOn.keys()].filter((relay) => !floor.includes(relay));
      const answer = await requestAllWithReach(extra, (relay) => receiptsFor(idsOn.get(relay) ?? []), TIMEOUT_MS);
      return { idsOn, answer };
    });

  const [floorAnswer, { idsOn, answer }] = await Promise.all([fromFloor, fromInboxes]);
  const clean = new Set([...floorAnswer.complete, ...answer.complete]);
  const complete = new Set<string>();
  for (const id of ids) {
    // Who decides: the search relay, and every inbox relay this claim was routed to.
    const deciding = [search, ...[...idsOn].filter(([, on]) => on.includes(id)).map(([relay]) => relay)];
    if (deciding.every((relay) => relay && clean.has(relay))) complete.add(id);
  }
  return { events: [...floorAnswer.events, ...answer.events], complete };
}

function flush(): void {
  timer = undefined;
  const all = [...queued];
  const waiters = waiting;
  queued = new Map();
  waiting = [];
  const chunks: [string, Set<string>][][] = [];
  for (let i = 0; i < all.length; i += MAX_BATCH) chunks.push(all.slice(i, i + MAX_BATCH));
  void Promise.all(chunks.map(askChunk)).then(
    (answers) => {
      const complete = new Set(answers.flatMap((a) => [...a.complete]));
      const events = answers.flatMap((a) => a.events);
      for (const w of waiters) {
        const wanted = new Set(w.ids);
        const byId = new Map(events.filter((e) => names(e, wanted)).map((e) => [e.id, e]));
        w.resolve({ events: [...byId.values()], complete: w.ids.every((id) => complete.has(id)) });
      }
    },
    () => waiters.forEach((w) => w.resolve({ events: [], complete: false })),
  );
}

/**
 * The zap receipts that `e`-tag any of the asked ids, gathered with every
 * other ask made within the window. `complete`: every relay that decides
 * (above) gave its whole answer, so an id with no receipt has none. Never rejects.
 */
export function fetchZapReceiptsBatched(asks: readonly ReceiptAsk[]): Promise<Answer> {
  if (!asks.length) return Promise.resolve({ events: [], complete: true });
  const answer = new Promise<Answer>((resolve) => waiting.push({ ids: asks.map((a) => a.id), resolve }));
  for (const { id, to } of asks) {
    const held = queued.get(id) ?? new Set<string>();
    for (const pk of to) if (/^[0-9a-f]{64}$/i.test(pk)) held.add(pk.toLowerCase());
    queued.set(id, held);
  }
  timer ??= setTimeout(flush, WINDOW_MS);
  return answer;
}

/** Test seam. */
export function __resetZapReceiptsBatch(): void {
  clearTimeout(timer);
  timer = undefined;
  queued = new Map();
  waiting = [];
}
