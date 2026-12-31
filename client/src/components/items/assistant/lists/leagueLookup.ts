/**
 * What the assistant knows of Sports Leagues: a league, a cup or a tournament is found on Wikidata
 * by its name or its initials, and is written as the list's own items are (lists/sportsRecords).
 */
import {
  addressOf,
  resolveNamed,
  sameOf,
  type Found,
  type Wanted,
} from "@/components/items/assistant/lists/sportsRecords";
import { LEAGUE_FIELDS as FIELDS } from "@/components/items/sportsLeague";
import type { Resolved } from "@/lib/assistant";
import type { ItemValues } from "@/lib/listItem";

const WANTED: Wanted = {
  noun: "league",
  says: /league|competition|championship|\bcup\b|tournament|division|conference|series|sport|football|rugby|hockey/i,
  unlike:
    /season|\bedition|award|trophy|player|\bmatch\b|game\b|playoffs|qualif|\bteam\b|\bclub\b|sponsor|broadcast|\bjury|album/i,
  kinds: /league|competition|championship|\bcup\b|tournament|division|association/i,
};
/** What kind of competition, the most telling first. */
const FORMATS: readonly [string, RegExp][] = [
  ["League", /league/i],
  ["Cup", /\bcup\b/i],
  ["Tournament", /tournament|championship/i],
];

export function resolveLeague(given: ItemValues): Promise<Resolved> {
  return resolveNamed(given, WANTED, async ({ kinds, thing, name }: Found) => {
    const formatIn = (...said: (string | null)[]) => FORMATS.find(([, is]) => said.some((s) => is.test(s ?? "")))?.[0];
    // What it is recorded as, then what its one line says: a tournament may be called a league.
    const format = formatIn(...kinds) ?? formatIn(thing.description) ?? formatIn(name);
    return { values: { ...(format && { [FIELDS.format]: format }) } };
  });
}

export const leagueAddress = addressOf;
export const sameLeague = (values: ItemValues, item: { tags: string[][] }) => sameOf(values, item);

/** What a person changes by hand on a league's draft, and what is said of the rest. */
export function leagueEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    fields: [FIELDS.description, FIELDS.format, FIELDS.knownAs, FIELDS.website, FIELDS.image],
    note: "The name, sport and country say which league it is. For another, ask for it by name.",
  };
}

/** What a league's card draws (components/items/LeagueDraft). */
export const LEAGUE_DRAWN: readonly string[] = Object.values(FIELDS);
