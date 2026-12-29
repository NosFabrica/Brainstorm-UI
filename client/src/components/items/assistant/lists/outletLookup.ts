/**
 * What the assistant knows of News Outlets: an outlet is its site, whatever it is called, so its
 * site is found before it is drafted: on Wikidata, where the list was first filed from, by its
 * name or by what its site calls itself. An item drafted here is written as those are, and sits
 * where they do: at its site's name.
 *
 * Wikidata answers a name with everything of that name: papers in three countries, a river, an
 * album. Which of them carry news, and which of those was meant, is decided here.
 */
import { headlineOf } from "@/components/items/assistant/lists/linkLookup";
import { OUTLET_FIELDS as FIELDS } from "@/components/items/outlet";
import type { Resolved } from "@/lib/assistant";
import type { ItemValues } from "@/lib/listItem";
import { sameAddress, webAddress } from "@/lib/webAddress";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { fetchUnfurl } from "@/services/unfurl";
import { logoOf, namesOf, readThings, searchThings, type Thing } from "@/services/wikidata";

/** The outlet's site: the field two items are the same outlet by. */
export const SITE = FIELDS.website;

/** What a record's one line says of a thing that may carry news. */
const NEWS =
  /news|journal|press\b|media|broadcast|radio|television|\btv\b|channel|magazine|periodical|daily|weekly|tabloid|publication|publisher/i;
/** Not a site an outlet is read at: one on Tor, or a library's copies of a paper. */
const UNOPENED =
  /\.onion$|hemeroteca|proquest|oclc\.org|newsbank|hathitrust|bnf\.fr|nla\.gov\.au|archive\.org|jstor|books\.google/i;
/** As many records as are worth reading: each is a long one. */
const MOST = 6;
/** The list's kinds of outlet, most telling first: a channel with a news site is a broadcaster. */
const TYPES: readonly [string, RegExp][] = [
  ["Broadcaster", /broadcast|television|radio|channel|cable news/i],
  ["Newspaper", /^(?!online ).*newspaper|tabloid|gazette/i],
  ["News agency", /news agency|newswire/i],
  ["Magazine", /magazine/i],
  ["News site", /news website|online newspaper|news portal|news site|website|news|journalis|media/i],
];
const P = {
  kind: "P31",
  site: "P856",
  country: "P17",
  origin: "P495",
  language: "P407",
  logo: "P154",
  closed: ["P576", "P582"],
} as const;

const plain = (said: string | null | undefined): string =>
  (said ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const hostOf = (url: string) => new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
const frontPage = (url: string) => webAddress(new URL(url).origin)!;
const depth = (url: string) => new URL(url).pathname.replace(/\/$/, "").length;

/** A language's code, by its name in English: the list's items carry the code. */
let codes: Map<string, string> | null = null;
function languageCode(name: string): string | null {
  if (!codes) {
    codes = new Map();
    const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
    const letters = [..."abcdefghijklmnopqrstuvwxyz"];
    // Names two codes share are the first's: the second is an old one ("iw" of "he").
    for (const code of letters.flatMap((a) => letters.map((b) => a + b))) {
      const called = names.of(code)?.toLowerCase();
      if (called && !codes.has(called)) codes.set(called, code);
    }
  }
  return codes.get(name.toLowerCase()) ?? null;
}

/** An outlet as its record has it, before its logo is looked at. */
interface Found {
  thing: Thing;
  name: string;
  site: string;
  /** Its place among TYPES: the lower, the more telling. */
  rank: number;
  country: string | null;
  language: string | null;
}

/** Those of the records that are of an outlet still going, with a site anyone can open. */
async function outletsOf(things: Thing[]): Promise<Found[]> {
  const open = things.filter((t) => t.name && !P.closed.some((over) => t.facts(over).length));
  const countries = (t: Thing) => (t.facts(P.country).length ? t.facts(P.country) : t.facts(P.origin));
  const called = await namesOf(open.flatMap((t) => [...t.facts(P.kind), ...countries(t), ...t.facts(P.language)]));
  const only = (ids: string[]) => (ids.length === 1 ? (called.get(ids[0]) ?? null) : null);
  return open.flatMap((thing) => {
    const [site] = thing
      .facts(P.site)
      .flatMap((said) => webAddress(said) ?? [])
      .filter((url) => !UNOPENED.test(hostOf(url)))
      .sort((a, b) => depth(a) - depth(b));
    const kinds = thing.facts(P.kind).flatMap((id) => called.get(id) ?? []);
    const rank = TYPES.findIndex(([, is]) => kinds.some((kind) => is.test(kind)));
    if (!site || rank < 0) return [];
    const language = only(thing.facts(P.language));
    return {
      thing,
      name: thing.name!,
      site,
      rank,
      country: only(countries(thing)),
      language: language && languageCode(language),
    };
  });
}

/** One of each site: a paper and its own website's record are one outlet, the paper. */
function oneOfEach(found: Found[]): Found[] {
  const best = new Map<string, Found>();
  for (const one of found) {
    const at = outletAddress({ [SITE]: one.site })!;
    const had = best.get(at);
    if (!had || one.rank < had.rank) best.set(at, one);
  }
  return [...best.values()];
}

/** The outlets Wikidata has given, by site: one picked from the choices is known by it. */
const seen = new Map<string, Found>();

/** The outlets a name gave, or null: Wikidata didn't answer. */
async function outletsNamed(name: string): Promise<Found[] | null> {
  const named = await searchThings(name);
  const things =
    named &&
    (await readThings(
      named
        .filter((t) => NEWS.test(t.description ?? ""))
        .slice(0, MOST)
        .map((t) => t.id),
    ));
  if (!things) return null;
  const found = oneOfEach(await outletsOf(things));
  for (const one of found) seen.set(one.site, one);
  return found;
}

/** Other names it goes by, as many as a line holds: no web address, no slogan. */
function otherNames({ thing, name }: Found): string {
  const heard = new Set([plain(name)]);
  return thing.aliases
    .filter((a) => a.length <= 40 && !/[,:;()]|\S\.[a-z]{2,}$/i.test(a) && !heard.has(plain(a)) && heard.add(plain(a)))
    .slice(0, 5)
    .join(", ");
}

const sentence = (said: string) => said.charAt(0).toUpperCase() + said.slice(1);

async function drafted(found: Found, said: ItemValues): Promise<Resolved> {
  const [file] = found.thing.facts(P.logo);
  const image = file ? await logoOf(file) : null;
  const others = otherNames(found);
  const { description } = found.thing;
  return {
    found: "one",
    values: {
      ...said,
      [FIELDS.name]: found.name,
      [SITE]: found.site,
      ...(description && { [FIELDS.description]: sentence(description) }),
      [FIELDS.type]: TYPES[found.rank][0],
      ...(found.country && { [FIELDS.country]: found.country }),
      ...(found.language && { [FIELDS.language]: found.language }),
      ...(others && { [FIELDS.knownAs]: others }),
      ...(image && { [FIELDS.image]: image }),
    },
  };
}

const UNREACHED: Resolved = {
  found: "none",
  why: "Wikidata couldn't be reached just now, so the outlet can't be checked. Try again in a moment.",
};

/** The outlet of a site, by what the site calls itself and by what the person called it. */
async function ofSite(link: string, said: ItemValues): Promise<Resolved> {
  const front = frontPage(link);
  // The page given, which may be an outlet's own part of a bigger site, then the site's front page.
  const here = (found: Found) => sameAddress(found.site, link) || sameAddress(found.site, front);
  const page = await fetchUnfurl(front);
  const host = hostOf(link);
  const site = page?.siteName && plain(page.siteName) !== plain(host) ? page.siteName : null;
  const title = page?.title ? headlineOf(page.title, page.siteName, host) : null;
  const names = [...new Set([said[FIELDS.name]?.trim(), site, title, host].filter((name): name is string => !!name))];
  let asked = false;
  for (const name of names) {
    const found = await outletsNamed(name);
    asked ||= !!found;
    const its = found?.find((one) => sameAddress(one.site, link)) ?? found?.find(here);
    if (its) return drafted(its, said);
  }
  if (names.length && !asked) return UNREACHED;
  const name = said[FIELDS.name]?.trim() || site;
  if (!name)
    return { found: "none", why: `The site at ${host} doesn't say what it is called. Say the outlet's name too.` };
  return {
    found: "one",
    values: {
      ...said,
      [FIELDS.name]: name,
      [SITE]: front,
      ...(page?.description && { [FIELDS.description]: page.description.slice(0, 300) }),
    },
    note: "Wikidata has no record of an outlet at this site, so this is only what the site says of itself.",
  };
}

/** Which outlet a draft means: the one at its site, else the one of its name and where it is from. */
export async function resolveOutlet(given: ItemValues): Promise<Resolved> {
  const from = [SITE, FIELDS.name].find((name) => webAddress(given[name]));
  const link = from ? webAddress(given[from]) : null;
  const said = Object.fromEntries(Object.entries(given).filter(([name]) => name !== from));
  if (link) {
    const known = [...seen.values()].find((one) => sameAddress(one.site, link));
    return known ? drafted(known, said) : ofSite(link, said);
  }

  const name = said[FIELDS.name]?.trim();
  if (!name) return { found: "none", why: "Say the outlet's name, or paste its website." };
  const found = await outletsNamed(name);
  if (!found) return UNREACHED;
  const its = (one: Found) => [one.name, ...one.thing.aliases].some((n) => plain(n) === plain(name));
  const exact = found.filter((one) => plain(one.name) === plain(name));
  const near = exact.length ? exact : found.some(its) ? found.filter(its) : found;
  const country = plain(said[FIELDS.country]);
  const there = country ? near.filter((one) => plain(one.country) === country) : [];
  const meant = there.length ? there : near;
  if (!meant.length)
    return {
      found: "none",
      why: `No news outlet called ${name} was found. Paste its website and it can still be added.`,
    };
  if (meant.length === 1) return drafted(meant[0], said);
  return {
    found: "several",
    choices: meant.map((one) => ({
      [FIELDS.name]: one.name,
      ...(one.country && { [FIELDS.country]: one.country }),
      [SITE]: one.site,
    })),
  };
}

/** Where an outlet's item sits: at its site's name, as the list's own items do. */
export function outletAddress(values: ItemValues): string | null {
  const site = webAddress(values[SITE]);
  if (!site) return null;
  return plain(hostOf(site) + new URL(site).pathname).replace(/ /g, "-");
}

export function sameOutlet(values: ItemValues, item: { tags: string[][] }): boolean {
  const theirs = (name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;
  if (sameAddress(values[SITE], theirs(SITE))) return true;
  // Its site has moved since it was listed. The name alone says nothing: names are shared.
  const [name, country] = [plain(values[FIELDS.name]), plain(values[FIELDS.country])];
  return !!name && !!country && name === plain(theirs(FIELDS.name)) && country === plain(theirs(FIELDS.country));
}

/** The list's items that may be this outlet: at its site's name, and of its name. */
export async function findOutlet(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const at = outletAddress(values);
  const words = (values[FIELDS.name] ?? "").split(/\s+/).filter(Boolean);
  const [there, named] = await Promise.all([
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    loadItemsAt(headers, at ? [at] : []),
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    searchListItems(headers, words),
  ]);
  return [...there, ...named.filter((item) => !there.some((one) => one.id === item.id))];
}

/** An outlet among its namesakes: its name, and where it is from. */
export const outletChoice = (values: ItemValues): string =>
  [values[FIELDS.name], values[FIELDS.country] ?? (values[SITE] && hostOf(values[SITE]))]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");

/** What a person changes by hand on an outlet's draft, and what is said of the rest. */
export function outletEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    fields: [FIELDS.description, FIELDS.type, FIELDS.country, FIELDS.language, FIELDS.knownAs, FIELDS.image],
    note: "The name and website say which outlet it is. For another, ask for it by name.",
  };
}

/** What an outlet's card draws (components/items/OutletDraft). */
export const OUTLET_DRAWN: readonly string[] = Object.values(FIELDS);
