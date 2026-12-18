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
import { ENGAGEMENT_KINDS } from "@/lib/assistant/search/trending";
import { nameOf, resultName, type NamedProfile } from "@/lib/displayName";
import { CONTENT_RELAYS } from "@/lib/relays";
import { fetchEventsByFilter, fetchProfileMap } from "@/services/nostr";
import { accountManager } from "@/accounts";
import { getMetadata, type BrainstormAccount } from "@/accounts/metadata";
import { getActivePerspective } from "@/hooks/useActivePerspective";
import { searchStream, type SearchHit, type SearchPov, type SearchTab } from "@/services/search";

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
  }: { tab: SearchTab; pov: SearchPov; userPubkey?: string; limit: number; since?: number },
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
    const handle = searchStream(query, { tab, pov, userPubkey, limit, since }, (snapshot) => {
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
  const since = ask.hours ? Math.floor(Date.now() / 1000) - ask.hours * 3600 : undefined;
  const { hits, more } = await streamToEnd(ask.query, { tab: ask.tab, limit: ask.limit, since, ...lens });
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

/** How long the talk about a trending search's posts may take to read. */
export const ENGAGEMENT_DEADLINE_MS = 8000;

/**
 * Posts asked about in one filter. A public relay answers a filter with 500 events at most, which
 * 500 posts' talk passes (probed 2026-12-18: 500 from each of three, 1,104 on Brainstorm's), so
 * they are asked a hundred at a time.
 */
const ENGAGEMENT_CHUNK = 100;

/**
 * The replies, reposts, reactions and zaps about these posts, from anyone: Brainstorm's relay (the
 * whole corpus, unranked: lib/relayPool adds its token) and the public relays that carry notes,
 * which hold talk it may not. A relay that doesn't answer adds nothing; none answering is none.
 */
export async function readEngagement(posts: NostrEvent[]): Promise<NostrEvent[]> {
  const ids = posts.map((p) => p.id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ENGAGEMENT_CHUNK) chunks.push(ids.slice(i, i + ENGAGEMENT_CHUNK));
  const read = await Promise.all(
    chunks.map((chunk) =>
      fetchEventsByFilter(
        { kinds: ENGAGEMENT_KINDS, "#e": chunk, limit: 2000 },
        CONTENT_RELAYS,
        ENGAGEMENT_DEADLINE_MS,
      ),
    ),
  );
  // engagementOf counts each event once, whichever chunks it came back in.
  return read.flat();
}
