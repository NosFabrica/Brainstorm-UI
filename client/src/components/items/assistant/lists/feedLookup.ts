/**
 * What the assistant knows of News Feeds: a feed is its address, and it is some outlet's. The
 * outlet is looked for on News Outlets, by the site the feed is on and by its name, and what its
 * item there says (its name, country, language and logo) is what the feed's says too.
 *
 * Nothing of ours reads a feed yet: whether one answers at the address is all that can be told, and
 * that it isn't a web page. So a feed's own title and what it is about are the person's to say, and
 * the draft says what wasn't checked. Its address is only ever one they gave.
 */
import { outletAddress } from "@/components/items/assistant/lists/outletLookup";
import type { Beside } from "@/components/items/assistant/lists/readyLists";
import { FEED_FIELDS as FIELDS } from "@/components/items/newsFeed";
import { OUTLET_FIELDS } from "@/components/items/outlet";
import { conceptOfView } from "@/config/dictionary";
import type { Resolved } from "@/lib/assistant";
import { parseCoordinate } from "@/lib/dlistFields";
import type { ItemValues } from "@/lib/listItem";
import { sameAddress, waysWritten, webAddress } from "@/lib/webAddress";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { whatAnswers } from "@/services/unfurl";

/** The feed's address: the field two items are the same feed by. */
export const NEWS_FEED = FIELDS.feed;

const plain = (said: string | null | undefined): string =>
  (said ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const valueOf = (item: DictionaryItem, name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;

/** The sites a feed's host may be a part of: "feeds.npr.org" is npr.org's. */
function sitesOf(feed: string): string[] {
  const parts = new URL(feed).hostname.replace(/^www\./i, "").split(".");
  return parts.slice(0, -1).map((_, i) => parts.slice(i).join("."));
}

/** Where on News Outlets an outlet of each of the feed's sites would be, the nearest site first. */
const placesOf = (feed: string) =>
  sitesOf(feed).map((host) => outletAddress({ [OUTLET_FIELDS.website]: `https://${host}` })!);

/** What a feed's item takes from its outlet's, for each field nobody said or cleared. */
function outletSays(said: ItemValues, theirs: (field: string) => string | null | undefined): ItemValues {
  const taken = [
    [FIELDS.country, theirs(OUTLET_FIELDS.country)],
    [FIELDS.language, theirs(OUTLET_FIELDS.language)],
    [FIELDS.website, theirs(OUTLET_FIELDS.website)],
    [FIELDS.image, theirs(OUTLET_FIELDS.image)],
  ] as const;
  return Object.fromEntries(taken.flatMap(([field, value]) => (value && !(field in said) ? [[field, value]] : [])));
}

const notListed = (site: string) => ` ${site} isn't on News Outlets yet: it can be added there too.`;

/** The outlet on News Outlets whose feed this is, by the feed's site or else by name. */
async function outletOfFeed(feed: string, name: string | null): Promise<DictionaryItem | null> {
  const list = conceptOfView("outlet");
  if (!list) return null;
  const author = parseCoordinate(list)?.pubkey;
  // The list's own author's item of an outlet, before anyone else's of the same.
  const best = (items: DictionaryItem[]) => items.find((i) => i.pubkey === author) ?? items[0] ?? null;
  const named = async () => {
    const words = plain(name).split(" ").filter(Boolean);
    // eslint-disable-next-line no-restricted-syntax -- relay probe: whose feed is it, asked before a draft the person signs
    const items = await searchListItems([list], words);
    return best(items.filter((i) => plain(valueOf(i, OUTLET_FIELDS.name)) === plain(name)));
  };
  const at = placesOf(feed);
  // eslint-disable-next-line no-restricted-syntax -- relay probe: whose feed is it, asked before a draft the person signs
  const there = await loadItemsAt([list], at);
  // The nearest site first: a part of a site may be an outlet of its own.
  const ofSite = at.map((d) => best(there.filter((i) => valueOf(i, "d") === d))).find(Boolean) ?? null;
  // One site may carry several outlets' feeds: the one that was named, where it is listed.
  if (name && plain(ofSite && valueOf(ofSite, OUTLET_FIELDS.name)) !== plain(name)) return (await named()) ?? ofSite;
  return ofSite;
}

/** Which feed a draft means, and what its outlet's item says of whose it is. */
export async function resolveFeed(given: ItemValues): Promise<Resolved> {
  const from = [FIELDS.feed, FIELDS.title].find((name) => webAddress(given[name]));
  if (!from)
    return {
      found: "none",
      why: "Paste the feed's address. A site usually links to it as RSS, at the foot of its pages.",
    };
  const feed = webAddress(given[from])!;
  const { [FIELDS.outlet]: whose, ...said } = Object.fromEntries(
    Object.entries(given).filter(([name, value]) => name !== from && value.trim()),
  ) as ItemValues;
  // An outlet is said by name: its address on the list is found, never taken from what was said.
  const name =
    said[FIELDS.site]?.trim() || (whose && !parseCoordinate(whose) && !webAddress(whose) ? whose.trim() : null);

  const [answers, outlet] = await Promise.all([whatAnswers(feed), outletOfFeed(feed, name)]);
  if (answers === "page")
    return {
      found: "none",
      why: "That address opens a web page, not a feed. A site usually links to its feed as RSS, at the foot of its pages.",
    };
  const theirs = (field: string) => (outlet ? valueOf(outlet, field) : null);
  const site = theirs(OUTLET_FIELDS.name) ?? name;
  const title = said[FIELDS.title]?.trim() || null;
  if (!site && !title) return { found: "none", why: "Say whose feed it is: that outlet isn't on News Outlets yet." };

  const section = said[FIELDS.section]?.trim() || null;
  const own = title ?? section;
  const called = !site ? own! : !own ? site : ` ${plain(own)} `.includes(` ${plain(site)} `) ? own : `${site}: ${own}`;
  const unread =
    answers === "other"
      ? "The feed itself couldn't be opened from here, so check that it's the right one."
      : "Nothing answered at the feed's address just now, so check that it's right.";
  return {
    found: "one",
    values: {
      ...said,
      [FIELDS.title]: called,
      [FIELDS.feed]: feed,
      ...(outlet && { [FIELDS.outlet]: `${outlet.kind}:${outlet.pubkey}:${valueOf(outlet, "d")}` }),
      ...(site && { [FIELDS.site]: site }),
      ...outletSays(said, theirs),
    },
    note: site && !outlet ? unread + notListed(site) : unread,
  };
}

/**
 * A feed whose outlet is drafted or published in the same conversation: it takes what the outlet's
 * item says, and links to it once that is published. A link to a draft would lead nowhere.
 */
export function takeOutlet(
  draft: { values: ItemValues; note?: string },
  outlets: Beside[],
): { values: ItemValues; note?: string } {
  const { values, note } = draft;
  const feed = webAddress(values[FIELDS.feed]);
  if (!feed || values[FIELDS.outlet]) return draft;
  const name = values[FIELDS.site]?.trim() ?? "";
  // By name first, as on the list: one site may carry several outlets' feeds.
  const outlet =
    outlets.find((o) => name && plain(o.values[OUTLET_FIELDS.name]) === plain(name)) ??
    placesOf(feed)
      .map((place) => outlets.find((o) => outletAddress(o.values) === place))
      .find(Boolean);
  if (!outlet) return draft;
  return {
    values: {
      ...values,
      ...outletSays(values, (field) => outlet.values[field]?.trim()),
      ...(outlet.at && { [FIELDS.outlet]: outlet.at }),
    },
    note: note?.replace(
      notListed(name),
      outlet.at ? "" : ` ${name} isn't on News Outlets yet: publish its draft first, and this will link to it.`,
    ),
  };
}

/** Where a feed's item sits: at its own address, as the list's own items do. */
export function feedAddress(values: ItemValues): string | null {
  const feed = values[NEWS_FEED]?.trim();
  return feed && webAddress(feed) ? feed : null;
}

/** By its address alone: one outlet has many feeds, and two may share a title. */
export function sameFeed(values: ItemValues, item: { tags: string[][] }): boolean {
  return sameAddress(values[NEWS_FEED], item.tags.find((t) => t[0] === NEWS_FEED)?.[1]);
}

/** The feed as a thing on the web (NIP-73), as the list's own items carry it beside their fields. */
export function feedMarks(values: ItemValues): string[][] {
  const feed = values[NEWS_FEED]?.trim();
  return feed
    ? [
        ["i", feed],
        ["k", "web"],
      ]
    : [];
}

/** The list's items that may be this feed: those at its address, however it was written. */
export function findFeed(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const feed = values[NEWS_FEED] ?? "";
  // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
  return loadItemsAt(headers, [...new Set([feed, ...waysWritten(feed)])].filter(Boolean));
}

/** What a person changes by hand on a feed's draft, and what is said of the rest. */
export function feedEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    fields: [
      FIELDS.title,
      FIELDS.description,
      FIELDS.section,
      FIELDS.language,
      FIELDS.country,
      FIELDS.website,
      FIELDS.image,
    ],
    note: "For another feed, tell me its address.",
  };
}

/** What a feed's card draws (components/items/NewsFeedDraft), with its outlet's address said by name. */
export const FEED_DRAWN: readonly string[] = Object.values(FIELDS);
