/**
 * What the assistant knows of Podcasts: a show is its feed, whatever app it is played in, so the
 * feed is found before the show is drafted: in the podcast directory, by what the show is called.
 * The list's own items sit at their feed's address; one drafted here is the same.
 *
 * The directory answers a name with everything near it: the show, its spin-offs, somebody else's
 * show of the same name. Which of them was meant is decided here.
 */
import { headlineOf } from "@/components/items/assistant/lists/linkLookup";
import { PODCAST_FIELDS as FIELDS } from "@/components/items/podcast";
import type { Resolved } from "@/lib/assistant";
import type { ItemValues } from "@/lib/listItem";
import { sameAddress, waysWritten, webAddress } from "@/lib/webAddress";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { aboutShow, searchShows, showById, type PodcastShow } from "@/services/podcastDirectory";
import { fetchUnfurl } from "@/services/unfurl";

/** The show's feed: the field two items are the same show by. */
export const FEED = FIELDS.feed;
/** As many near misses as are worth reading through. */
const NEAREST = 5;
const PAGE = /podcasts\.apple\.com\/\S*?\bid(\d+)/i;

const plain = (said: string | null | undefined): string =>
  (said ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** The shows the directory has given, by feed: one picked from the choices is known by it. */
const seen = new Map<string, PodcastShow>();
const kept = (shows: PodcastShow[]) => {
  for (const show of shows) seen.set(show.feed, show);
  return shows;
};

/** Of what a name gave, the shows that may be the one meant: those of exactly that name where there are any. */
function meant(found: PodcastShow[], title: string, author: string | null): PodcastShow[] {
  const exact = found.filter((show) => plain(show.title) === plain(title));
  const theirs = author ? exact.filter((show) => plain(show.author).includes(plain(author))) : [];
  const had = new Set<string>();
  return (theirs.length ? theirs : exact.length ? exact : found.slice(0, NEAREST)).filter((show) => {
    // One show listed twice, its feed having moved: the directory's first is its best.
    const one = `${plain(show.title)}|${plain(show.author)}`;
    return had.has(one) ? false : !!had.add(one);
  });
}

async function drafted(show: PodcastShow, said: ItemValues): Promise<Resolved> {
  const about = await aboutShow(show.id);
  return {
    found: "one",
    values: {
      ...said,
      [FIELDS.title]: show.title,
      [FEED]: show.feed,
      ...(show.author && { [FIELDS.author]: show.author }),
      ...(about && { [FIELDS.description]: about }),
      ...(show.image && { [FIELDS.image]: show.image }),
      ...(show.category && { [FIELDS.category]: show.category }),
    },
  };
}

const several = (shows: PodcastShow[]): Resolved => ({
  found: "several",
  choices: shows.map((show) => ({
    [FIELDS.title]: show.title,
    ...(show.author && { [FIELDS.author]: show.author }),
    [FEED]: show.feed,
  })),
});

const UNREACHED: Resolved = {
  found: "none",
  why: "The podcast directory couldn't be reached just now, so the show can't be checked. Try again in a moment.",
};

/**
 * Which show a draft means: the one its page in the directory is of, else the one of its feed or
 * its page elsewhere, else the one of its name and whose it is.
 */
export async function resolveShow(given: ItemValues): Promise<Resolved> {
  const inDirectory = Object.values(given)
    .map((value) => value?.match(PAGE)?.[1])
    .find(Boolean);
  if (inDirectory) {
    const answered = await showById(inDirectory);
    if (!answered) return UNREACHED;
    const [show] = kept(answered);
    if (!show) return { found: "none", why: "That page's show has no public feed, so it can't be listed." };
    return drafted(show, Object.fromEntries(Object.entries(given).filter(([, value]) => !PAGE.test(value))));
  }

  // A link names the show wherever it was put, except where a website or a picture was given as one.
  const from = [FEED, FIELDS.title].find((name) => webAddress(given[name]));
  const link = from ? webAddress(given[from]) : null;
  const said = Object.fromEntries(Object.entries(given).filter(([name]) => name !== from));
  const known = link && [...seen.values()].find((show) => sameAddress(show.feed, link));
  if (known) return drafted(known, said);

  // A feed isn't a page: only a page says what it is called.
  const page = link ? await fetchUnfurl(link) : null;
  const called = page?.title
    ? headlineOf(page.title, page.siteName, new URL(link!).hostname)
    : said[FIELDS.title]?.trim() || null;
  if (!called)
    return {
      found: "none",
      why: link
        ? "That feed doesn't say which show it is. Say its name too."
        : "Say the show's name, or paste its link.",
    };
  const author = page?.title ? null : said[FIELDS.author]?.trim() || null;
  const found = await searchShows([called, author].filter(Boolean).join(" "));
  if (!found) return UNREACHED;
  kept(found);
  // Its feed given beside its name: that show, or one the directory doesn't have.
  if (link && !page?.title) {
    const its = found.find((show) => sameAddress(show.feed, link));
    if (its) return drafted(its, said);
    // A show of that very name is in the directory: its feed is that one. The one given was mistyped,
    // has moved, or was made up by whoever filled the draft in.
    const [named, ...others] = meant(found, called, author).filter((show) => plain(show.title) === plain(called));
    if (named && !others.length) {
      const draft = await drafted(named, said);
      const note = "The feed given isn't the one the directory has for this show, so the directory's is used.";
      return draft.found === "one" ? { ...draft, note } : draft;
    }
    if (named) return several([named, ...others]);
    return {
      found: "one",
      values: { ...said, [FEED]: link },
      note: "The podcast directory doesn't have this feed, so nothing here was checked against it.",
    };
  }
  const shows = meant(found, called, author);
  if (!shows.length)
    return {
      found: "none",
      why: `No podcast called ${called}${author ? ` by ${author}` : ""} was found. A link to it, or its feed, may find it.`,
    };
  if (shows.length > 1) return several(shows);
  return drafted(shows[0], said);
}

/** Where a show's item sits: at its feed, as the list's own items do. */
export function showAddress(values: ItemValues): string | null {
  const feed = values[FEED]?.trim();
  return feed && webAddress(feed) ? feed : null;
}

export function sameShow(values: ItemValues, item: { tags: string[][] }): boolean {
  const theirs = (name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;
  if (sameAddress(values[FEED], theirs(FEED))) return true;
  // Its feed has moved since it was listed. The name alone says nothing: names are shared.
  const [name, by] = [plain(values[FIELDS.title]), plain(values[FIELDS.author])];
  return !!name && !!by && name === plain(theirs(FIELDS.title)) && by === plain(theirs(FIELDS.author));
}

/** The feed as a thing on the web (NIP-73), as the list's own items carry it beside their fields. */
export function showMarks(values: ItemValues): string[][] {
  const feed = values[FEED]?.trim();
  return feed
    ? [
        ["i", feed],
        ["k", "web"],
      ]
    : [];
}

/** The list's items that may be this show: at its feed, and of its name. */
export async function findShow(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const words = (values[FIELDS.title] ?? "").split(/\s+/).filter(Boolean);
  const [at, named] = await Promise.all([
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    loadItemsAt(headers, [...new Set([values[FEED] ?? "", ...waysWritten(values[FEED] ?? "")])].filter(Boolean)),
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    searchListItems(headers, words),
  ]);
  return [...at, ...named.filter((item) => !at.some((one) => one.id === item.id))];
}

/** A show among its namesakes: its name, and whose it is. */
export const showChoice = (values: ItemValues): string =>
  [values[FIELDS.title], values[FIELDS.author]]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");

/** What a person changes by hand on a show's draft, and what is said of the rest. */
export function showEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    fields: [FIELDS.description, FIELDS.website, FIELDS.language, FIELDS.category, FIELDS.image],
    note: "Its name, whose it is and its feed are the podcast directory's. For another show, ask for it by name.",
  };
}

/** What a show's card draws (components/items/PodcastDraft). */
export const SHOW_DRAWN: readonly string[] = Object.values(FIELDS);
