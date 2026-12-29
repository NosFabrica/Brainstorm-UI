/**
 * A search of Brainstorm's relay as the Brainstorm Assistant runs it for the
 * reader (lib/assistant/search/search `search_relay`): the Search page's own stream
 * (services/search `searchStream`), through the reader's own perspective, read
 * to its end once and handed back whole, not drawn as it comes.
 *
 * The stream adds what it finds to the EventStore (ADR 0005), so a result the
 * chat shows is the copy every other surface reads.
 */
import type { NostrEvent } from "nostr-tools";
import type { SearchAsk, SearchFound } from "@/lib/assistant/search/search";
import { addressOf, ENGAGEMENT_KINDS, talkersOf } from "@/lib/assistant/search/trending";
import { nameOf, resultName, type NamedProfile } from "@/lib/displayName";
import { CONTENT_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { requestAllWithReach } from "@/lib/relayRequest";
import { fetchProfileMap } from "@/services/nostr";
import { resolveHouseObserver, resolveTrustSource, type TrustSourceRef } from "@/services/trustSource";
import { authorRanksFrom, inWebOfTrust } from "@/services/wotRanks";
import { accountManager } from "@/accounts";
import { getMetadata, type BrainstormAccount } from "@/accounts/metadata";
import { getActivePerspective } from "@/hooks/useActivePerspective";
import { searchStream, type SearchHit, type SearchPov, type SearchTab } from "@/services/search";
import { withReadLens } from "@/lib/trustReadLens";

/** How long a search may take, all its pages together, before it is answered with what came. */
export const SEARCH_DEADLINE_MS = 15_000;

/** The hits a stream gave, read to its end: the first `limit`, and whether the relay holds more. */
export function streamToEnd(
  query: string,
  {
    tab,
    pov,
    userPubkey,
    limit,
    since,
    until,
  }: { tab: SearchTab; pov: SearchPov; userPubkey?: string; limit: number; since?: number; until?: number },
  deadlineMs = SEARCH_DEADLINE_MS,
): Promise<{ hits: SearchHit[]; more: boolean }> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let latest: SearchHit[] = [];
    const finish = (out: { hits: SearchHit[]; more: boolean } | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // Called back from inside searchStream's first emit, the handle may not be in hand yet.
      queueMicrotask(() => handle?.());
      if (out instanceof Error) reject(out);
      else resolve(out);
    };
    const timer = setTimeout(() => {
      // Something came: it is answered with that, and said to be partial. Nothing: the relay didn't answer.
      if (latest.length) finish({ hits: latest.slice(0, limit), more: true });
      else finish(new Error("search didn't answer in time"));
    }, deadlineMs);
    // A page of the size asked, so one REQ answers it.
    const handle = searchStream(query, { tab, pov, userPubkey, limit, since, until }, (snapshot) => {
      latest = snapshot.hits;
      if (snapshot.error && !snapshot.hits.length) return finish(new Error(snapshot.error));
      if (!snapshot.eose || snapshot.loadingMore) return;
      finish({ hits: snapshot.hits.slice(0, limit), more: snapshot.hits.length > limit || !snapshot.exhausted });
    });
  });
}

/** The name a hit's author goes by: the search's own card, the profile read for it, or a short key. */
function authorOf(hit: SearchHit, profiles: ReadonlyMap<string, NamedProfile>): string {
  return resultName(hit.author) ?? nameOf(hit.event.pubkey, profiles);
}

/**
 * The perspective the reader's Search page searches through, read as the search is run: their own
 * web of trust where they chose it and their Account was last confirmed able to search through it
 * (hooks/useCanSearchMywot remembers that), the house's otherwise. hooks/useSearchPov's rule.
 */
export function searchPovNow(): SearchPov {
  const account = accountManager.active as BrainstormAccount | undefined;
  if (!account || getActivePerspective() !== "mywot") return "nosfabrica";
  return getMetadata(account).canSearchMywot === true ? "mywot" : "nosfabrica";
}

/** Runs one search for the Assistant, from `pov` (the reader's own, as their Search page has it). */
export async function runAssistantSearch(
  ask: SearchAsk,
  lens: { pov: SearchPov; userPubkey?: string },
): Promise<{ found: SearchFound[]; more: boolean }> {
  // A search that goes by hours starts that long before it is run, to the second.
  const back = (hours: number | undefined) => (hours ? Math.floor(Date.now() / 1000 - hours * 3600) : undefined);
  const { hits, more } = await streamToEnd(ask.query, {
    tab: ask.tab,
    limit: ask.limit,
    since: back(ask.hours),
    until: back(ask.endHours),
    ...lens,
  });
  // Authors the stream hadn't named yet are asked for together; one that doesn't answer is a short key.
  const unnamed = [...new Set(hits.filter((h) => !h.author).map((h) => h.event.pubkey))];
  const profiles: ReadonlyMap<string, NamedProfile> = unnamed.length
    ? await fetchProfileMap(unnamed, 4000, { warm: false }).catch(() => new Map())
    : new Map();
  return {
    found: hits.map((hit) => ({
      event: hit.event,
      author: authorOf(hit, profiles),
      rank: hit.rank,
    })),
    more,
  };
}

/** How long the talk about a trending search's posts, and whose trust counts, may each take to read. */
export const ENGAGEMENT_DEADLINE_MS = 8000;

/**
 * Posts asked about in one filter of a public relay's. One answers a filter with 500 events at most,
 * which 500 posts' talk passes (probed 2026-12-18: 500 from each of three), so they are asked a
 * hundred at a time. Brainstorm's relay is asked for all of them in one filter: it answered 1,104
 * events for 500 posts in 0.6s, and it works a socket's REQs one after another, so chunks there
 * would queue behind each other and the last could miss the deadline.
 */
const ENGAGEMENT_CHUNK = 100;
const PUBLIC_MOST = 500;
const OURS_MOST = 5000;
const RANKS_CHUNK = 100;
const RANKS_AT_ONCE = 8;
/** People in one ask of Brainstorm's relay, which takes a socket's asks one after another. */
const COPY_CHUNK = 500;

const chunksOf = <T>(all: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < all.length; i += size) out.push(all.slice(i, i + size));
  return out;
};

/**
 * The scorer whose ranks decide whose talk counts: the person's own where they search through
 * their own trust and have one, else the house's, as hooks/useLensRanks `useAuthorRanks` picks.
 */
async function scorerFor(lens: { pov: SearchPov; userPubkey?: string }): Promise<TrustSourceRef | null> {
  const own = lens.pov === "mywot" && lens.userPubkey ? await resolveTrustSource(lens.userPubkey) : null;
  if (own) return own;
  const house = await resolveHouseObserver();
  return house ? resolveTrustSource(house) : null;
}

/** The talk about some posts, and whose of it counts: the people in the person's web of trust. */
export interface EngagementRead {
  events: NostrEvent[];
  counts: (pubkey: string) => boolean;
}

/**
 * The replies, reposts, reactions and zaps about these posts, from Brainstorm's relay (the whole
 * corpus, unranked: lib/relayPool adds its token) and the public relays that carry notes, which
 * hold talk it may not; by id, and by address for an addressable post. Then the ranks of everyone
 * who took part, from the scorer of the perspective searched through (services/wotRanks): only
 * those in the web of trust count, so new keys or spam can't make a post trending.
 *
 * Throws where no relay answered, or the ranks couldn't be read: the search then says it couldn't
 * count, rather than call every post untalked about.
 */
/**
 * A read was heard if its relay finished answering, or sent anything at all: a relay can
 * stream what it holds and be slow with the end-of-stored-events that follows, and what it
 * sent is no less true for that.
 */
const spoke = (read: { events: NostrEvent[]; reach: { answered: string[] } }) =>
  read.reach.answered.length > 0 || read.events.length > 0;

export async function readEngagement(
  posts: NostrEvent[],
  lens: { pov: SearchPov; userPubkey?: string },
): Promise<EngagementRead> {
  const scorer = scorerFor(lens);
  const ids = posts.map((p) => p.id);
  const addresses = posts.map(addressOf).filter((a): a is string => !!a);
  const kinds = [...ENGAGEMENT_KINDS];
  const elsewhere = CONTENT_RELAYS.filter((url) => url !== SEARCH_RELAY);
  const reads = [
    requestAllWithReach([SEARCH_RELAY], { kinds, "#e": ids, limit: OURS_MOST }, ENGAGEMENT_DEADLINE_MS),
    ...(addresses.length
      ? [requestAllWithReach([SEARCH_RELAY], { kinds, "#a": addresses, limit: OURS_MOST }, ENGAGEMENT_DEADLINE_MS)]
      : []),
    ...chunksOf(ids, ENGAGEMENT_CHUNK).map((chunk) =>
      requestAllWithReach(elsewhere, { kinds, "#e": chunk, limit: PUBLIC_MOST }, ENGAGEMENT_DEADLINE_MS),
    ),
    ...chunksOf(addresses, ENGAGEMENT_CHUNK).map((chunk) =>
      requestAllWithReach(elsewhere, { kinds, "#a": chunk, limit: PUBLIC_MOST }, ENGAGEMENT_DEADLINE_MS),
    ),
  ];
  const answers = await Promise.all(reads);
  if (posts.length && !answers.some(spoke)) throw new Error("the relays didn't answer");
  // engagementOf counts each event once, whichever reads it came back in.
  const events = answers.flatMap((a) => a.events);
  const ranks = await ranksBy(await scorer, talkersOf(events));
  return { events, counts: (pubkey) => pubkey === lens.userPubkey || inWebOfTrust(ranks, pubkey) };
}

/** This scorer's assertions about these people from one relay, and the people it wasn't heard on. */
async function cardsFrom(relay: string, taPubkey: string, people: string[], size: number) {
  const events: NostrEvent[] = [];
  const unheard: string[] = [];
  for (const some of chunksOf(chunksOf(people, size), RANKS_AT_ONCE)) {
    const reads = await Promise.all(
      some.map(async (chunk) =>
        requestAllWithReach(
          [relay],
          // One a person: told how many, a relay stops once it has them all.
          await withReadLens({ kinds: [30382], authors: [taPubkey], "#d": chunk, limit: chunk.length }, relay),
          ENGAGEMENT_DEADLINE_MS,
        ),
      ),
    );
    reads.forEach((read, i) => (spoke(read) ? events.push(...read.events) : unheard.push(...some[i])));
  }
  return { events, unheard };
}

/**
 * These people's ranks (0-100, none for whom it hasn't one) by this scorer. Throws where they couldn't
 * be read: none of them, or with `whole` any, since one who wasn't read looks the same as one it doesn't rank.
 *
 * Brainstorm's relay is asked first: it ranks its searches by its copy of these, and has finished
 * in half a second where the scorer's own relay, asked of anyone it doesn't rank, hadn't in fifteen
 * (600 people, probed 2026-12-23). Whom it wasn't heard on, and everyone where it holds nothing of this
 * scorer's, the scorer's own relay is asked about.
 */
async function ranksBy(
  ref: TrustSourceRef | null,
  people: string[],
  { whole = false } = {},
): Promise<Map<string, number>> {
  if (!ref) throw new Error("whose trust counts couldn't be found");
  if (!people.length) return new Map();
  const [held, copy] = await Promise.all([
    requestAllWithReach([SEARCH_RELAY], { kinds: [30382], authors: [ref.taPubkey], limit: 1 }, ENGAGEMENT_DEADLINE_MS),
    cardsFrom(SEARCH_RELAY, ref.taPubkey, people, COPY_CHUNK),
  ]);
  const holds = held.events.length > 0 || copy.events.length > 0;
  const own = await cardsFrom(ref.relay, ref.taPubkey, holds ? copy.unheard : people, RANKS_CHUNK);
  const events = [...copy.events, ...own.events];
  if (own.unheard.length && whole) throw new Error("not everyone's trust could be read. Try again.");
  if (own.unheard.length === people.length) throw new Error("whose trust counts couldn't be read");
  return authorRanksFrom(events, ref.taPubkey, people);
}

/** These people's ranks, 0-100, through the perspective searched through: whom it doesn't rank is absent. Throws where any went unread. */
export const readRanks = async (
  people: string[],
  lens: { pov: SearchPov; userPubkey?: string },
): Promise<Map<string, number>> => ranksBy(await scorerFor(lens), people, { whole: true });
