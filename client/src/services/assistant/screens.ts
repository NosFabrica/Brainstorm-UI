/**
 * The browser's side of the chat's screens (lib/assistant/screens): runs a program in its sandbox
 * (./screenFrame) and answers the reads it asks for, and nothing else. What a program can't do is
 * held here and not in what its writer is told:
 *
 * - it names a read, never a relay, and gets public events: no private message kinds, no signing,
 *   no publishing, and nothing of the account's but its follows;
 * - what it offers doing to a list is a name, and the button, the card and the signing are the app's
 *   (docs/adr/0017);
 * - each read is checked and capped, and so is how many a run makes, since the search relay is
 *   everyone's;
 * - the posts it shows are events this run read (their signatures checked on the way into the
 *   store), by id: it can't show words of its own as someone's post.
 */
import type { Filter, NostrEvent } from "nostr-tools";
import { SEARCH_TABS, type SearchAsk, type SearchTabName } from "@/lib/assistant/search/search";
import { engagementOf, talkOf } from "@/lib/assistant/search/trending";
import { lineIn, sourceOf, type ControlValues } from "@/lib/assistant/screens/program";
import { blocksOf, controlsOf, peopleOf, postIdsOf, type ScreenRun } from "@/lib/assistant/screens/view";
import { ACTS_ON } from "@/lib/assistant/actions/allowed";
import { askAnswer } from "@/lib/askOnce";
import { nameOf } from "@/lib/displayName";
import { analyzeNote } from "@/lib/noteRefs";
import { inTurn } from "@/lib/inTurn";
import { CONTENT_RELAYS } from "@/lib/relays";
import { requestAllWithReach } from "@/lib/relayRequest";
import { dedupeRelays, planOutboxReads } from "@/lib/relayRouting";
import { requestAllWithReach as requestAllPerRelay } from "@/lib/requestAllWithReach";
import { fetchProfileMap } from "@/services/nostr";
import { followsOf } from "./feed";
import { readEngagement, readRanks, runAssistantSearch, searchPovNow } from "./search";
import { runInFrame } from "./screenFrame";

/** Reads a run may make, and how many of them at once: relays answer a socket's asks one after another. */
export const READS_MOST = 40;
const AT_ONCE = 4;
const EVENTS_MOST = 1000;
const EVENTS_DEFAULT = 300;
const SEARCH_MOST = 500;
const SEARCH_DEFAULT = 100;
const HOURS_MOST = 24 * 90;
const PEOPLE_MOST = 10_000;
const VALUES_MOST = 1000;
/** Authors in one ask of a relay: whom a person follows can be more, and is asked in parts. */
const AUTHORS_CHUNK = 1000;
const POSTS_MOST = 500;
const EVENTS_TIMEOUT_MS = 10_000;
/** The same read again within this is the same answer: a program put right and run again asks no relay twice. */
const READ_WINDOW = { minMs: 60_000 };

/** How far ahead of ours a clock may be. */
const AHEAD_S = 600;

const HEX64 = /^[0-9a-f]{64}$/;
/** Sealed messages and what carries them (NIP-04, NIP-17, NIP-59): nothing a screen could read, or should ask about. */
const PRIVATE_KINDS = new Set([4, 13, 14, 15, 1059, 1060, 21059]);

const keysIn = (value: unknown, most: number, what: string): string[] => {
  if (!Array.isArray(value)) throw new Error(`${what} takes a list. Await what you pass it.`);
  const keys = [...new Set(value.filter((v): v is string => typeof v === "string" && HEX64.test(v)))];
  if (keys.length > most) throw new Error(`${what} takes ${most} at most, and was given ${keys.length}.`);
  return keys;
};
const whole = (value: unknown, or: number, most: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(most, Math.max(1, Math.round(value))) : or;

/** A program's filter, as it may be asked of the relays. Throws in words its writer can act on. */
export function filterOf(input: unknown): Filter {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("nostr.events takes one filter: { kinds, authors, since, limit }.");
  const raw = input as Record<string, unknown>;
  const filter: Record<string, unknown> = { limit: whole(raw.limit, EVENTS_DEFAULT, EVENTS_MOST) };
  for (const [name, said] of Object.entries(raw)) {
    if (name === "limit" || said === undefined) continue;
    let value = said;
    if (name === "since" || name === "until") {
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} is a time in seconds.`);
      filter[name] = Math.floor(value);
      continue;
    }
    if (name !== "kinds" && name !== "ids" && name !== "authors" && !/^#[a-zA-Z]$/.test(name))
      throw new Error(`A filter has no "${name}" here. For words, use nostr.search.`);
    // One where a list goes is a list of one.
    if (typeof value === "string" || typeof value === "number") value = [value];
    if (!Array.isArray(value)) throw new Error(`${name} is a list.`);
    const most = name === "authors" ? PEOPLE_MOST : VALUES_MOST;
    if (value.length > most) throw new Error(`${name} takes ${most} at most.`);
    if (name === "kinds") {
      if (!value.every((k) => Number.isInteger(k) && k >= 0)) throw new Error("kinds are whole numbers.");
      if (value.some((k) => PRIVATE_KINDS.has(k as number))) throw new Error("Private messages can't be read here.");
      filter.kinds = value;
    } else if (name === "ids" || name === "authors") filter[name] = keysIn(value, most, name);
    else filter[name] = value.filter((v) => typeof v === "string");
  }
  const narrows = (value: unknown) => Array.isArray(value) && value.length > 0;
  // A filter by nobody, or by no id, asks for nothing: a relay may read the empty list as anything at all.
  if (Object.values(filter).some((v) => Array.isArray(v) && !v.length)) return { ...filter, limit: 0 } as Filter;
  // By author, id or tag, kinds could be left out, and private ones come with the rest.
  if (!narrows(filter.kinds) && !narrows(filter.ids)) throw new Error("Give kinds: which kinds of event to read.");
  return filter as Filter;
}

/** An event as a program reads it: less its signature, and with whether it answers another and its hashtags. */
const given = ({ id, pubkey, created_at, kind, tags, content }: NostrEvent) => ({
  id,
  pubkey,
  created_at,
  kind,
  tags,
  content,
  isReply: kind === 1111 || (kind === 1 && analyzeNote({ id, pubkey, created_at, kind, tags, content }).isReply),
  topics: [...new Set(tags.filter((t) => t[0] === "t" && t[1]).map((t) => t[1].toLowerCase()))],
});

/** How many parts of its time a spread search is taken from, and its hours where none are given. */
const SPREAD_PARTS = 6;
const SPREAD_HOURS = 24;
/**
 * A search in parts, each the newest of its own stretch of the hours asked for. The most trusted
 * authors' posts fill a page by trust, and the last half hour's fill one by time (500 of each, probed
 * 2026-12-23): a ranking of what is rising needs neither, but some of every hour, whoever wrote it.
 */
function spreadOver(ask: SearchAsk): SearchAsk[] {
  const each = (ask.hours ?? SPREAD_HOURS) / SPREAD_PARTS;
  return Array.from({ length: SPREAD_PARTS }, (_, i) => ({
    ...ask,
    limit: Math.ceil(ask.limit / SPREAD_PARTS),
    hours: each * (i + 1),
    endHours: each * i,
  }));
}

/** What counts as having posted: posts, replies, reposts, pictures, videos, polls, comments, voice, articles. */
const POSTED_KINDS = [1, 6, 16, 20, 21, 22, 1068, 1111, 1222, 1244, 30023];
const QUIET_PEOPLE_MOST = 2000;
const QUIET_DAYS = { or: 365, most: 730 };
/** Rounds of asking after those not heard of yet: each finds whoever posts most among the rest. */
const QUIET_ROUNDS = 12;
const OWN_TIMEOUT_MS = 8000;

/** Asks for these at their own relays, `take`s what comes, and says of whom one of those relays gave its whole answer. */
async function atTheirOwn(
  people: string[],
  since: number,
  last: ReadonlyMap<string, number>,
  take: (events: NostrEvent[]) => void,
): Promise<Set<string>> {
  const heard = new Set<string>();
  if (!people.length) return heard;
  const plan = await planOutboxReads(people, CONTENT_RELAYS);
  // By the relay's one spelling, whom it is asked about.
  const on = new Map<string, string[]>();
  for (const [relay, users] of Object.entries(plan.outboxes)) {
    const at = dedupeRelays([relay])[0];
    if (at) on.set(at, [...new Set([...(on.get(at) ?? []), ...users.map((u) => u.pubkey)])]);
  }
  for (let round = 0; on.size && round < QUIET_ROUNDS; round++) {
    const filterAt = (relay: string): Filter => ({
      kinds: POSTED_KINDS,
      authors: on.get(relay) ?? [],
      since,
      limit: EVENTS_MOST,
    });
    const { events, complete } = await requestAllPerRelay([...on.keys()], filterAt, OWN_TIMEOUT_MS);
    take(events);
    for (const relay of complete) {
      on.get(relay)?.forEach((pk) => heard.add(pk));
      on.delete(relay);
    }
    // A full page hides whoever posts less: asked again, less those now found. One that gave nothing isn't.
    let fewer = false;
    for (const [relay, authors] of on) {
      const still = authors.filter((pk) => !last.has(pk));
      if (still.length === authors.length || !still.length) on.delete(relay);
      else {
        on.set(relay, still);
        fewer = true;
      }
    }
    if (!fewer) break;
  }
  return heard;
}

/**
 * When each of these last posted since then. The newest page of many people's posts is a few of
 * them, so those found are taken out and the rest asked for again until a page comes back empty.
 * Whoever is left is asked for at their own relays: "gone quiet" is what a person may unfollow for,
 * and posting only at home isn't that. Someone none of whose relays gave a whole answer is "unknown",
 * not missing. Throws where nothing could be told.
 */
async function lastPostsOf(people: string[], since: number): Promise<[string, number | "unknown"][]> {
  const last = new Map<string, number>();
  const asked = new Set(people);
  const latest = Date.now() / 1000 + AHEAD_S;
  const take = (events: NostrEvent[]) => {
    for (const e of events)
      // A relay may hand over what it wasn't asked for.
      if (asked.has(e.pubkey) && e.created_at <= latest)
        last.set(e.pubkey, Math.max(last.get(e.pubkey) ?? 0, e.created_at));
  };
  const chunks: string[][] = [];
  for (let i = 0; i < people.length; i += AUTHORS_CHUNK) chunks.push(people.slice(i, i + AUTHORS_CHUNK));
  await Promise.all(
    chunks.map(async (chunk) => {
      let left = chunk;
      for (let round = 0; left.length; round++) {
        if (round === QUIET_ROUNDS) throw new Error("that is too many to tell. Try fewer people, or fewer days.");
        const filter = { kinds: POSTED_KINDS, authors: left, since, limit: EVENTS_MOST };
        const { events, reach } = await requestAllWithReach(CONTENT_RELAYS, filter, EVENTS_TIMEOUT_MS);
        if (!events.length && !reach.answered.length) throw new Error("the relays didn't answer. Try again.");
        take(events);
        const still = left.filter((pk) => !last.has(pk));
        if (still.length === left.length) break;
        left = still;
      }
    }),
  );
  const quiet = people.filter((pk) => !last.has(pk));
  const heard = await atTheirOwn(quiet, since, last, take);
  return people.flatMap((pk): [string, number | "unknown"][] => {
    const at = last.get(pk);
    return at !== undefined ? [[pk, at]] : heard.has(pk) ? [] : [[pk, "unknown"]];
  });
}

/** The filter in parts, where it names more authors than go in one: each with the whole limit, so its newest are in it. */
function byAuthors(filter: Filter): Filter[] {
  const authors = filter.authors ?? [];
  if (authors.length <= AUTHORS_CHUNK) return [filter];
  const parts: Filter[] = [];
  for (let i = 0; i < authors.length; i += AUTHORS_CHUNK)
    parts.push({ ...filter, authors: authors.slice(i, i + AUTHORS_CHUNK) });
  return parts;
}

/** The reads one run may make, by the name a program calls each by. `held` keeps the events it was given. */
export function readsFor(me: string, held: Map<string, NostrEvent>) {
  const lens = { pov: searchPovNow(), userPubkey: me };
  const once = async <T>(name: string, about: unknown, read: () => Promise<T>): Promise<T> => {
    const answer = await askAnswer(`screen:${name}:${me}:${lens.pov}:${JSON.stringify(about)}`, READ_WINDOW, read);
    if (answer === undefined) throw new Error(`nostr.${name}: the relays didn't answer. Try again.`);
    return answer;
  };
  const keep = (events: NostrEvent[]) => {
    // One dated ahead of now would sit first in anything new or hot for as long as it says.
    const latest = Date.now() / 1000 + AHEAD_S;
    const open = events.filter((e) => !PRIVATE_KINDS.has(e.kind) && e.created_at <= latest);
    for (const event of open) held.set(event.id, event);
    return open.map(given);
  };
  return {
    search: async (words: unknown, options: unknown) => {
      const { tab, sort, hours, limit } = (options ?? {}) as Record<string, unknown>;
      const on = (typeof tab === "string" ? tab : "notes") as SearchTabName;
      if (!Object.hasOwn(SEARCH_TABS, on))
        throw new Error(`There is no tab "${on}". They are: ${Object.keys(SEARCH_TABS).join(", ")}.`);
      const said = typeof words === "string" ? words.replace(/\s+/g, " ").trim().slice(0, 300) : "";
      const order = /(^|\s)sort:/i.test(said)
        ? ""
        : sort === "recent" || sort === "spread"
          ? "sort:recent"
          : "sort:rank";
      const ask: SearchAsk = {
        query: [said, order].filter(Boolean).join(" "),
        tab: on,
        limit: whole(limit, SEARCH_DEFAULT, SEARCH_MOST),
        ...(hours !== undefined && { hours: whole(hours, 24, HOURS_MOST) }),
      };
      const found = await once("search", { ...ask, spread: sort === "spread" }, async () => {
        const parts = sort === "spread" ? spreadOver(ask) : [ask];
        const reads = await Promise.all(parts.map((part) => runAssistantSearch(part, lens)));
        return [...new Map(reads.flatMap((r) => r.found).map((f) => [f.event.id, f.event])).values()];
      });
      return keep(found);
    },
    events: async (input: unknown) => {
      const filter = filterOf(input);
      if (!filter.limit) return [];
      const events = await once("events", filter, async () => {
        const reads = await Promise.all(
          byAuthors(filter).map((part) => requestAllWithReach(CONTENT_RELAYS, part, EVENTS_TIMEOUT_MS)),
        );
        // Inside the read, so that silence is asked again and not kept as an answer.
        if (reads.some((r) => !r.events.length && !r.reach.answered.length))
          throw new Error("nostr.events: no relay answered. Try again.");
        return reads
          .flatMap((r) => r.events)
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, filter.limit);
      });
      return keep(events);
    },
    follows: () => once("follows", null, async () => (await followsOf(me)).follows),
    ranks: async (pubkeys: unknown) => {
      const people = keysIn(pubkeys, PEOPLE_MOST, "nostr.ranks");
      return people.length ? Object.fromEntries(await once("ranks", people, () => readRanks(people, lens))) : {};
    },
    talk: async (posts: unknown) => {
      if (!Array.isArray(posts)) throw new Error("nostr.talk takes a list of posts. Await what you pass it.");
      const ids = keysIn(
        posts.map((p) => (typeof p === "string" ? p : (p as { id?: unknown } | null)?.id)),
        POSTS_MOST,
        "nostr.talk",
      );
      const about = ids.flatMap((id) => held.get(id) ?? []);
      if (!about.length) return {};
      const { events, counts } = await once("talk", ids, () => readEngagement(about, lens));
      return Object.fromEntries(
        [...engagementOf(events, about, counts)].map(([id, talk]) => [id, { ...talk, score: talkOf(talk) }]),
      );
    },
    lastPosts: async (pubkeys: unknown, options: unknown) => {
      const people = keysIn(pubkeys, QUIET_PEOPLE_MOST, "nostr.lastPosts");
      const days = whole((options as { days?: unknown } | null)?.days, QUIET_DAYS.or, QUIET_DAYS.most);
      if (!people.length) return {};
      const read = () => lastPostsOf(people, Math.floor(Date.now() / 1000 - days * 86_400));
      return Object.fromEntries(await once("lastPosts", { people, days }, read));
    },
    profiles: async (pubkeys: unknown) => {
      const people = keysIn(pubkeys, PEOPLE_MOST, "nostr.profiles");
      const profiles = await fetchProfileMap(people, 6000, { warm: false });
      return Object.fromEntries(
        people.map((pubkey) => {
          const p = profiles.get(pubkey);
          return [pubkey, { name: nameOf(pubkey, profiles), about: p?.about ?? "", nip05: p?.nip05 ?? "" }];
        }),
      );
    },
  };
}

/** Runs a screen's program for `me`, and hands back what it laid out, checked. */
export async function runScreen(
  { code, values }: { code: string; values: ControlValues },
  me: string,
  signal?: AbortSignal,
): Promise<ScreenRun> {
  const held = new Map<string, NostrEvent>();
  const reads = readsFor(me, held);
  const turn = inTurn(AT_ONCE);
  let made = 0;
  let over = false;
  const { blocks, controls, logs } = await runInFrame(sourceOf(code, { me, values }), {
    signal,
    lineIn: (at) => lineIn(code, at),
    answer: (name, args) => {
      if (!Object.hasOwn(reads, name)) throw new Error(`There is no nostr.${name}.`);
      if (++made > READS_MOST)
        throw new Error(`A run may read ${READS_MOST} times at most: ask for many things in one call.`);
      const read = reads[name as keyof typeof reads] as (...args: unknown[]) => Promise<unknown>;
      return turn(async () => {
        // Stopped, failed or out of time while this waited: nobody is left to read it for.
        if (over) throw new Error("The run is over.");
        return read(...args);
      });
    },
  }).finally(() => (over = true));
  const laid = blocksOf(blocks, (id) => held.get(id), ACTS_ON);
  const posts = postIdsOf(laid).map((id) => held.get(id)!);
  const people = [...new Set([...posts.map((p) => p.pubkey), ...peopleOf(laid)])];
  const profiles = await fetchProfileMap(people, 4000, { warm: false }).catch(() => new Map());
  return {
    blocks: laid,
    controls: controlsOf(controls),
    posts,
    names: Object.fromEntries(people.map((pubkey) => [pubkey, nameOf(pubkey, profiles)])),
    logs,
    at: Date.now(),
  };
}
