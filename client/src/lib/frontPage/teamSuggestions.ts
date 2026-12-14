/**
 * What the Teams field offers as a reader types: teams from the Sports Teams list whose
 * name matches. Only ever an offer; a reader can still add any name they type.
 */
export interface Team {
  name: string;
  sport?: string;
  country?: string;
  /** The name people use for it, where the list gives one ("Lyon" for Olympique Lyonnais). */
  commonName?: string;
  /** Nicknames and short names, as the list writes them: joined with commas. */
  knownAs?: string;
}

/** Lower case, accents off, so "koln" finds "Köln". */
export const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** A name as words; an abbreviation reads as one ("F.C." is "fc"). */
export const words = (s: string) =>
  plain(s)
    .replace(/\./g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A team as the field offers it; the shape `ListField` takes as a suggestion. */
export interface TeamSuggestion {
  name: string;
  line?: string;
  /** What pressing it adds, where that isn't the name (`written`). */
  adds?: string;
}

/**
 * What stands in where the list gives a team no `commonName`.
 * A team's name as people write it, which is what a paper searches for (lib/frontPage/interests
 * `isAbout` wants the words in a row): the list's formal name without the trailing "F.C." an
 * encyclopedia gives a club and no post does, and with dotted initials closed up ("DC United").
 */
export function written(name: string): string {
  const short = name.replace(/\s+(?:A\.)?F\.C\.$/i, "").trim() || name;
  // Initials with dots ("D.C.") never match either: a search reads them as loose letters.
  return short.replace(/(?<![\p{L}\p{N}])(?:\p{L}\.){2,}/gu, (dotted) => dotted.replace(/\./g, ""));
}

export function suggestTeams(teams: readonly Team[], text: string, most = 6): TeamSuggestion[] {
  const typed = plain(text).trim();
  if (typed.length < 2) return [];
  const asked = words(typed);
  const has = (t: Team) =>
    asked.every((a) => words(`${t.name} ${t.commonName ?? ""} ${t.knownAs ?? ""}`).some((w) => w.startsWith(a)));
  const leads = (t: Team) => plain(t.name).startsWith(typed);
  const found = teams.filter(has);
  return [...found.filter(leads), ...found.filter((t) => !leads(t))].slice(0, most).map((t) => {
    const line = [t.sport, t.country].filter(Boolean).join(" · ");
    const adds = t.commonName ?? written(t.name);
    return { name: t.name, ...(line ? { line } : {}), ...(adds !== t.name ? { adds } : {}) };
  });
}

/**
 * Whether a name is one the list holds for a team: what picking it adds, its name on the
 * list, or a name it is also known as. Such a name is spelled as the list spells it, so a
 * week with nothing about it is a quiet week and not a typing slip.
 */
export function isListed(teams: readonly Team[], name: string): boolean {
  const asked = plain(name).trim();
  if (!asked) return false;
  return teams.some((t) =>
    [t.name, t.commonName ?? written(t.name), ...(t.knownAs?.split(",") ?? [])].some((n) => plain(n).trim() === asked),
  );
}

/** A list item, as far as this reads it. */
interface Item {
  pubkey: string;
  tags: string[][];
}

const field = (item: Item, name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || undefined;

/**
 * The Sports Teams list's items, as teams to offer: only the ones its own author filed, since
 * anyone can file an item under a list, and only the ones with a name.
 */
export function teamsFromItems(items: readonly Item[], author: string): Team[] {
  const own = items.filter((item) => item.pubkey === author && field(item, "name"));
  return own.map((item) => {
    const team: Team = { name: field(item, "name") ?? "" };
    const sport = field(item, "sport");
    const country = field(item, "country");
    const knownAs = field(item, "known-as");
    const commonName = field(item, "common-name");
    if (commonName) team.commonName = commonName;
    if (sport) team.sport = sport;
    if (country) team.country = country;
    if (knownAs) team.knownAs = knownAs;
    return team;
  });
}
