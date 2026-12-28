import { useEffect, useMemo } from "react";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { useStoreReplaceable } from "@/hooks/useStoreReplaceable";
import { fetchEventsByAuthors } from "@/services/nostr";
import { accountKey } from "@/lib/accountStorage";
import { compactKey } from "@/lib/askOnce";
import { CONTENT_RELAYS } from "@/lib/relays";
import { fetchContactList, getFollowedPubkeys } from "@/services/socialActions";
import { type NostrEvent } from "applesauce-core/helpers";
import { isBookIndex, publicationSections, PUBLICATION_INDEX_KIND } from "@/lib/publication";

/**
 * Long-form articles from the observer's EXTENDED network — people they don't
 * follow yet, but whom their own follows vouch for.
 *
 * This is the discovery angle no other Nostr client can build: every reader app
 * can show you your own follows, but only a trust graph can tell you who's worth
 * reading one hop further out. It also feeds the product loop — discover a good
 * author, follow them, the graph sharpens.
 *
 * Authors come from REAL kind-3 contact lists: the observer's follows, then the
 * follows of those follows. An earlier cut sourced them from `/networkAlerts`,
 * which returns FLAGGED accounts — so this card was quietly recommending the
 * writing of people the network had REPORTED, drawn from a pool the moderation
 * endpoint capped at 100. Content discovery must never inherit a moderation
 * query's population (the dashboard thread module was fixed for the same reason).
 *
 * A candidate's trust signal is its CO-FOLLOW COUNT — how many of the observer's
 * own follows follow them. That's both the ranking input and literally what the
 * card's "Followed by N accounts you trust" line claims, so the two can't drift.
 */

/** Long-form articles, and books (NKBIP-01 publications — the book, never its parts). */
const ARTICLE_KINDS = [30023, PUBLICATION_INDEX_KIND];
const DAY = 24 * 60 * 60;
/** Primary recency window. Long-form is low-frequency, so this is generous. */
const FRESH_WINDOW_DAYS = 90;
/**
 * How far back anything is taken from. Deliberately modest: a year-old post is not
 * "reading from your network", it's archaeology. Better to show two fresh items than
 * four stale ones, so the card is allowed to come back short.
 */
const FALLBACK_WINDOW_DAYS = 180;
/** With this many pieces inside the fresh window, the older ones aren't shown at all. */
const FRESH_ENOUGH = 8;
/** Per relay, the newest first. */
const ASK_LIMIT = 200;
/** One article per author — otherwise a single prolific writer takes every slot. */
const MAX_PER_AUTHOR = 1;
/**
 * How many of the observer's follows we read contact lists for. Each kind-3 can
 * carry hundreds of tags, so this bounds the payload while still producing a
 * two-hop set in the thousands — orders of magnitude more candidates than the 100
 * the moderation endpoint returned.
 */
const SAMPLE_FOLLOWS = 60;
/** Candidate authors to actually query articles for, best-vouched first. */
const MAX_AUTHORS = 400;
/**
 * Recency half-life for ranking. At 30 days an item keeps half the recency
 * credit of a same-day post, at 60 days a quarter — so age tells against a piece
 * gradually instead of via a cliff at the window edge.
 */
const RECENCY_HALF_LIFE_DAYS = 30;
/**
 * Anything inside the fresh window outranks everything from the widened window,
 * full stop. The widened set exists to FILL LEFTOVER SLOTS on small networks, not
 * to compete with current writing — a 4-month-old post should never displace a
 * 3-week-old one just because its author has more trusted followers.
 *
 * Deliberately larger than the maximum base score (45 + 35 + 20 = 100) so the
 * separation is arithmetic, not probabilistic: no combination of trust, recency
 * and substance can lift a stale item above a fresh one.
 */
const FRESH_TIER_BONUS = 1000;

/**
 * Kind 30023 is "long-form", but plenty of clients use it as generic addressable
 * storage — PGP keys (`profile.asc`, `shinohai.asc`), config dumps, scratch
 * files. Those have a title and pass every structural check while being useless
 * to a reader, so filter on what an actual article looks like.
 */
function looksLikeArticle(title: string, summary: string, content: string): boolean {
  const t = title.trim();
  if (!t) return false;
  // Filenames masquerading as titles.
  if (/\.(asc|txt|md|json|pgp|sig|key|pub)$/i.test(t)) return false;
  // PGP/key material in the body.
  if (/-----BEGIN [A-Z ]*(PGP|PUBLIC KEY|PRIVATE KEY)/.test(content)) return false;
  // A single word with no spaces is nearly always a slug/handle, not a headline.
  if (!/\s/.test(t) && t.length < 25) return false;
  // Require enough body to be worth opening.
  return summary.trim().length + content.trim().length >= 400;
}

/**
 * Whether an event is a piece to read. A book has no text of its own: it
 * qualifies by being a book (not one of its parts), with a title and
 * something in it.
 */
function qualifies(e: NostrEvent): boolean {
  const title = tagVal(e, "title") ?? "";
  return e.kind === PUBLICATION_INDEX_KIND
    ? isBookIndex(e) && !!title.trim() && publicationSections(e).length > 0
    : looksLikeArticle(title, tagVal(e, "summary") ?? "", e.content ?? "");
}

/** An extended-network author, with the trust context for "why am I seeing this". */
/**
 * The fetch windows, from a clock rounded down to the hour: the ask key holds
 * `freshSince`, and a key taken from `Date.now()` per mount was a new key — so
 * the heaviest read in the app, sent again — every time the page remounted.
 * An hour moves a 90-day window by nothing anyone could see.
 */
export function articleWindows(nowMs: number): { freshSince: number; widerSince: number } {
  const hour = 60 * 60;
  const now = Math.floor(nowMs / 1000 / hour) * hour;
  return { freshSince: now - FRESH_WINDOW_DAYS * DAY, widerSince: now - FALLBACK_WINDOW_DAYS * DAY };
}

export interface ArticleAuthor {
  pubkey: string;
  /** How many of the observer's OWN follows follow this author. */
  trustedFollowerCount: number;
  /** 2 by construction — these are follows-of-follows the observer doesn't follow. */
  hops: number;
}

export interface NetworkArticle {
  event: NostrEvent;
  author: ArticleAuthor;
}

/**
 * The finished author list, kept on the device per account: some 30 KB that stands
 * for 60 follow lists (2.4 MB for one account measured). While it is held, the
 * articles are asked for at once, on a reload as on a return to the page.
 */
interface HeldAuthors {
  /** Whose lists it was tallied from (a digest of the sample). */
  of: string;
  /** How many of those lists had answered. */
  lists: number;
  at: number;
  /** Pubkey and co-follow count, best vouched first. */
  authors: [string, number][];
}
/** Follow lists move slowly: a day passes before all 60 are read again. */
const AUTHORS_FRESH_MS = DAY * 1000;

function heldAuthors(observer: string): HeldAuthors | null {
  try {
    const held = JSON.parse(localStorage.getItem(accountKey("brainstorm_article_authors", observer)) ?? "null");
    return Array.isArray(held?.authors) && held.authors.length ? (held as HeldAuthors) : null;
  } catch {
    return null;
  }
}

function holdAuthors(observer: string, held: HeldAuthors): void {
  try {
    localStorage.setItem(accountKey("brainstorm_article_authors", observer), JSON.stringify(held));
  } catch {
    // No room: tallied again next time.
  }
}

function tagVal(e: NostrEvent, name: string): string | undefined {
  return (e.tags ?? []).find((t: string[]) => t[0] === name)?.[1];
}

/**
 * How much this reads like a piece someone put work into — 0..1.
 *
 * `looksLikeArticle` is only a floor (does it qualify at all); this ranks what's
 * above it. Kept as a RANKING term rather than a stricter gate on purpose: raising
 * the floor would empty the card on smaller networks, whereas scoring just pushes
 * thin posts down when there's something better to show.
 */
function substanceScore(e: NostrEvent): number {
  const summary = (tagVal(e, "summary") ?? "").trim();
  const body = (e.content ?? "").trim();
  const title = (tagVal(e, "title") ?? "").trim();

  // Saturating length: 400 chars is the qualifying floor, ~6k reads as a full
  // essay. Past that, more words are not more value. A book's depth is its
  // contents: a dozen sections is a full one.
  const depth =
    e.kind === PUBLICATION_INDEX_KIND
      ? Math.min(1, publicationSections(e).length / 12)
      : Math.min(1, Math.max(0, (summary.length + body.length - 400) / 5600));
  // A written summary is the clearest signal of an author who is publishing, not
  // dumping — it's optional, so nobody fills it in by accident.
  const hasSummary = summary.length >= 40 ? 1 : 0;
  const hasImage = tagVal(e, "image") ? 1 : 0;
  // "sewing machines" vs "A Crítica da Contraeconomia Pura": a real headline
  // generally runs three-plus words and gets capitalised.
  const words = title.split(/\s+/).filter(Boolean).length;
  const titled = (words >= 3 ? 0.6 : 0) + (/^[A-Z\p{Lu}]/u.test(title) ? 0.4 : 0);

  return 0.45 * depth + 0.2 * hasSummary + 0.1 * hasImage + 0.25 * titled;
}

/**
 * Composite rank: trust · recency · substance, with fresh-window items tiered
 * above widened ones. Ordering used to be pure `created_at`, so the graph — the
 * one signal no other client has — had no say in what actually surfaced.
 */
function rankArticle(e: NostrEvent, author: ArticleAuthor, nowSec: number, freshSince: number): number {
  const ageDays = Math.max(0, (nowSec - (e.created_at ?? nowSec)) / 86400);
  const recency = Math.pow(0.5, ageDays / RECENCY_HALF_LIFE_DAYS);

  // Log-scaled: 40 co-followers vs 32 is noise, 40 vs 2 is not. Raw counts would
  // let the single most-followed author own the card forever.
  const co = Math.max(0, author.trustedFollowerCount);
  const trust = Math.min(1, Math.log10(1 + co) / Math.log10(1 + 50));

  const tier = (e.created_at ?? 0) >= freshSince ? FRESH_TIER_BONUS : 0;
  return tier + 45 * trust + 35 * recency + 20 * substanceScore(e);
}

/**
 * "trending" — the composite rank (trust · recency · substance), i.e. what your
 * network vouches for most. "new" — plain reverse-chronological, for readers who
 * want the front of the queue rather than a judgement about quality.
 */
export type ArticleSort = "trending" | "new";

export function useNetworkArticles(observer: string, opts?: { enabled?: boolean; sort?: ArticleSort }) {
  const enabled = opts?.enabled !== false && !!observer;
  const sort = opts?.sort ?? "trending";

  // Two-hop author set, built from real contact lists. One REQ for the sampled
  // follows' kind-3 events rather than N round-trips.
  const mine = useStoreReplaceable(3, enabled ? observer : null, () => fetchContactList(observer));
  const myFollows = useMemo(() => getFollowedPubkeys((mine.event as never) ?? null), [mine.event]);
  const sample = useMemo(() => Array.from(myFollows).slice(0, SAMPLE_FOLLOWS), [myFollows]);
  const sampleKey = sample.join(",");
  const listsFilter = useMemo(() => [{ kinds: [3], authors: sample }], [sampleKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const sampleId = useMemo(() => compactKey(sampleKey), [sampleKey]);
  const held = useMemo(() => (enabled ? heldAuthors(observer) : null), [enabled, observer]);
  const heldIsFresh = !!held && held.of === sampleId && Date.now() - held.at < AUTHORS_FRESH_MS;
  const lists = useStoreEvents(
    enabled && sample.length && !heldIsFresh ? `network-article-authors:${sampleKey}` : null,
    sample.length && !heldIsFresh ? listsFilter : null,
    // Routed per author rather than blasted at a fixed set — see
    // `fetchEventsByAuthors`. The candidate pool is only as wide as the
    // contact lists we actually reach.
    () => fetchEventsByAuthors(sample, { kinds: [3] }, { fallback: CONTENT_RELAYS, timeoutMs: 8000 }),
    { minMs: 10 * 60_000 },
  );

  const tally = useMemo<HeldAuthors | null>(() => {
    // Tallied once the lists are in: a tally per arriving list would re-key the articles ask each time.
    if (!lists.settled) return null;
    // Co-follow tally across my follows' follows.
    const co = new Map<string, number>();
    for (const list of lists.events) {
      for (const pk of getFollowedPubkeys(list as never)) {
        // "Beyond who you follow" — drop myself and anyone I already follow.
        if (pk === observer || myFollows.has(pk)) continue;
        co.set(pk, (co.get(pk) ?? 0) + 1);
      }
    }
    const authors = Array.from(co.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_AUTHORS);
    // A bad connection: most lists never came. The list held says more than this one.
    if (held && lists.events.length < Math.min(held.lists, sample.length) / 2) return null;
    return { of: sampleId, lists: lists.events.length, at: Date.now(), authors };
    // Not on `myFollows`: someone followed since is taken off below, and doesn't send the whole ask again.
  }, [lists.settled, observer, sampleId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (tally?.authors.length) holdAuthors(observer, tally);
  }, [tally, observer]);

  // The list held at mount stands for the visit and the new one is for the next:
  // swapping them under the reader would send the articles ask a second time.
  // Unless it is from when they followed hardly anyone.
  const outgrown = !!held && !!tally && tally.lists > held.lists * 2;
  const pool = held && !outgrown ? held : tally;
  const authors = useMemo<ArticleAuthor[]>(
    () => (pool?.authors ?? []).map(([pubkey, trustedFollowerCount]) => ({ pubkey, trustedFollowerCount, hops: 2 })),
    [pool],
  );
  const authorKeys = useMemo(() => authors.map((a) => a.pubkey), [authors]);
  const byPubkey = useMemo(() => new Map(authors.map((a) => [a.pubkey, a])), [authors]);

  const authorsKey = authorKeys.join(",");
  // Fixed per author set, and per hour across mounts: windows recomputed every
  // render would be a new filter, and a new REQ, each time (articleWindows).
  const windows = useMemo(() => articleWindows(Date.now()), [authorsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const articlesFilter = useMemo(
    () => ({ kinds: ARTICLE_KINDS, authors: authorKeys, since: windows.widerSince }),
    [authorsKey, windows], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const articlesQuery = useStoreEvents(
    enabled && authorKeys.length ? `network-articles:${windows.freshSince}:${authorsKey}` : null,
    enabled && authorKeys.length ? [articlesFilter] : null,
    // Constrain the FETCH by recency — sorting newest-first over a stale set still
    // yields stale content, which is exactly how 18-month-old posts got through. Both
    // windows in one ask, newest first: the older pieces are only shown when the fresh
    // window comes back thin (below), and a second ask for them cost a small network
    // another round trip to every relay.
    // Up to 400 authors. Sent as one filter to a fixed relay set this was the
    // worst case in the app: every relay received all 400 names and answered
    // for the few it carried. Routed, each connection is asked only about its
    // own authors — and the authors nobody indexed are actually reachable.
    () =>
      fetchEventsByAuthors(
        authorKeys,
        { kinds: ARTICLE_KINDS, since: windows.widerSince, limit: ASK_LIMIT },
        { fallback: CONTENT_RELAYS },
      ),
  );

  const articles = useMemo<NetworkArticle[]>(() => {
    const events = articlesQuery.events;
    const freshSince = windows.freshSince;
    const nowSec = Math.floor(Date.now() / 1000);

    // Long-form is addressable: the same article re-published keeps its `d` tag,
    // so collapse to the newest per (author, d) or duplicates stack up.
    const newest = new Map<string, NostrEvent>();
    const fresh = (e: NostrEvent) => (e.created_at ?? 0) >= freshSince;
    for (const e of events) {
      if (!qualifies(e)) continue;
      const key = `${e.pubkey}:${tagVal(e, "d") ?? e.id}`;
      const prev = newest.get(key);
      if (!prev || (e.created_at ?? 0) > (prev.created_at ?? 0)) newest.set(key, e);
    }

    // Best-first by composite rank (was newest-first, which ignored trust and
    // substance entirely), then cap per author so one prolific writer can't take
    // every slot. Resolve the author FIRST — ranking reads its trust fields, so an
    // event whose author fell out of the pool must be dropped before it's scored.
    const perAuthor = new Map<string, number>();
    const out: NetworkArticle[] = [];
    const vouched = Array.from(newest.values()).flatMap((event) => {
      const author = myFollows.has(event.pubkey) ? undefined : byPubkey.get(event.pubkey);
      return author ? [{ event, author, rank: rankArticle(event, author, nowSec, freshSince) }] : [];
    });
    const enough = vouched.filter((a) => fresh(a.event)).length >= FRESH_ENOUGH;
    const ranked = vouched
      .filter((a) => !enough || fresh(a.event))
      .sort((a, b) => (sort === "new" ? (b.event.created_at ?? 0) - (a.event.created_at ?? 0) : b.rank - a.rank));
    for (const { event, author } of ranked) {
      const used = perAuthor.get(event.pubkey) ?? 0;
      if (used >= MAX_PER_AUTHOR) continue;
      perAuthor.set(event.pubkey, used + 1);
      out.push({ event, author });
    }
    return out;
  }, [articlesQuery.events, windows, byPubkey, myFollows, sort]);

  return {
    articles,
    // Loading while we're still resolving authors OR fetching their articles.
    // The authors are tallied only once every list has answered (`settled`), so
    // lists still arriving are still loading: `lists.loading` goes false at the
    // first one in hand, and a surface holding its place on this would let go
    // seconds before the articles land.
    // An author list held from before is no wait at all.
    isLoading:
      (mine.loading && !authorKeys.length) ||
      (enabled && sample.length > 0 && !heldIsFresh && !lists.settled && !authorKeys.length) ||
      (authorKeys.length > 0 && articlesQuery.loading),
    isError: false,
    hasAuthors: authorKeys.length > 0,
  };
}
