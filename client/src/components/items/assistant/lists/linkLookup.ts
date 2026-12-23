/**
 * What the assistant knows of URLs: a link is a page on the open web, so it is described as the
 * page describes itself. The page is read through our own origin (services/unfurl), never by the
 * person's browser. What it says of itself stands over how it was called; what it doesn't say (who
 * wrote it, when) is only there if the person said it.
 */
import { URL_FIELDS as FIELDS } from "@/components/items/urlItem";
import type { Resolved } from "@/lib/assistant";
import type { ItemValues } from "@/lib/listItem";
import { sameAddress, waysWritten, webAddress } from "@/lib/webAddress";
import { loadItemsNaming, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { fetchUnfurl } from "@/services/unfurl";

/** The page's address: the field two items are the same link by. */
export const LINK = FIELDS.url;

/** What a site shows in place of a page it won't give: never that page's headline. */
const WALL =
  /^(?:just a moment|attention required|access (?:to this page has been )?denied|are you a robot|robot check|verify(?:ing)? you are|security check|(?:error )?(?:401|403|404|429|5\d\d)\b|page not found|not found$|forbidden$)/i;
const FILE = /\.(pdf|epub|docx?|xlsx?|pptx?|csv|txt|mp3|m4a|wav|mp4|webm|mov|zip)$/i;
/** As much of a page's own summary as a list's item carries. */
const ABOUT_MOST = 300;

const plain = (said: string) => said.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/** A headline without the site's name after it, as a browser's tab has it: "Night trams - The Paper". */
export function headlineOf(title: string, site: string | null, host: string): string {
  const parts = title.match(/^(.+\S)\s+[-–—|·•]\s+([^|]+)$/);
  if (!parts) return title;
  const last = plain(parts[2]);
  const named = last && ((site && plain(site) === last) || host.split(".").some((label) => plain(label) === last));
  return named ? parts[1].trim() : title;
}

const shortened = (said: string) =>
  said.length <= ABOUT_MOST ? said : `${said.slice(0, ABOUT_MOST).replace(/\s+\S*$/, "")}…`;

/** Which page a draft means, and what the page says of itself. */
export async function resolveLink(given: ItemValues): Promise<Resolved> {
  const [from, url] = [LINK, ...Object.keys(given)]
    .map((name) => [name, webAddress(given[name])] as const)
    .find(([, at]) => at) ?? [null, null];
  if (!url) return { found: "none", why: "Paste the page's link: that is what says which page it is." };
  const said = Object.fromEntries(Object.entries(given).filter(([name]) => name === LINK || name !== from));
  const host = new URL(url).hostname.replace(/^www\./i, "");

  const page = await fetchUnfurl(url);
  const read = page?.title && !WALL.test(page.title.trim()) ? page : null;
  const title = read?.title ? headlineOf(read.title, read.siteName, host) : said[FIELDS.title]?.trim();
  if (!title)
    return { found: "none", why: `The page at ${host} couldn't be read. Say its headline and it can still be added.` };
  const site = read?.siteName && plain(read.siteName) !== plain(host) ? read.siteName : null;
  const format = new URL(url).pathname.match(FILE)?.[1].toLowerCase();
  const image = webAddress(read?.image);
  return {
    found: "one",
    values: {
      ...said,
      [LINK]: url,
      [FIELDS.external]: url,
      [FIELDS.title]: title,
      ...(read?.description && { [FIELDS.description]: shortened(read.description) }),
      ...(site && !webAddress(site) && { [FIELDS.site]: site }),
      ...(image && { [FIELDS.image]: image }),
      ...(format && { [FIELDS.format]: format }),
    },
    ...(!read && {
      note: "The page couldn't be read, so check its headline: it's as it was said, not as the page has it.",
    }),
  };
}

export function sameLink(values: ItemValues, item: { tags: string[][] }): boolean {
  return sameAddress(values[LINK], item.tags.find((t) => t[0] === LINK)?.[1]);
}

/** What says a list's item is of something on the web (NIP-73), beside the address it carries. */
export const linkMarks = (values: ItemValues): string[][] => (values[LINK]?.trim() ? [["k", "web"]] : []);

/** The list's items that may be this page: those naming its address, and those of its headline. */
export async function findLink(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const words = (values[FIELDS.title] ?? "").split(/\s+/).filter(Boolean);
  const [at, named] = await Promise.all([
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    loadItemsNaming(headers, waysWritten(values[LINK] ?? "")),
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    searchListItems(headers, words),
  ]);
  return [...at, ...named.filter((item) => !at.some((one) => one.id === item.id))];
}

/** What a person changes by hand on a link's draft, and what is said of the rest. */
export function linkEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    fields: [
      FIELDS.title,
      FIELDS.description,
      FIELDS.site,
      FIELDS.author,
      FIELDS.publishedAt,
      FIELDS.image,
      FIELDS.language,
      FIELDS.paywall,
    ],
    note: "These came from the page. For another page, tell me its link.",
  };
}

/** What a link's card draws (components/items/LinkDraft), with the address said again for relays. */
export const LINK_DRAWN: readonly string[] = [
  LINK,
  FIELDS.external,
  FIELDS.title,
  FIELDS.description,
  FIELDS.site,
  FIELDS.image,
  FIELDS.author,
  FIELDS.publishedAt,
  FIELDS.format,
  FIELDS.language,
  FIELDS.paywall,
];
