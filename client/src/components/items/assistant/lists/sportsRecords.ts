/**
 * What Wikidata says of a sport's teams and competitions, for the two lists that hold them (Sports
 * Teams, Sports Leagues): both are first filed from it, and both know a thing by its name, its
 * sport and its country together. A name alone is shared: Rangers are a football club in Glasgow
 * and a baseball team in Texas.
 */
import { otherNames, plain, sentence } from "@/components/items/assistant/lists/names";
import type { Resolved } from "@/lib/assistant";
import type { ItemValues } from "@/lib/listItem";
import { webAddress } from "@/lib/webAddress";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { logoOf, namesOf, readThings, searchThings, type Thing } from "@/services/wikidata";

/** The fields both lists have, by the one name. */
export const SHARED = {
  name: "name",
  description: "description",
  sport: "sport",
  country: "country",
  knownAs: "known-as",
  image: "image",
  website: "website",
} as const;

export const FACT = {
  kind: "P31",
  sport: "P641",
  country: "P17",
  /** The country a national side plays for. */
  playsFor: "P1532",
  league: "P118",
  site: "P856",
  logo: "P154",
  venue: "P115",
  seat: "P159",
  over: ["P576", "P582"],
} as const;

/** As many records as are worth reading: each is a long one. */
const MOST = 6;

/** Gone, by its one line alone: many such a record gives no date of its end. */
const GONE = /\b(former|defunct|disbanded|dissolved)\b|\b\d{4}\s*[-–]\s*\d{4}\b/i;

/** What a list takes of the things a name gives. */
export interface Wanted {
  /** What one is called when it is said that there is none: "sports team". */
  noun: string;
  /** What a record's one line says of such a thing, and of one that only has to do with it. */
  says: RegExp;
  unlike: RegExp;
  /** What Wikidata says such a thing is. */
  kinds: RegExp;
}

export interface Found {
  thing: Thing;
  name: string;
  kinds: string[];
  /** Every sport its record gives: a club of many sports is no one team. */
  sports: string[];
  country: string | null;
  city: string | null;
  /** The competitions it plays in now, by name. */
  leagues: string[];
}

/** The sport as the lists write it, whatever it was called. */
export function sportName(said: string | null | undefined): string | null {
  const name = said?.trim();
  if (!name) return null;
  return /^(association football|soccer|football)$/i.test(name) ? "Football" : sentence(name);
}

const NATIONS: readonly [string, RegExp][] = [
  ["England", /\bEngland\b|\bEnglish\b/],
  ["Scotland", /\bScotland\b|\bScottish\b/],
  ["Wales", /\bWales\b|\bWelsh\b/],
  ["Northern Ireland", /\bNorthern (Ireland|Irish)\b/],
];
/** British football is played by nation, which a record's country hides and its one line says. */
function countryName(country: string | null, sports: string[], description: string | null): string | null {
  if (country !== "United Kingdom" || !sports.includes("Football")) return country;
  return NATIONS.find(([, is]) => is.test(description ?? ""))?.[0] ?? country;
}

/** The things of that name a list is of, or null: Wikidata didn't answer. */
export async function recordsNamed(name: string, wanted: Wanted): Promise<Found[] | null> {
  const named = await searchThings(name);
  const things =
    named &&
    (await readThings(
      named
        .filter(
          ({ description: line }) => line && wanted.says.test(line) && !wanted.unlike.test(line) && !GONE.test(line),
        )
        .slice(0, MOST)
        .map((t) => t.id),
    ));
  if (!things) return null;
  const open = things.filter((t) => t.name && !FACT.over.some((over) => t.facts(over).length));
  const countries = (t: Thing) => (t.facts(FACT.playsFor).length ? t.facts(FACT.playsFor) : t.facts(FACT.country));
  const called = await namesOf(
    open.flatMap((t) => [
      ...t.facts(FACT.kind),
      ...countries(t),
      ...t.facts(FACT.sport).slice(0, 6),
      ...t.facts(FACT.league),
      ...t.facts(FACT.seat),
    ]),
  );
  const names = (ids: string[]) => ids.flatMap((id) => called.get(id) ?? []);
  // Said of it only where it is one: a league of two countries is of neither.
  const only = (ids: string[]) => (ids.length === 1 ? (called.get(ids[0]) ?? null) : null);
  return open.flatMap((thing) => {
    const kinds = names(thing.facts(FACT.kind));
    if (!kinds.some((k) => wanted.kinds.test(k)) || kinds.some((k) => wanted.unlike.test(k))) return [];
    const sports = [...new Set(names(thing.facts(FACT.sport)).map((s) => sportName(s)!))];
    return {
      thing,
      name: thing.name!,
      kinds,
      sports,
      country: countryName(only(countries(thing)), sports, thing.description),
      city: only(thing.facts(FACT.seat)),
      leagues: names(thing.facts(FACT.league)),
    };
  });
}

const listed = (one: Found, sport: string | null): ItemValues => ({
  [SHARED.name]: one.name,
  ...(sport && { [SHARED.sport]: sport }),
  ...(one.country && { [SHARED.country]: one.country }),
});

/** Which of a list's things a draft means, by its name and by the sport and country said with it. */
export async function resolveNamed(
  given: ItemValues,
  wanted: Wanted,
  /** The rest of what the list's item says, for the one it is. */
  rest: (one: Found, sport: string | null) => Promise<{ values: ItemValues; note?: string }>,
  /** What people call it, and what its other names are told apart by. */
  as: (name: string) => string = plain,
): Promise<Resolved> {
  const said = Object.fromEntries(Object.entries(given).filter(([, value]) => value.trim()));
  const name = said[SHARED.name]?.trim();
  if (!name || webAddress(name)) return { found: "none", why: `Say the ${wanted.noun}'s name.` };
  const sport = sportName(said[SHARED.sport]);
  const country = plain(said[SHARED.country]);

  const all = await recordsNamed(name, wanted);
  if (!all)
    return {
      found: "none",
      why: `Wikidata couldn't be reached just now, so the ${wanted.noun} can't be checked. Try again in a moment.`,
    };
  // Each narrows the rest only where it leaves something: a person may say "UK", or "hockey".
  const narrowed = (from: Found[], is: (one: Found) => boolean) => (from.some(is) ? from.filter(is) : from);
  // By every name it goes by, a record's own title no better than the rest: "Real Madrid" titles a
  // small club in Argentina, and the one in Madrid is titled by its full name.
  const goesBy = narrowed(all, (one) => [one.name, ...one.thing.aliases].some((n) => as(n) === as(name)));
  const ofSport = narrowed(goesBy, (one) => !!sport && one.sports.some((s) => plain(s) === plain(sport)));
  // A club of many sports stands aside for its own team of one, and for no other country's.
  const many = (one: Found) => one.sports.length > 1 || one.kinds.some((k) => /multi-?\s?sport/i.test(k));
  const single = ofSport.filter((one) => !many(one) || !ofSport.some((o) => !many(o) && o.country === one.country));
  const ofCountry = narrowed(single, (one) => !!country && plain(one.country) === country);
  // One picked of several is said in full: its title then tells it from its club's other sides.
  const meant = narrowed(ofCountry, (one) => !!sport && !!country && plain(one.name) === plain(name));

  if (!meant.length) {
    const { [SHARED.website]: website, [SHARED.sport]: _sport, ...others } = said;
    if (!sport || !country || !webAddress(website))
      return {
        found: "none",
        why: `No ${wanted.noun} called ${name} was found. Say its sport, country and website, and it can still be added.`,
      };
    return {
      found: "one",
      values: { ...others, [SHARED.sport]: sport, [SHARED.website]: webAddress(website)! },
      note: `Wikidata has no record of this ${wanted.noun}, so this is only what you said of it.`,
    };
  }

  const sportOf = (one: Found) =>
    one.sports.length < 2 ? (one.sports[0] ?? sport) : (one.sports.find((s) => plain(s) === plain(sport)) ?? null);
  const each = [...new Map(meant.map((one) => [addressOf(listed(one, sportOf(one))), one])).values()];
  if (each.length > 1) return { found: "several", choices: each.map((one) => listed(one, sportOf(one))) };

  const [one] = each;
  if (one.sports.length > 1 && !sportOf(one))
    return {
      found: "none",
      why: `${one.name} plays several sports (${one.sports.join(", ").toLowerCase()}). Say which of them.`,
    };
  return drafted(one, sportOf(one), await rest(one, sportOf(one)), as);
}

/** Its own front page, of all its record gives: on the site most of them are on, one section's or language's last. */
function siteOf(said: string[]): string | null {
  const urls = said.flatMap((one) => webAddress(one) ?? []).map((url) => new URL(url));
  const on = (host: string) => urls.filter((url) => url.host === host).length;
  const [best] = urls.sort((a, b) => on(b.host) - on(a.host) || a.pathname.length - b.pathname.length);
  return best ? webAddress(best.href) : null;
}

async function drafted(
  one: Found,
  sport: string | null,
  { values, note }: { values: ItemValues; note?: string },
  as: (name: string) => string,
): Promise<Resolved> {
  const { thing, name } = one;
  const [file] = thing.facts(FACT.logo);
  const image = file ? await logoOf(file) : null;
  const website = siteOf(thing.facts(FACT.site));
  const others = otherNames(thing, [name, ...Object.values(values)], as);
  return {
    found: "one",
    values: {
      ...listed(one, sport),
      ...(thing.description && { [SHARED.description]: sentence(thing.description) }),
      ...values,
      ...(others && { [SHARED.knownAs]: others }),
      ...(image && { [SHARED.image]: image }),
      ...(website && { [SHARED.website]: website }),
    },
    ...(note && { note }),
  };
}

/** Where an item of either list sits: at its name, sport and country, as the lists' own items do. */
export function addressOf(values: ItemValues): string | null {
  if (!values[SHARED.name]?.trim()) return null;
  const slug = [SHARED.name, SHARED.sport, SHARED.country]
    .map((field) => values[field]?.trim())
    .filter(Boolean)
    .join(" ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || null;
}

const valueOf = (item: { tags: string[][] }, name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;

/** Every name an item goes by, set plain. `also` are the fields that hold one. */
export function itemNames(item: { tags: string[][] }, also: readonly string[] = []): string[] {
  return [SHARED.name, SHARED.knownAs, ...also].flatMap((field) => (valueOf(item, field) ?? "").split(",")).map(plain);
}

/** Whether an item is of this thing: a name of its own, and the same sport and country where both say. */
export function sameOf(values: ItemValues, item: { tags: string[][] }, also: readonly string[] = []): boolean {
  const agree = (field: string) => {
    const [a, b] = [plain(values[field]), plain(valueOf(item, field))];
    return !a || !b || a === b;
  };
  const name = plain(values[SHARED.name]);
  return !!name && itemNames(item, also).includes(name) && agree(SHARED.sport) && agree(SHARED.country);
}

/** The list's items that may be this thing: at its address, and of its name. */
export async function findOf(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const at = addressOf(values);
  const words = (values[SHARED.name] ?? "").split(/\s+/).filter(Boolean);
  const [there, named] = await Promise.all([
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    loadItemsAt(headers, at ? [at] : []),
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    searchListItems(headers, words),
  ]);
  return [...there, ...named.filter((item) => !there.some((one) => one.id === item.id))];
}

/** What tells it from another of its name: its sport, and where it is from. */
export const apartOf = (values: ItemValues): string =>
  [values[SHARED.sport], values[SHARED.country]]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");

/** One of several, said so it can be told from the others: "Rangers F.C. · Football · Scotland". */
export const choiceOf = (values: ItemValues): string =>
  [values[SHARED.name]?.trim(), apartOf(values)].filter(Boolean).join(" · ");
