/** The typeahead's asks: people and products, a stream turned into one answer. */
import { capMap } from "@/lib/boundedMap";
import type { SearchResult } from "@/lib/profileSearch";
import { typeaheadWords } from "@/lib/searchSyntax";
import { isListed, parseListing } from "@/lib/listing";
import { familyOf } from "@/lib/listingVariants";
import type { SearchHandle, SearchHit, SearchParams } from "./types";
import { searchStream } from "./stream";

interface SuggestOptions {
  limit?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Asked on the side socket, never in front of the page's own search (services/search/sideSocket). */
  beside?: boolean;
}

/**
 * What the relay answered, so a word typed again, or back to with Backspace, shows at once. Only
 * finished answers that found someone, and by who is looking: a perspective's people are its own.
 */
const answered = new Map<string, { hits: SearchHit[]; at: number }>();
const ANSWER_MS = 5 * 60_000;
const MAX_ANSWERS = 100;
/** How many an ask is for, unless it says. */
const SUGGESTIONS = 10;

/** Test seam: forget the answers. */
export const __resetSuggestions = () => answered.clear();

const answerKey = (
  query: string,
  { tab, pov, userPubkey }: Pick<SearchParams, "pov" | "userPubkey" | "tab">,
  limit: number,
) => [tab, pov, userPubkey ?? "", limit, query.trim().replace(/\s+/g, " ")].join("\u0000");
const heldAnswer = (key: string): SearchHit[] | undefined => {
  const held = answered.get(key);
  return held && Date.now() - held.at < ANSWER_MS ? held.hits : undefined;
};

/** Whether `suggestProfileHits` would answer these words from memory: nothing to wait out a pause in typing for. */
export const suggestionsHeld = (query: string, params: Pick<SearchParams, "pov" | "userPubkey">): boolean =>
  !!heldAnswer(answerKey(query, { ...params, tab: "people" }, SUGGESTIONS));

/**
 * Cheap kind-0 typeahead: resolves at EOSE or the deadline with whatever
 * arrived — never rejects (a silent suggest beats a broken one).
 */
export function suggestProfiles(
  query: string,
  params: Pick<SearchParams, "pov" | "userPubkey">,
  opts?: SuggestOptions,
): Promise<SearchResult[]> {
  return suggestProfileHits(query, params, opts).then((hits) =>
    hits.map((hit) => hit.author).filter((author): author is SearchResult => !!author),
  );
}

/**
 * The same suggestions, as the hits they arrived as.
 *
 * The typeahead shows people; the People section then shows the same people,
 * asked the same way. Keeping the events means a submit can seed that section
 * with what is already on screen instead of asking for it again.
 */
export function suggestProfileHits(
  query: string,
  params: Pick<SearchParams, "pov" | "userPubkey">,
  opts?: SuggestOptions,
): Promise<SearchHit[]> {
  return collectHits(query, { ...params, tab: "people" }, opts, (hit) => (hit.author ? hit.event.pubkey : null));
}

/**
 * Product titles in the typeahead — "Satoshi Smiley T-shirt", straight to
 * the listing. Only listings for sale now, only titles with a word that
 * starts with each typed word, one row per product (a seller's same-title copies count
 * once). A query with no plain words asks nothing.
 */
export function suggestListings(
  query: string,
  params: Pick<SearchParams, "pov" | "userPubkey">,
  opts?: SuggestOptions,
): Promise<SearchHit[]> {
  const words = (typeaheadWords(query) ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return Promise.resolve([]);
  return collectHits(query, { ...params, tab: "shop" }, { limit: 3, ...opts }, (hit) => {
    const l = parseListing(hit.event);
    if (!l || !isListed(l)) return null;
    const title = l.title.toLowerCase();
    // A typed word names a title word from its start: "hon" is "Honey", not "Phone".
    const titleWords = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (!words.every((w) => titleWords.some((t) => t.startsWith(w)))) return null;
    // One product is one: its sizes share the family their seller declared.
    return familyOf(l) ?? `${hit.event.pubkey}|${title.replace(/\s+/g, " ").trim()}`;
  });
}

/**
 * A stream turned into one answer: the first hit per key, in arrival order,
 * resolved at EOSE or the deadline with whatever arrived — never rejects (a
 * silent suggest beats a broken one). `keyOf` says which hits count and
 * which are the same one.
 */
function collectHits(
  query: string,
  params: Pick<SearchParams, "pov" | "userPubkey" | "tab">,
  opts: SuggestOptions | undefined,
  keyOf: (hit: SearchHit) => string | null,
): Promise<SearchHit[]> {
  const limit = opts?.limit ?? SUGGESTIONS;
  const timeoutMs = opts?.timeoutMs ?? 4000;
  const signal = opts?.signal;
  if (signal?.aborted) return Promise.resolve([]);
  const key = answerKey(query, params, limit);
  const held = heldAnswer(key);
  if (held) return Promise.resolve(held);
  return new Promise((resolve) => {
    const seen = new Map<string, SearchHit>();
    // Declared before the stream opens. A stream that answers synchronously — an unconfigured
    // relay emits its error on the spot — calls `finish` while these are still being
    // assigned, and a `const` would be in its dead zone (a ReferenceError, not a result).
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: SearchHandle | undefined;
    let done = false;
    function finish() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", finish);
      cancel?.();
      resolve([...seen.values()].slice(0, limit));
    }
    cancel = searchStream(
      query,
      { tab: params.tab, pov: params.pov, userPubkey: params.userPubkey, limit, beside: opts?.beside },
      (snapshot) => {
        for (const hit of snapshot.hits) {
          const key = keyOf(hit);
          if (key !== null && !seen.has(key)) seen.set(key, hit);
        }
        if (snapshot.eose && !snapshot.error && seen.size > 0) {
          answered.delete(key);
          answered.set(key, { hits: [...seen.values()].slice(0, limit), at: Date.now() });
          capMap(answered, MAX_ANSWERS);
        }
        if (snapshot.eose || snapshot.error) finish();
      },
    );
    if (done) {
      cancel();
      return;
    }
    timer = setTimeout(finish, timeoutMs);
    signal?.addEventListener("abort", finish, { once: true });
  });
}
