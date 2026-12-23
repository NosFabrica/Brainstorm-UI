/**
 * Finds things for the chat (lib/assistant/find): each kind from where it is, read into what its
 * card says and does. Brainstorm's relay for all of them, as the Search page searches it, and
 * Wavlake's catalogue too for music. Which are shown is decided in `arrange`.
 */
import {
  arrange,
  FINDS,
  isNear,
  type FindAsk,
  type FindRead,
  type FindWhat,
  type FoundThing,
} from "@/lib/assistant/find/find";
import { hrefOf, type SearchFound } from "@/lib/assistant/search/search";
import { platformWords } from "@/lib/appPlatforms";
import { formatTime } from "@/lib/audioPlayer";
import { isFeedAccount } from "@/lib/feedAccount";
import { nameOf } from "@/lib/displayName";
import { formatListingPrice, isListed, parseListing } from "@/lib/listing";
import { liveHostOf, liveStateOf, parseLiveStream } from "@/lib/liveStream";
import { contentWarningOf } from "@/lib/nip36";
import { articleTitle } from "@/lib/publication";
import { latestFloor } from "@/lib/searchSyntax";
import { safeHref } from "@/lib/safeHref";
import { eventPath } from "@/lib/shareId";
import { shopAppFor } from "@/lib/sourceApp";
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
import { fetchProfileMap } from "@/services/nostr";
import type { SearchPov } from "@/services/search";
import { zapStoreUrl } from "@/services/search/sideAsks";

/** Asked for, to show five of: most of what comes back is over, sold, or nothing to play. */
const POOL = 60;
const NEW_HOURS = 7 * 24;
const SONGS = 12;
const WORDS_A_MINUTE = 225;
const TITLE_MOST = 140;

const tagOf = (event: { tags: string[][] }, name: string) =>
  event.tags.find((t) => t[0] === name)?.[1]?.trim() || undefined;

const day = (at: number) =>
  new Date(at * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

type Read = Pick<FoundThing, "title" | "act"> & Partial<FoundThing>;

/** What each kind's card says of an event, or null where it is none of it, or can't be played or bought now. */
const READERS: Record<FindWhat, (event: SearchFound["event"]) => Read | null> = {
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
};

function thingOf({ event, author }: SearchFound, what: FindWhat): FoundThing | null {
  const read = READERS[what](event);
  if (!read) return null;
  const picture = contentWarningOf(event) ? undefined : safeHref(read.picture);
  return {
    id: event.id,
    by: author,
    href: eventPath(event),
    at: event.created_at,
    event,
    ...read,
    title: read.title.slice(0, TITLE_MOST),
    line: read.line?.slice(0, TITLE_MOST) || undefined,
    picture,
    ...(isFeedAccount({ name: author }) && { feed: true as const }),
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

export async function findThings(ask: FindAsk, lens: { pov: SearchPov; userPubkey?: string }): Promise<FindRead> {
  const { what, words, fresh } = ask;
  const tab = FINDS[what].tab;
  // What is on air is on air now: its last week is no part of it.
  const week = fresh && what !== "watch";
  const search = {
    // With nobody named, only from people they trust, held to by the relay: the newest of everyone is bots.
    query: words ? (week ? `${words} sort:recent` : words) : latestFloor("sort:recent"),
    tab,
    limit: POOL,
    ...(week && { hours: NEW_HOURS }),
  };
  const relay = runAssistantSearch(search, lens);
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

  // A stream is its host's, though the service it runs on announced it.
  const hostOf = ({ event }: SearchFound) => (what === "watch" && liveHostOf(event)) || event.pubkey;
  const names =
    what === "watch" && found.length
      ? await fetchProfileMap([...new Set(found.map(hostOf))], 3000, { warm: false }).catch(() => new Map())
      : new Map();

  const since = Math.floor(Date.now() / 1000) - NEW_HOURS * 3600;
  let things = found
    .flatMap((f) => thingOf(names.size ? { ...f, author: nameOf(hostOf(f), names) } : f, what) ?? [])
    .filter((t) => !week || t.at >= since);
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
