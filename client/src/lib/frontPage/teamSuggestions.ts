/**
 * What the Teams field offers as a reader types: teams from the Sports Teams list whose
 * name matches. Only ever an offer; a reader can still add any name they type.
 */
export interface Team {
  name: string;
  sport?: string;
  country?: string;
  /** Nicknames and short names, as the list writes them: joined with commas. */
  knownAs?: string;
}

/** Lower case, accents off, so "koln" finds "Köln". */
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** A name as words; an abbreviation reads as one ("F.C." is "fc"). */
const words = (s: string) =>
  plain(s)
    .replace(/\./g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** A team as the field offers it; the shape `ListField` takes as a suggestion. */
export interface TeamSuggestion {
  name: string;
  line?: string;
}

export function suggestTeams(teams: readonly Team[], text: string, most = 6): TeamSuggestion[] {
  const typed = plain(text).trim();
  if (typed.length < 2) return [];
  const asked = words(typed);
  const has = (t: Team) => asked.every((a) => words(`${t.name} ${t.knownAs ?? ""}`).some((w) => w.startsWith(a)));
  const leads = (t: Team) => plain(t.name).startsWith(typed);
  const found = teams.filter(has);
  return [...found.filter(leads), ...found.filter((t) => !leads(t))].slice(0, most).map((t) => {
    const line = [t.sport, t.country].filter(Boolean).join(" · ");
    return line ? { name: t.name, line } : { name: t.name };
  });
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
    if (sport) team.sport = sport;
    if (country) team.country = country;
    if (knownAs) team.knownAs = knownAs;
    return team;
  });
}
