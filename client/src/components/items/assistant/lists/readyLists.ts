/**
 * The lists the assistant can add to, and what each knows of its own things:
 * how to read what's written for one (`tidy`), what it can find out before a
 * thing is listed (`verify`, which may suggest values; `resolve`, for a thing
 * that is looked up and not taken at its word), how two items are the same
 * thing where it isn't by their name (`sameBy`, `find`), and how it is offered
 * as a way in before anything is said (`way`). A list not here has no adding
 * by asking. Which of these are on is the house dictionary's to say: the ones
 * it holds (AssistantDrawer, hooks/useDictionaryConcepts). No prompt switches
 * one on. The assistant adds to all of them in the one conversation, and
 * works out from what a thing is which list it is for.
 */
import { lazy, type ComponentType } from "react";
import type { NostrEvent } from "nostr-tools";
import {
  BOOK_DRAWN,
  WORK_ID,
  bookAddress,
  bookChoice,
  bookEditing,
  findBook,
  resolveBook,
  sameBook,
} from "@/components/items/assistant/lists/bookLookup";
import {
  FEED_DRAWN,
  NEWS_FEED,
  feedAddress,
  feedEditing,
  feedMarks,
  findFeed,
  resolveFeed,
  sameFeed,
  takeOutlet,
} from "@/components/items/assistant/lists/feedLookup";
import {
  LEAGUE_DRAWN,
  leagueAddress,
  leagueEditing,
  resolveLeague,
  sameLeague,
} from "@/components/items/assistant/lists/leagueLookup";
import {
  LINK_DRAWN,
  findLink,
  linkEditing,
  linkMarks,
  resolveLink,
  sameLink,
} from "@/components/items/assistant/lists/linkLookup";
import {
  OUTLET_DRAWN,
  SITE,
  findOutlet,
  outletAddress,
  outletChoice,
  outletEditing,
  resolveOutlet,
  sameOutlet,
} from "@/components/items/assistant/lists/outletLookup";
import {
  OSM_ID,
  findPlace,
  placeAddress,
  placeCells,
  PLACE_DRAWN,
  placeApart,
  placeChoice,
  placeCorrects,
  placeEditing,
  resolvePlace,
  samePlace,
} from "@/components/items/assistant/lists/placeLookup";
import {
  FEED,
  SHOW_DRAWN,
  findShow,
  resolveShow,
  sameShow,
  showAddress,
  showChoice,
  showEditing,
  showMarks,
} from "@/components/items/assistant/lists/podcastLookup";
import { apartOf, choiceOf, findOf } from "@/components/items/assistant/lists/sportsRecords";
import {
  TEAM_DRAWN,
  resolveTeam,
  sameTeam,
  takeLeague,
  teamAddress,
  teamCells,
  teamEditing,
} from "@/components/items/assistant/lists/teamLookup";
import { BYLINE_FIELD, HANDLE_FIELD, githubHandleOf } from "@/components/items/githubAccount";
import type { Voice } from "@/components/items/WhoStandsBehindIt";
import { newsFeedOf } from "@/components/items/newsFeed";
import { outletOf } from "@/components/items/outlet";
import { placeOf } from "@/components/items/place";
import { podcastOf } from "@/components/items/podcast";
import { leagueOf } from "@/components/items/sportsLeague";
import { teamOf } from "@/components/items/sportsTeam";
import { urlItemOf } from "@/components/items/urlItem";
import { conceptOfView, conceptViewOf, type ConceptViewKey } from "@/config/dictionary";
import type { AddList } from "@/lib/assistant";
import { bookOf } from "@/lib/books";
import type { HeaderEvent, ResolvedConcept } from "@/lib/conceptResolution";
import type { ItemValues } from "@/lib/listItem";
import { coordinateOf } from "@/lib/dlistFields";
import type { DictionaryItem } from "@/services/dictionary";
import { fetchGitHubAccount, githubAccountExists } from "@/services/github";

/** Another thing of the same conversation: what it says, and its address once it is published. */
export interface Beside {
  values: ItemValues;
  at: string | null;
}

export type ReadyList = Pick<
  AddList<DictionaryItem>,
  "verify" | "resolve" | "sameBy" | "same" | "apart" | "corrects" | "also" | "address"
> & {
  /** What the list is called, among the others. */
  label: string;
  tidy: NonNullable<AddList<DictionaryItem>["tidy"]>;
  /** The items filed under these headers that may be this thing, for a list too long to read whole. */
  find?: (headers: string[], values: ItemValues) => Promise<DictionaryItem[]>;
  /**
   * The list as a way in, offered while nothing has been said: what its button reads (`chip`), what
   * pressing it says for the person (`says`), what the assistant then asks, in words kept here so
   * no model is asked to ask (`asks`), and something to go by where the answer is typed (`eg`).
   */
  way: { chip: string; says: string; asks: string; eg: string };
  /**
   * The list whose things this one's drafts go by, where one is drafted or published in the same
   * conversation, and what a draft takes from them (lists/alongside).
   */
  follows?: {
    list: ConceptViewKey;
    take: (draft: { values: ItemValues; note?: string }, those: Beside[]) => { values: ItemValues; note?: string };
  };
  /** Who `verify` or `resolve` asks, by name, for saying so while it does. */
  asks: string;
  /**
   * The list's word for putting one's name behind a thing that's on it, as its own page says it
   * (WhoStandsBehindIt): an account is vouched for, a book or a place recommended. Offered on the
   * card of a thing found listed already.
   */
  voice: Voice;
  /**
   * The fields a person changes by hand on this draft, in the order they're asked for, and what is
   * said of the rest: where some of a draft was looked up, that part is the lookup's to say.
   * Without it, every field but the one that says which thing it is.
   */
  editing?: (values: ItemValues) => { fields: readonly string[]; note: string };
  /**
   * How a draft of the list's thing shows in the conversation, where a line on a card says too
   * little of it: a place, as a place. Without one, a draft shows as its card among many.
   */
  Face?: ComponentType<{ event: NostrEvent; resolved: ResolvedConcept }>;
  /** How one of several things it could be is said, to tell it from the others: "Coque · El Pregón · Salta". */
  choice?: (values: ItemValues) => string;
  /** Whether the face can draw this draft: it reads the item through the reader's own copy of the list. */
  faces?: (event: NostrEvent, resolved: ResolvedConcept) => boolean;
  /**
   * The fields the face draws, or that only say where the record came from. Any other field a draft
   * carries is named beside the face, so nothing is signed that wasn't shown.
   */
  drawn?: readonly string[];
};

const READY: Partial<Record<ConceptViewKey, ReadyList>> = {
  "github-account": {
    label: "GitHub Accounts",
    asks: "GitHub",
    voice: "vouch",
    way: {
      chip: "GitHub",
      says: "Add a GitHub account",
      asks: "Which account? Give me its username, or paste a link to it. Several at once is fine.",
      eg: "octocat",
    },
    tidy: (values) =>
      values[HANDLE_FIELD] ? { ...values, [HANDLE_FIELD]: githubHandleOf(values[HANDLE_FIELD]) } : values,
    verify: async (values) => {
      const handle = values[HANDLE_FIELD]?.trim() ?? "";
      // GitHub not answering is not GitHub saying no: the item's page will show what it finds.
      if ((await githubAccountExists(handle)) === false)
        return { ok: false, why: `GitHub has no account named ${handle}.` };
      // Accounts on the list are described by the name GitHub has for them, where it has one.
      const name = (await fetchGitHubAccount(handle))?.name?.trim();
      return name ? { ok: true, suggests: { [BYLINE_FIELD]: name } } : { ok: true };
    },
  },
  place: {
    label: "Food and Drink Places",
    asks: "OpenStreetMap",
    voice: "recommend",
    way: {
      chip: "Places",
      says: "Add a place",
      asks: "Which place, and where is it? Its name and town is enough, or paste its link on OpenStreetMap.",
      eg: "Café de Flore in Paris",
    },
    tidy: (values) => values,
    resolve: resolvePlace,
    sameBy: OSM_ID,
    find: findPlace,
    also: placeCells,
    address: placeAddress,
    same: samePlace,
    apart: placeApart,
    corrects: placeCorrects,
    editing: placeEditing,
    choice: placeChoice,
    Face: lazy(() => import("@/components/items/PlaceDraft")),
    faces: (event, resolved) => placeOf(event, resolved.governing) !== null,
    drawn: PLACE_DRAWN,
  },
  book: {
    label: "Books",
    asks: "Open Library",
    voice: "recommend",
    way: {
      chip: "Books",
      says: "Add a book",
      asks: "Which book? Its title and who wrote it, its ISBN, or a link to it on Open Library.",
      eg: "Dune by Frank Herbert",
    },
    tidy: (values) => values,
    resolve: resolveBook,
    sameBy: WORK_ID,
    find: findBook,
    address: bookAddress,
    same: sameBook,
    editing: bookEditing,
    choice: bookChoice,
    Face: lazy(() => import("@/components/items/BookDraft")),
    faces: (event, resolved) => bookOf(event, resolved.governing) !== null,
    drawn: BOOK_DRAWN,
  },
  podcast: {
    label: "Podcasts",
    asks: "the podcast directory",
    voice: "recommend",
    way: {
      chip: "Podcasts",
      says: "Add a podcast",
      asks: "Which podcast? Its name is enough, or paste a link to it.",
      eg: "99% Invisible",
    },
    tidy: (values) => values,
    resolve: resolveShow,
    sameBy: FEED,
    find: findShow,
    also: showMarks,
    address: showAddress,
    same: sameShow,
    editing: showEditing,
    choice: showChoice,
    Face: lazy(() => import("@/components/items/PodcastDraft")),
    faces: (event, resolved) => podcastOf(event, resolved.governing) !== null,
    drawn: SHOW_DRAWN,
  },
  outlet: {
    label: "News Outlets",
    asks: "Wikidata",
    voice: "recommend",
    way: {
      chip: "News outlets",
      says: "Add a news outlet",
      asks: "Which one? Its name is enough, or paste its website. Several at once is fine.",
      eg: "The Texas Tribune",
    },
    tidy: (values) => values,
    resolve: resolveOutlet,
    sameBy: SITE,
    find: findOutlet,
    address: outletAddress,
    same: sameOutlet,
    editing: outletEditing,
    choice: outletChoice,
    Face: lazy(() => import("@/components/items/OutletDraft")),
    faces: (event, resolved) => outletOf(event, resolved.governing) !== null,
    drawn: OUTLET_DRAWN,
  },
  feed: {
    label: "News Feeds",
    asks: "News Outlets",
    voice: "recommend",
    way: {
      chip: "News feeds",
      says: "Add a news feed",
      asks: "Paste the feed's address. A site usually links to it as RSS, at the foot of its pages.",
      eg: "https://…/rss",
    },
    tidy: (values) => values,
    resolve: resolveFeed,
    follows: { list: "outlet", take: takeOutlet },
    sameBy: NEWS_FEED,
    find: findFeed,
    also: feedMarks,
    address: feedAddress,
    same: sameFeed,
    editing: feedEditing,
    Face: lazy(() => import("@/components/items/NewsFeedDraft")),
    faces: (event, resolved) => newsFeedOf(event, resolved.governing) !== null,
    drawn: FEED_DRAWN,
  },
  team: {
    label: "Sports Teams",
    asks: "Wikidata",
    voice: "recommend",
    way: {
      chip: "Sports teams",
      says: "Add a sports team",
      asks: "Which team? Its name is enough, and I'll find its league, ground and crest. Several at once is fine.",
      eg: "Portland Thorns",
    },
    tidy: (values) => values,
    resolve: resolveTeam,
    follows: { list: "league", take: takeLeague },
    find: findOf,
    also: teamCells,
    address: teamAddress,
    same: sameTeam,
    apart: apartOf,
    editing: teamEditing,
    choice: choiceOf,
    Face: lazy(() => import("@/components/items/TeamDraft")),
    faces: (event, resolved) => teamOf(event, resolved.governing) !== null,
    drawn: TEAM_DRAWN,
  },
  league: {
    label: "Sports Leagues",
    asks: "Wikidata",
    voice: "recommend",
    way: {
      chip: "Sports leagues",
      says: "Add a sports league",
      asks: "Which league, cup or tournament? Its name or initials are enough. Several at once is fine.",
      eg: "NWSL",
    },
    tidy: (values) => values,
    resolve: resolveLeague,
    find: findOf,
    address: leagueAddress,
    same: sameLeague,
    apart: apartOf,
    editing: leagueEditing,
    choice: choiceOf,
    Face: lazy(() => import("@/components/items/LeagueDraft")),
    faces: (event, resolved) => leagueOf(event, resolved.governing) !== null,
    drawn: LEAGUE_DRAWN,
  },
  url: {
    label: "URLs",
    asks: "the page",
    voice: "vouch",
    way: {
      chip: "Links",
      says: "Add a link",
      asks: "Which page? Paste its link and I'll read what it is. Several at once is fine.",
      eg: "https://…",
    },
    tidy: (values) => values,
    resolve: resolveLink,
    find: findLink,
    also: linkMarks,
    same: sameLink,
    editing: linkEditing,
    Face: lazy(() => import("@/components/items/LinkDraft")),
    faces: (event, resolved) => urlItemOf(event, resolved.governing) !== null,
    drawn: LINK_DRAWN,
  },
};

/** What the assistant knows of this list, or null: it can't add to it. */
export function readyFor(header: HeaderEvent): ReadyList | null {
  const view = conceptViewOf(coordinateOf(header));
  return (view && READY[view]) || null;
}

/** What the assistant knows of a list by which it is. */
export const readyOf = (view: ConceptViewKey): ReadyList | undefined => READY[view];

/** The lists that are on, in the order they came on: where each is, and what it's called. */
export const READY_LISTS: readonly { list: string; label: string }[] = (Object.keys(READY) as ConceptViewKey[]).flatMap(
  (view) => {
    const list = conceptOfView(view);
    return list ? [{ list, label: READY[view]!.label }] : [];
  },
);
