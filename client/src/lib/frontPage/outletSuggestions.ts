/**
 * What the Outlets field offers as a reader types: outlets from the News Outlets list whose
 * name, other names or site match. Only ever an offer: a reader can also type the address of
 * a site the list doesn't have.
 */
import { siteOf, type Outlet } from "./readerSettings";
import { plain, words } from "./teamSuggestions";

/** An outlet as the list has it. */
export interface ListedOutlet extends Outlet {
  /** What kind of outlet it is, as the list says: "Newspaper". */
  type?: string;
  country?: string;
  /** Other names it goes by, as the list writes them: joined with commas. */
  knownAs?: string;
}

/** A list item, as far as this reads it. */
interface Item {
  pubkey: string;
  tags: string[][];
}

const field = (item: Item, name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || undefined;

/**
 * The News Outlets list's items, as outlets to offer: only the ones its own author filed,
 * since anyone can file an item under a list, and only the ones with a name and a site, the
 * site being what a paper searches for.
 */
export function outletsFromItems(items: readonly Item[], author: string): ListedOutlet[] {
  const out: ListedOutlet[] = [];
  for (const item of items) {
    if (item.pubkey !== author) continue;
    const name = field(item, "name");
    const site = siteOf(field(item, "website") ?? "");
    if (!name || !site) continue;
    const outlet: ListedOutlet = { name, site };
    const type = field(item, "type");
    const country = field(item, "country");
    const knownAs = field(item, "known-as");
    if (type) outlet.type = type;
    if (country) outlet.country = country;
    if (knownAs) outlet.knownAs = knownAs;
    out.push(outlet);
  }
  return out;
}

/** Whether two hosts are one site: the same, or one a part of the other ("news.sky.com" and "sky.com"). */
const sameSite = (a: string, b: string) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

/** An outlet as the field offers it; the shape `ListField` takes as a suggestion. */
export interface OutletSuggestion {
  name: string;
  line: string;
}

export function suggestOutlets(outlets: readonly ListedOutlet[], text: string, most = 6): OutletSuggestion[] {
  const typed = plain(text).trim();
  if (typed.length < 2) return [];
  const asked = words(typed);
  // A site's own name is a word too: "nytimes" finds nytimes.com.
  const heard = (o: ListedOutlet) => [...words(`${o.name} ${o.knownAs ?? ""}`), ...o.site.split(".")];
  const site = siteOf(text);
  const has = (o: ListedOutlet) =>
    (site !== null && sameSite(o.site, site)) || asked.every((a) => heard(o).some((w) => w.startsWith(a)));
  const leads = (o: ListedOutlet) => plain(o.name).startsWith(typed);
  const found = outlets.filter(has);
  return [...found.filter(leads), ...found.filter((o) => !leads(o))].slice(0, most).map((o) => ({
    name: o.name,
    // The site is what a paper will look for, so it is always shown.
    line: [o.type, o.country, o.site].filter(Boolean).join(" · "),
  }));
}

/**
 * What a pick, or what a reader typed, is saved as (./readerSettings `Outlet`): the listed
 * outlet of that name, or the site at a typed address, called what the list calls it or, for
 * a site the list doesn't have, by the site itself. Null for anything else: a paper can only
 * look for an outlet it has a site for.
 */
export function outletFor(text: string, outlets: readonly ListedOutlet[]): Outlet | null {
  const typed = plain(text).trim();
  const named = outlets.find((o) => plain(o.name) === typed);
  if (named) return { site: named.site, name: named.name };
  const site = siteOf(text);
  if (!site) return null;
  return { site, name: outlets.find((o) => o.site === site)?.name ?? site };
}
