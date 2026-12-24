/**
 * What the reader opened, kept for the next visit: articles and publications,
 * list headers, public list sets, and recent notes. Beside the profiles and routing of
 * lib/eventCache, in its database, under its quotas.
 *
 * Shown, never answered with. `showOpened` puts the device's copies in the
 * EventStore, for the page to render while the relays are asked as always;
 * nothing it finds shortens or replaces an ask. So a copy here can be late, and
 * is corrected by the read it was shown in front of. A deletion is asked for
 * too: a relay that dropped the event says nothing about it.
 *
 * Only while signed in, because sign-out is what wipes it: which pages someone
 * opened is a browsing trail (docs/adr/0002). Never the account's own events: an
 * edit of one starts from the copy in the store, and that must be the relays'.
 */
import type { NostrEvent } from "nostr-tools";
import { getSeenRelays } from "applesauce-core/helpers/relays";

import {
  cacheAccount,
  NOTE_KINDS,
  device,
  dropRows,
  holdEvents,
  noteUsed,
  rowAddress as addrOf,
  whenCacheCleared,
  type CachedRow,
  type StoredRow,
} from "./eventCache";
import { deletions$, eventStore, isDeleted } from "./eventStore";
import { requestAll, requestAllByRelay } from "./relayRequest";
import { dedupeRelays } from "./relayList";
import { PROFILE_RELAYS, SEARCH_RELAY } from "./relays";
import { capMap } from "./boundedMap";
import { whenIdle } from "./idle";
import { isExpired } from "./nip40";
import { inSlices } from "./slices";

const ARTICLE = 30023;
const PUBLICATION = 30040;
const LIST_HEADER = 39998;
/** NIP-51 sets. Their content is the owner's private part, encrypted to them. */
const LIST_SETS = new Set([30000, 30003, 30004]);
const OPENED = new Set([ARTICLE, PUBLICATION, LIST_HEADER, ...LIST_SETS, ...NOTE_KINDS]);

/** One long read is not worth forty others. */
const MAX_CONTENT = 100_000;
const MAX_TAGS = 2000;

/** A copy no relay has sent for this long isn't shown, and leaves the device: nothing says it still stands. */
export const OPENED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** A note's: they are the closest record of what was read, and are soon read no more. */
export const NOTE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const maxAge = (kind: number) => (NOTE_KINDS.has(kind) ? NOTE_MAX_AGE_MS : OPENED_MAX_AGE_MS);

const KEEP_BATCH_MS = 2000;

/** Public, of a kind kept here, and not the signed-in account's own. */
function worthKeeping(event: NostrEvent): boolean {
  const me = cacheAccount();
  if (!me || event.pubkey === me || !OPENED.has(event.kind)) return false;
  if (LIST_SETS.has(event.kind) && event.content !== "") return false;
  if (event.tags.some((tag) => tag[0] === "-" && tag.length === 1)) return false;
  return event.content.length <= MAX_CONTENT && event.tags.length <= MAX_TAGS;
}

/** The rows of what was kept or shown this session, by event id: a deletion may name only that. */
const rowOf = new Map<string, string>();
const MAX_ROWS_KNOWN = 4000;

const keeping = new Map<string, NostrEvent>();
let keepTimer: ReturnType<typeof setTimeout> | undefined;

/** Keep what a relay just sent for something the reader opened. */
export function keepOpened(events: NostrEvent[]): void {
  if (!cacheAccount()) return;
  forgetDeleted();
  for (const event of events) if (OPENED.has(event.kind)) keeping.set(addrOf(event), event);
  if (keeping.size) keepTimer ??= setTimeout(flushKept, KEEP_BATCH_MS);
}

function flushKept(): void {
  keepTimer = undefined;
  const batch = [...keeping.values()].filter((event) => !isDeleted(event));
  keeping.clear();
  const worth = batch.filter(worthKeeping);
  void holdEvents(worth, new Set(worth.map((event) => event.id)));
  // A list made private since, or grown too long: the public copy held of it goes.
  void dropRows(batch.filter((event) => !worth.includes(event)).map(addrOf));
  for (const event of worth) rowOf.set(event.id, addrOf(event));
  capMap(rowOf, MAX_ROWS_KNOWN);
}

/** Ids put in the store from the device this session. */
const offDevice = new Map<string, true>();
const MAX_OFF_DEVICE = 4000;

/** Whether the only copy of `event` this session has seen came off the device. */
export const onlyOffDevice = (event: NostrEvent): boolean =>
  offDevice.has(event.id) && !getSeenRelays(eventStore.getEvent(event.id) ?? event)?.size;

/** The row's event, if it is what it says it is and may still be shown. */
function showable(row: CachedRow): boolean {
  const { event, addr } = row;
  const age = Date.now() - ((row as StoredRow).learned ?? row.at);
  return (
    !!event &&
    addrOf(event) === addr &&
    worthKeeping(event) &&
    age < maxAge(event.kind) &&
    !isExpired(event, Math.floor(Date.now() / 1000))
  );
}

/**
 * Put the device's copies of these in the store. Not awaited by a read: it is
 * something to look at while the read runs. `relays` are the ones that read asks
 * (its pointers' hints): the deletion may be on no other.
 */
export async function showOpened(addrs: string[], relays: string[] = []): Promise<void> {
  const s = device();
  const asked = addrs.filter((addr) => {
    const kind = addr.slice(0, addr.indexOf(":"));
    return kind === "e" || OPENED.has(Number(kind));
  });
  if (s && asked.length) await show(() => s.get(asked), relays);
}

/** How many held notes a feed opens on, and how many rows are looked through for them. */
const FEED_NOTES = 40;
const FEED_LOOK = 300;

/** Put the notes last seen here by these authors in the store, for a feed to open on while it asks. */
export async function showRecentNotes(authors: ReadonlySet<string>, since: number): Promise<void> {
  const s = device();
  if (!s || !authors.size) return;
  await show(() =>
    s.newest(1, FEED_NOTES, (row) => authors.has(row.pubkey) && row.event?.created_at >= since, FEED_LOOK),
  );
}

/** Notes a feed has kept this session. */
const keptShown = new Map<string, true>();

/**
 * Notes a feed put on screen: kept, where a relay sent them (one off the device is there already).
 * Once each: a feed says so at every change of its rows, and that a note is still on screen is not
 * a relay sending it again, which is what its age counts from.
 */
export function keepShownNotes(events: NostrEvent[]): void {
  if (!cacheAccount()) return;
  const news = events.filter((event) => !keptShown.has(event.id) && getSeenRelays(event)?.size);
  for (const event of news) keptShown.set(event.id, true);
  capMap(keptShown, MAX_ROWS_KNOWN);
  keepOpened(news);
}

async function show(read: () => Promise<CachedRow[]>, relays?: string[]): Promise<void> {
  const me = cacheAccount();
  if (!me) return;
  forgetDeleted();
  try {
    const rows = (await read()).filter(showable);
    // Signed out, or another account in, while the device was read.
    if (cacheAccount() !== me) return;
    const shown: CachedRow[] = [];
    const refused: string[] = [];
    const add = (row: CachedRow) => {
      // Checked on the way in, as a relay's copy is: a bad signature or a deleted event isn't kept.
      const kept = eventStore.add(row.event);
      if (!kept) refused.push(row.addr);
      else if (kept.id === row.event.id) {
        offDevice.set(kept.id, true);
        rowOf.set(kept.id, row.addr);
        shown.push(row);
      }
    };
    if (!(await inSlices(rows, add, () => cacheAccount() === me))) return;
    void dropRows(refused);
    capMap(offDevice, MAX_OFF_DEVICE);
    capMap(rowOf, MAX_ROWS_KNOWN);
    noteUsed(shown);
    for (const { addr, event } of shown) askDeleted(addr, event, relays);
  } catch {
    /* the device has nothing to say: the relays are being asked */
  }
}

/** Shown copies whose deletion is yet to be asked for, and those asked this session. */
const askingDeleted = new Map<string, NostrEvent>();
const askingAt = new Set<string>();
/** Authors whose own relays are asked too: of what was opened. A feed's notes would open a socket for each. */
const askingOwn = new Set<string>();
/** Whether the author's own relays were asked as well. */
const askedDeleted = new Map<string, boolean>();
let deletedTimer: ReturnType<typeof setTimeout> | undefined;
const DELETED_BATCH_MS = 300;

function askDeleted(addr: string, event: NostrEvent, relays?: string[]): void {
  const asked = askedDeleted.get(addr);
  if (asked || (asked === false && !relays)) return;
  askedDeleted.set(addr, !!relays);
  capMap(askedDeleted, MAX_OFF_DEVICE);
  askingDeleted.set(addr, event);
  if (relays) askingOwn.add(event.pubkey);
  for (const url of relays ?? []) askingAt.add(url);
  deletedTimer ??= setTimeout(flushAskDeleted, DELETED_BATCH_MS);
}

/**
 * One ask for the lot, where a read of them would look: the default relays, the ones named
 * with the read, and the own ones of the authors of what was opened, where a deletion may be
 * and nowhere else. What comes back is the store's to act on, which takes the event off the page.
 */
function flushAskDeleted(): void {
  deletedTimer = undefined;
  const batch = [...askingDeleted];
  askingDeleted.clear();
  const relays = dedupeRelays([...PROFILE_RELAYS, ...askingAt]).filter((url) => url !== SEARCH_RELAY);
  askingAt.clear();
  const opened = new Set(askingOwn);
  askingOwn.clear();
  // Loaded late, as lib/eventCache does: it stands on the loaders, and they on the cache.
  const routing = opened.size ? import("./relayRouting") : null;
  const ask = (tag: "#a" | "#e", of: [value: string, event: NostrEvent][]) => {
    if (!of.length) return;
    const authors = [...new Set(of.map(([, event]) => event.pubkey))];
    const values = of.map(([value]) => value);
    const named = tag === "#a" ? { "#a": values } : { "#e": values };
    void requestAll(relays, { kinds: [5], authors, ...named }, 6000).catch(() => undefined);
    const own = authors.filter((author) => opened.has(author));
    if (!own.length) return;
    void routing
      ?.then(({ planOutboxReads }) => planOutboxReads(own, []))
      .then(({ relays: theirs, outboxes }) =>
        requestAllByRelay(
          { relays: theirs.filter((url) => url !== SEARCH_RELAY && !relays.includes(url)), outboxes },
          { kinds: [5], ...named },
          6000,
        ),
      )
      .catch(() => undefined);
  };
  ask(
    "#a",
    batch.filter(([, event]) => !NOTE_KINDS.has(event.kind)),
  );
  // By id too, whatever the kind: a deletion of an article may name only the version it takes down.
  ask(
    "#e",
    batch.map(([, event]) => [event.id, event]),
  );
}

let listening = false;
/** A deletion seen by any read: the device's copy goes with the store's. */
function forgetDeleted(): void {
  if (listening) return;
  listening = true;
  deletions$.subscribe(({ pointer }) => {
    if (cacheAccount())
      void dropDeleted(
        "identifier" in pointer
          ? `${pointer.kind}:${pointer.pubkey}:${pointer.identifier}`
          : (rowOf.get(pointer.id) ?? `e:${pointer.id}`),
      );
  });
}

/** Read first: anyone can name anyone's event in a deletion, and the row may hold a later version. */
async function dropDeleted(addr: string): Promise<void> {
  const rows =
    (await device()
      ?.get([addr])
      .catch(() => undefined)) ?? [];
  await dropRows(rows.filter((row) => row.event && isDeleted(row.event)).map((row) => row.addr));
}

const SWEEP_EVERY_MS = 24 * 60 * 60 * 1000;
let sweepTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Take off the device what is too old to be shown. Run when the app is opened signed in
 * (services/storeHydration), and daily in a tab left open: a row nobody looks for again would
 * otherwise stay until its kind's quota pushed it out.
 */
export async function sweepOpened(): Promise<void> {
  clearTimeout(sweepTimer);
  const s = device();
  if (!s || !cacheAccount()) return;
  sweepTimer = setTimeout(() => whenIdle(() => void sweepOpened()), SWEEP_EVERY_MS);
  for (const kind of OPENED) await dropRows(await s.unconfirmed(kind, Date.now() - maxAge(kind)).catch(() => []));
}

whenCacheCleared(() => {
  clearTimeout(keepTimer);
  clearTimeout(deletedTimer);
  clearTimeout(sweepTimer);
  keepTimer = deletedTimer = undefined;
  keeping.clear();
  askingDeleted.clear();
  askedDeleted.clear();
  offDevice.clear();
  rowOf.clear();
  keptShown.clear();
});
