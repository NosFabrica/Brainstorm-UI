/**
 * Finds things for the chat (lib/assistant/find): each kind from where it is, read into what its
 * card says and does. Brainstorm's relay for all of them, as the Search page searches it, with
 * Wavlake's catalogue too for music; places and books from their lists in the Dictionary, as the
 * reader's definitions read them. Which are shown is decided in `arrange`.
 */
import {
  arrange,
  FINDS,
  isNear,
  type FindAsk,
  type FindRead,
  type FindWhat,
  type FindWhen,
  type FoundThing,
  type SavesAsk,
  FIND_WHATS,
} from "@/lib/assistant/find/find";
import { hrefOf, searchHref, type SearchFound } from "@/lib/assistant/search/search";
import { platformWords } from "@/lib/appPlatforms";
import { formatTime } from "@/lib/audioPlayer";
import { eventEndSec, formatEventDate, parseCalendarEvent, shortPlace, timeThere } from "@/lib/calendarEvent";
import { dictionaryRelays } from "@/config/dictionary";
import { gitItemSummaryOf, gitItemTitleOf } from "@/lib/gitPatch";
import {
  foldForks,
  GIT_STATE_LABEL,
  gitAgentOf,
  gitLabelsOf,
  gitRepoNameOf,
  gitStateOf,
  isGitItem,
  type GitState,
} from "@/lib/gitStatus";
import { groupPeoplePacks, listsWorthShowing } from "@/lib/listGroups";
import { listCountLabel, listTitle, readListItems } from "@/lib/listItems";
import { dlistCoordinateOf } from "@/lib/dlists";
import { isDListItem } from "@/lib/dlistFields";
import { dedupeEvents } from "@/lib/eventDedupe";
import { filterEventsByWhen } from "@/lib/eventFilters";
import { RECIPE_MIRROR_TAGS } from "@/lib/frontPage/desks";
import { isFeedAccount } from "@/lib/feedAccount";
import { nameOf, shortNpub } from "@/lib/displayName";
import { formatListingPrice, isListed, parseListing } from "@/lib/listing";
import { liveHostOf, liveStateOf, parseLiveStream } from "@/lib/liveStream";
import { contentWarningOf } from "@/lib/nip36";
import { articleTitle } from "@/lib/publication";
import { latestFloor } from "@/lib/searchSyntax";
import { safeHref } from "@/lib/safeHref";
import { searchOnce } from "@/lib/searchOnce";
import { eventPath, profilePath } from "@/lib/shareId";
import { publishedOnZapCooking, shopAppFor } from "@/lib/sourceApp";
import { taggableDetail, taggableImage, taggableTitle, taggableType } from "@/lib/taggable";
import { describeThing, oneCardPerChannel } from "@/lib/thing";
import { isTestTrack, parseTrack } from "@/lib/trackEvent";
import {
  fetchWavlakeTrending,
  mergeArtistAudio,
  searchWavlakeTracks,
  wavlakeArtistsFor,
  wavlakeArtistTracks,
  type WavlakeSong,
} from "@/lib/wavlake";
import { runAssistantSearch } from "@/services/assistant/search";
import { loadConceptItems, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { fetchProfileMap } from "@/services/nostr";
import { fetchRefBatched } from "@/services/refBatch";
import { fetchMyRsvps } from "@/services/rsvp";
import { openSaves } from "@/services/saves";
import { fetchGitStatuses, type SearchPov } from "@/services/search";
import { zapStoreUrl } from "@/services/search/sideAsks";

/** Asked for, to show five of: most of what comes back is over, sold, or nothing to play. */
const POOL = 60;
/** Of events, more: most of those announced are over. */
const EVENTS_POOL = 200;
const NEW_HOURS = 7 * 24;
const SONGS = 12;
const WORDS_A_MINUTE = 225;
const TITLE_MOST = 140;

const tagOf = (event: { tags: string[][] }, name: string) =>
  event.tags.find((t) => t[0] === name)?.[1]?.trim() || undefined;

const day = (at: number) =>
  new Date(at * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

type Read = Pick<FoundThing, "title" | "act"> & Partial<FoundThing>;

/** Of these a list in the Dictionary is what there is. */
type OnList = "places" | "books";
type OnRelay = Exclude<FindWhat, OnList>;
const isOnList = (what: FindWhat): what is OnList => what === "places" || what === "books";

/** A list to find things on: the headers it is filed under, and how one of its items reads. */
export interface Listed {
  headers: string[];
  read: (item: DictionaryItem) => (Pick<FoundThing, "title" | "line" | "picture" | "text"> & { by?: string }) | null;
}

const oneLine = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() || undefined;

const GATHERING = { moderated: "Community", group: "Group", channel: "Public chat" } as const;

/** An issue, a pull request or a patch: what became of it, and whose code it is about. */
const gitItem = (event: SearchFound["event"], state?: GitState): Read | null =>
  isGitItem(event.kind)
    ? {
        title: gitItemTitleOf(event),
        line: [state && GIT_STATE_LABEL[state], gitRepoNameOf(event)].filter(Boolean).join(" · "),
        act: { do: "see" },
        text: `${gitRepoNameOf(event) ?? ""} ${gitLabelsOf(event).join(" ")} ${gitItemSummaryOf(event)}`,
      }
    : null;

/** What each kind's card says of an event, or null where it is none of it, or can't be played or bought now. */
const READERS: Record<OnRelay, (event: SearchFound["event"], state?: GitState) => Read | null> = {
  listen: (event) => {
    const track = isTestTrack(event) ? null : parseTrack(event);
    return (
      track && {
        id: track.id,
        title: track.title,
        ...(track.artist && { by: track.artist }),
        picture: track.cover,
        line: track.durationSec ? formatTime(track.durationSec) : undefined,
        act: { do: "play", src: track.audio },
      }
    );
  },
  watch: (event) => {
    const stream = liveStateOf(event) === "live" ? parseLiveStream(event) : null;
    const src = safeHref(stream?.streaming);
    if (!stream || !src) return null;
    return {
      title: stream.title,
      picture: stream.image,
      line: stream.viewers ? `${stream.viewers.toLocaleString("en-US")} watching` : "On air now",
      act: { do: "watch", src },
      text: tagOf(event, "summary"),
    };
  },
  read: (event) => {
    const title = event.kind === 30023 ? articleTitle(event) : "";
    if (!title) return null;
    // An edit is a new event: when it was written is what it says itself, but no later than it was sent.
    const at = Math.min(Number(tagOf(event, "published_at")) || event.created_at, event.created_at);
    const minutes = Math.max(1, Math.round(event.content.split(/\s+/).length / WORDS_A_MINUTE));
    return {
      title,
      picture: tagOf(event, "image"),
      line: `${day(at)} · ${minutes} min read`,
      act: { do: "read" },
      at,
      text: `${tagOf(event, "summary") ?? ""} ${event.tags.flatMap((t) => (t[0] === "t" ? t[1] : [])).join(" ")}`,
    };
  },
  shop: (event) => {
    const listing = parseListing(event);
    if (!listing?.price || !isListed(listing)) return null;
    const to = safeHref(shopAppFor(event)?.url ?? listing.shopUrl);
    return {
      title: listing.title,
      picture: listing.images[0],
      line: [formatListingPrice(listing.price), listing.location].filter(Boolean).join(" · "),
      act: { do: "buy", ...(to && { to }) },
      text: `${listing.summary ?? ""} ${listing.description} ${listing.categories.join(" ")}`,
    };
  },
  apps: (event) => {
    const title = event.kind === 32267 ? tagOf(event, "name") : undefined;
    const to = safeHref(zapStoreUrl(event) ?? tagOf(event, "url") ?? tagOf(event, "repository"));
    if (!title || !to) return null;
    const summary = tagOf(event, "summary");
    return {
      title,
      picture: tagOf(event, "icon") ?? tagOf(event, "image"),
      line: summary ?? platformWords(event).join(", "),
      act: { do: "get", to },
      text: `${summary ?? ""} ${event.content}`,
    };
  },
  events: (event) => {
    if (event.kind === 31924) return null;
    const on = parseCalendarEvent(event);
    if (!on.startSec || on.cancelled || eventEndSec(on) * 1000 <= Date.now()) return null;
    // One to go to goes by the clock where it is held; one online, by the reader's.
    const inPerson = on.location && !on.isDateOnly && !/^https?:/i.test(on.location);
    const there = inPerson ? timeThere(on.startSec, tagOf(event, "start_tzid")) : null;
    return {
      title: on.title,
      ...(on.organizer && { by: on.organizer }),
      picture: on.image,
      line: [there ?? formatEventDate(on.startSec, on.isDateOnly), shortPlace(on.location)].filter(Boolean).join(" · "),
      href: eventPath(event, event.kind === 39999 ? dictionaryRelays() : undefined),
      // One listed for its hosts is gone to on its own page.
      act: { do: event.kind === 39999 ? "see" : "go" },
      at: on.startSec,
      text: `${on.location ?? ""} ${on.summary ?? ""} ${event.tags.flatMap((t) => (t[0] === "t" ? t[1] : [])).join(" ")}`,
    };
  },
  recipes: (event) => {
    const mirrored = event.tags.some((t) => t[0] === "t" && RECIPE_MIRROR_TAGS.has((t[1] ?? "").toLowerCase()));
    return publishedOnZapCooking(event) && !mirrored ? READERS.read(event) : null;
  },
  people: (event) => {
    let said: Record<string, unknown>;
    try {
      said = JSON.parse(event.content) ?? {};
    } catch {
      return null;
    }
    const words = (key: string) => (typeof said[key] === "string" ? oneLine(said[key]) : undefined);
    return {
      // Who wrote it is who it is: `thingOf` has their name.
      title: "",
      by: words("nip05")?.replace(/^_@/, "") ?? shortNpub(event.pubkey),
      picture: words("picture"),
      line: words("about"),
      href: profilePath(event.pubkey),
      act: { do: "see" },
      text: `${words("name") ?? ""} ${words("about") ?? ""}`,
      // A person isn't replied to, quoted or reposted.
      event: undefined,
    };
  },
  communities: (event) => {
    const it = describeThing(event);
    if (it?.detail.type !== "community") return null;
    return {
      title: it.title,
      by: GATHERING[it.detail.variant],
      picture: it.image ?? undefined,
      line: oneLine(it.description),
      act: { do: "see" },
      text: it.description ?? "",
    };
  },
  repos: (event) => {
    const title = event.kind === 30617 ? (tagOf(event, "name") ?? tagOf(event, "d")) : undefined;
    const about = oneLine(tagOf(event, "description"));
    return title ? { title, line: about, act: { do: "see" }, text: `${tagOf(event, "d") ?? ""} ${about ?? ""}` } : null;
  },
  issues: gitItem,
  prs: gitItem,
  nips: (event) => {
    const title = articleTitle(event);
    if (!title) return null;
    const kinds = event.tags.flatMap((t) => (t[0] === "k" && t[1] ? t[1] : [])).slice(0, 3);
    return {
      title,
      line: [day(event.created_at), kinds.length && `Kind${kinds.length > 1 ? "s" : ""} ${kinds.join(", ")}`]
        .filter(Boolean)
        .join(" · "),
      act: { do: "see" },
      text: `${tagOf(event, "d") ?? ""} ${kinds.join(" ")} ${event.content}`,
    };
  },
  fundraisers: (event) => {
    const it = describeThing(event);
    if (it?.detail.type !== "fundraiser" || it.detail.ended) return null;
    const { goalSats, deadline, topics } = it.detail;
    return {
      title: it.title,
      picture: it.image ?? undefined,
      line: [goalSats && `Goal ${goalSats.toLocaleString("en-US")} sats`, deadline && `Ends ${day(deadline)}`]
        .filter(Boolean)
        .join(" · "),
      act: { do: "see" },
      text: `${it.description ?? ""} ${topics.join(" ")}`,
    };
  },
  reviews: (event) => {
    const it = describeThing(event);
    const words = oneLine(it?.description);
    // One with no words says nothing to choose by.
    if (it?.detail.type !== "review" || !words) return null;
    // Nor does one that can't be said what it is of: "Rating of a book", or a number on a map.
    if (it.detail.subject === "entity" || /^[a-z]+:\w+\//i.test(it.title)) return null;
    return {
      title: it.title,
      line: [it.stars && `${Math.round(it.stars * 10) / 10} of 5`, words].filter(Boolean).join(" · "),
      act: { do: "see" },
      text: `${it.detail.subjectLabel} ${words}`,
    };
  },
  lists: (event) => {
    const it = describeThing(event);
    const holds = readListItems(event);
    return {
      title: listTitle(event),
      picture: tagOf(event, "image") ?? it?.image ?? undefined,
      // A badge or a pack of emoji holds none of what is counted.
      line: holds.total || holds.sealed ? listCountLabel(holds) : oneLine(it?.description),
      act: { do: "see" },
      text: tagOf(event, "description") ?? tagOf(event, "summary") ?? "",
    };
  },
};

function thingOf({ event, author }: SearchFound, what: OnRelay, state?: GitState): FoundThing | null {
  const read = READERS[what](event, state);
  if (!read) return null;
  const picture = contentWarningOf(event) ? undefined : safeHref(read.picture);
  return {
    id: event.id,
    by: author,
    href: eventPath(event),
    at: event.created_at,
    event,
    ...read,
    title: (read.title || author).slice(0, TITLE_MOST),
    line: read.line?.slice(0, TITLE_MOST) || undefined,
    picture,
    // What a list or a calendar gathers is no less an event for being gathered by a machine.
    ...(what !== "events" &&
      (isFeedAccount({ name: author }) || (isGitItem(event.kind) && gitAgentOf(event, { name: author }))) && {
        feed: true as const,
      }),
  };
}

const songThing = (song: WavlakeSong): FoundThing => ({
  id: song.id,
  title: song.title,
  by: song.artist,
  picture: safeHref(song.cover),
  line: [song.durationSec && formatTime(song.durationSec), "Wavlake"].filter(Boolean).join(" · "),
  href: song.url,
  act: { do: "play", src: song.audio },
  // Wavlake doesn't say when.
  at: 0,
});

/** The songs of the artists whose name is close to what was typed, asked for a word at a time. */
async function songsNear(words: string): Promise<WavlakeSong[]> {
  const asked = words.split(/\s+/).filter((w) => w.length > 2);
  const named = (await Promise.all(asked.map(wavlakeArtistsFor))).flat();
  const near = [...new Map(named.filter((a) => isNear(words, a.name)).map((a) => [a.id, a])).values()].slice(0, 2);
  return (await Promise.all(near.map((a) => wavlakeArtistTracks(a.id, SONGS)))).flat();
}

/** What Wavlake has for it: by its words, by a name close to them, or what people pay for most this week. */
async function wavlakeFor({ words, fresh }: FindAsk): Promise<WavlakeSong[]> {
  if (!words) return fresh ? [] : fetchWavlakeTrending({ limit: SONGS });
  return searchWavlakeTracks(words, SONGS);
}

function listedThing(item: DictionaryItem, what: OnList, list: Listed): FoundThing | null {
  const read = list.read(item);
  if (!read) return null;
  return {
    ...read,
    id: item.id,
    by: read.by ?? "",
    title: read.title.slice(0, TITLE_MOST),
    line: read.line?.slice(0, TITLE_MOST) || undefined,
    text: `${read.line ?? ""} ${read.text ?? ""}`,
    picture: safeHref(read.picture),
    href: eventPath(item, dictionaryRelays()),
    act: { do: what === "books" ? "read" : "see" },
    at: item.created_at,
    // As a relay served it, its signature with it.
    keep: item as SearchFound["event"],
  };
}

/** From a list in the Dictionary: by its words over the whole of it, else by a name close to them. */
async function findListed(ask: FindAsk, what: OnList, list: Listed | null): Promise<FindRead> {
  if (!list) throw new Error("the list couldn't be read");
  const things = (items: DictionaryItem[]) => items.flatMap((item) => listedThing(item, what, list) ?? []);
  const words = ask.words.split(" ").filter(Boolean);
  const named = words.length ? arrange(things(await searchListItems(list.headers, words)), ask) : null;
  // Nothing by those words: what the list's page reads of it, for a name close to them.
  const shown = named?.things.length ? named : arrange(things(await loadConceptItems(list.headers)), ask);
  return { ask, href: searchHref(ask.words, FINDS[what].tab), ...shown };
}

export async function findThings(
  ask: FindAsk,
  lens: { pov: SearchPov; userPubkey?: string; listed?: (what: OnList) => Listed | null },
): Promise<FindRead> {
  const { what, words, fresh } = ask;
  if (isOnList(what)) return findListed(ask, what, lens.listed?.(what) ?? null);
  const tab = FINDS[what].tab;
  // What is on air is on air now: its last week is no part of it.
  // An event is found by when it is, not by when it was announced.
  const week = fresh && what !== "watch" && what !== "events";
  const latest = week || what === "events";
  const search = {
    // With nobody named, only from people they trust, held to by the relay: the newest of everyone is bots.
    query: words ? (latest ? `${words} sort:recent` : words) : latestFloor("sort:recent"),
    tab,
    limit: what === "events" ? EVENTS_POOL : POOL,
    ...(week && { hours: NEW_HOURS }),
  };
  const relay = runAssistantSearch(search, { pov: lens.pov, userPubkey: lens.userPubkey });
  let songs: WavlakeSong[] = [];
  let found: SearchFound[];
  let more = false;
  if (what === "listen") {
    // Either has music of its own: one that doesn't answer leaves the other's.
    const [ours, theirs] = await Promise.allSettled([relay, wavlakeFor(ask)]);
    songs = theirs.status === "fulfilled" ? theirs.value : [];
    if (ours.status === "rejected" && !songs.length) throw ours.reason;
    ({ found, more } = ours.status === "fulfilled" ? ours.value : { found: [], more: false });
  } else ({ found, more } = await relay);

  if (what === "events") {
    const once = new Set(dedupeEvents(found.map((f) => f.event)).map((e) => e.id));
    found = filterEventsByWhen(
      found.filter((f) => once.has(f.event.id)),
      ask.when ?? "upcoming",
    );
  }
  if (what === "communities") found = oneCardPerChannel(found);
  // One codebase is one card, and so is one name for a list: the most trusted person's of them.
  const trusted = (f: SearchFound) => ({ event: f.event, score: f.rank });
  if (what === "repos") found = foldForks(found, trusted).map((g) => g.primary);
  if (what === "lists") found = groupPeoplePacks(listsWorthShowing(found), trusted).map((g) => g.primary);
  const states = new Map<string, GitState>();
  if ((what === "issues" || what === "prs") && found.length) {
    const became = await fetchGitStatuses(found.map((f) => f.event)).catch(() => null);
    if (became) for (const { event: e } of found) states.set(e.id, gitStateOf(became.get(e.id)?.kind, e.kind));
    const isOpen = (f: SearchFound) => (states.get(f.event.id) ?? "open") === "open";
    // Browsed, an issue is something to work on.
    found = [...found.filter(isOpen), ...(what === "issues" && !words ? [] : found.filter((f) => !isOpen(f)))];
  }

  // A stream is its host's, though the service it runs on announced it.
  const hostOf = ({ event }: SearchFound) => (what === "watch" && liveHostOf(event)) || event.pubkey;
  const names =
    what === "watch" && found.length
      ? await fetchProfileMap([...new Set(found.map(hostOf))], 3000, { warm: false }).catch(() => new Map())
      : new Map();

  const since = Math.floor(Date.now() / 1000) - NEW_HOURS * 3600;
  let things = found
    .flatMap(
      (f) => thingOf(names.size ? { ...f, author: nameOf(hostOf(f), names) } : f, what, states.get(f.event.id)) ?? [],
    )
    .filter((t) => !week || t.at >= since)
    // Browsed, one that says nothing of what it is about is nothing to choose by.
    .filter((t) => what !== "communities" || words || t.line);
  if (what === "watch" && !words) {
    const watching = (t: FoundThing) => Number(tagOf(t.event!, "current_participants")) || 0;
    things = things.sort((a, b) => watching(b) - watching(a));
  }
  const audio = (t: FoundThing) => ({ ...t, audio: t.act.do === "play" ? t.act.src : undefined });
  const withSongs = (more: WavlakeSong[]) => {
    const theirs = mergeArtistAudio(things.map(audio), more, things.length + SONGS).songs.map(songThing);
    if (words) return [...things, ...theirs];
    // Browsed, neither crowds out the other: what is played most, and what is new, in turn.
    return Array.from({ length: Math.max(things.length, theirs.length) }, (_, i) => [theirs[i], things[i]])
      .flat()
      .filter(Boolean);
  };
  const href = hrefOf(search);
  let shown = arrange(withSongs(songs), ask);
  if (what === "listen" && words && !shown.things.length) shown = arrange(withSongs(await songsNear(words)), ask);
  return { ask, href, ...shown, more: shown.more || (more && shown.things.length > 0) };
}

const EVENTS_WAIT = 5000;

/** The events still to come that `me` said they're going to, or might, the soonest first. */
export async function findGoing(me: string, when?: FindWhen): Promise<FindRead> {
  const ask: FindAsk = { what: "events", words: "", fresh: false, mine: true, ...(when && { when }) };
  const answers = await fetchMyRsvps(me);
  const said = new Map(
    [...answers.byAddress].filter(([at, s]) => /^3192[23]:[0-9a-f]{64}:/.test(at) && s !== "declined"),
  );
  if (!answers.answered && !said.size) throw new Error("the search relay didn't answer");
  const addressOf = (e: SearchFound["event"]) => `${e.kind}:${e.pubkey}:${tagOf(e, "d") ?? ""}`;
  const parts = [...said.keys()].map((at) => at.split(":"));
  const { events, answered } = said.size
    ? await searchOnce(
        {
          kinds: [31922, 31923],
          authors: [...new Set(parts.map(([, author]) => author))],
          "#d": [...new Set(parts.map(([, , ...d]) => d.join(":")))],
          search: "include:spam",
          limit: EVENTS_POOL,
        },
        { timeoutMs: EVENTS_WAIT },
      )
    : { events: [], answered: true };
  if (!answered && !events.length) throw new Error("the search relay didn't answer");
  const held = new Map(
    events.map((e) => [addressOf(e), e]).filter(([at]) => said.has(at as string)) as [string, SearchFound["event"]][],
  );
  const coming = filterEventsByWhen(
    [...held.values()].map((event) => ({ event })),
    when ?? "upcoming",
  );
  const names = coming.length
    ? await fetchProfileMap([...new Set(coming.map((f) => f.event.pubkey))], 3000, { warm: false }).catch(
        () => new Map(),
      )
    : new Map();
  const things = coming.flatMap(({ event }) => {
    const thing = thingOf({ event, author: nameOf(event.pubkey, names), rank: null } as SearchFound, "events");
    return thing ? [{ ...thing, said: said.get(addressOf(event)) === "accepted" ? "going" : "maybe" } as const] : [];
  });
  const lost = said.size - held.size;
  return { ask, href: searchHref("", FINDS.events.tab), ...arrange(things, ask), ...(lost && { lost }) };
}

/** What they saved is read this far back: past it a relay turns the question away. */
const SAVES_POOL = 300;

/** What kind of thing it is, by the search filter it is found under. None for a post, or for what no find is of. */
const whatOf = (event: SearchFound["event"]): FindWhat | undefined => {
  const { key } = taggableType(event);
  return FIND_WHATS.find((w) => key === `filter:${FINDS[w].tab}`);
};

/** What `me` saved, the last saved first: by its words, or one kind of thing. */
export async function findSaved(
  me: string,
  { words, what }: SavesAsk,
  listed: (what: OnList) => Listed | null = () => null,
): Promise<FindRead> {
  const opened = await openSaves(me);
  if (!opened.success)
    throw new Error(opened.why === "declined" ? "their saved list is locked" : "their saved list couldn't be read");
  const targets = opened.saved.slice(0, SAVES_POOL).map((s) => s.target);
  const events = (
    await Promise.all(targets.map((t) => fetchRefBatched(t.includes(":") ? { addr: t } : { id: t })))
  ).flat();
  const names = events.length
    ? await fetchProfileMap([...new Set(events.map((e) => e.pubkey))], 3000, { warm: false }).catch(() => new Map())
    : new Map();

  const things = events.flatMap((event): FoundThing[] => {
    if (isDListItem(event)) {
      const at = dlistCoordinateOf(event);
      for (const on of ["places", "books"] as const) {
        const list = listed(on);
        const thing = list && at && list.headers.includes(at) ? listedThing(event, on, list) : null;
        if (thing) return [{ ...thing, what: on }];
      }
    }
    const kind = whatOf(event);
    const author = nameOf(event.pubkey, names);
    const read = kind && !isOnList(kind) ? thingOf({ event, author, rank: null } as SearchFound, kind) : null;
    if (read) return [{ ...read, what: kind }];
    // Over, sold, or a post: still what they saved, to be opened.
    const label = taggableType(event).label;
    const picture = contentWarningOf(event) ? undefined : safeHref(taggableImage(event) ?? undefined);
    return [
      {
        id: event.id,
        title: (taggableTitle(event) ?? label).slice(0, TITLE_MOST),
        by: author,
        ...(picture && { picture }),
        line: taggableDetail(event) ?? label,
        href: eventPath(event, isDListItem(event) ? dictionaryRelays() : undefined),
        act: { do: "see" },
        at: event.created_at,
        text: event.content.slice(0, 2000),
        ...(isDListItem(event) ? { keep: event } : { event }),
        ...(kind && { what: kind }),
      },
    ];
  });
  const asked = what ? things.filter((t) => t.what === (what === "posts" ? undefined : what)) : things;
  // Of several kinds, or of posts: what each is, it says itself.
  const ask: FindAsk = { what: what && what !== "posts" ? what : "read", words, fresh: false, saved: true };
  const lost = targets.length - events.length;
  return { ask, href: "/saved", ...arrange(asked, ask), ...(lost && { lost }) };
}
