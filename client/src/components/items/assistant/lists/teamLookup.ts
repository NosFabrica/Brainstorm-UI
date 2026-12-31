/**
 * What the assistant knows of Sports Teams: a team is found on Wikidata by any name it goes by, and
 * is written as the list's own items are (lists/sportsRecords). The league it plays in is looked for
 * on Sports Leagues, and linked to only as an item there.
 */
import { plain } from "@/components/items/assistant/lists/names";
import type { Beside } from "@/components/items/assistant/lists/readyLists";
import {
  FACT,
  addressOf,
  resolveNamed,
  sameOf,
  type Found,
  type Wanted,
} from "@/components/items/assistant/lists/sportsRecords";
import { TEAM_FIELDS as FIELDS } from "@/components/items/sportsTeam";
import { conceptOfView } from "@/config/dictionary";
import type { Resolved } from "@/lib/assistant";
import { parseCoordinate } from "@/lib/dlistFields";
import { encodeGeohash } from "@/lib/geohash";
import type { ItemValues } from "@/lib/listItem";
import { searchListItems } from "@/services/dictionary";
import { readThings } from "@/services/wikidata";

const WANTED: Wanted = {
  noun: "sports team",
  says: /club|team|franchise|football|soccer|hockey|basketball|baseball|rugby|cricket|volleyball|handball/i,
  // A club's second side is not the team its name means; nor is a match it played, or its ground.
  unlike:
    /season|reserve|fictional|\bmatch\b|video game|player|footballer|coach|album|award|stadium|league system|\bcup\b|rivalry|supporters/i,
  kinds: /club|team|franchise/i,
};

/** As exact as a home ground's place is given, and the wider cells it is also filed under. */
const CELLS = [9, 6, 5, 4];

/** The words of a club's formal name that nobody says: its legal form, a founding year. */
const FORM = new Set(
  (
    "fc afc cf sc ac as ss ssc us rc rcd cfc bc ud sv osc sco aj ogc es acf tsg fsv cd sd ca sl gd cs ec cr se fr fbpa " +
    "club clube sociedade esportiva associacao de futbol futebol esporte calcio balompie football association"
  ).split(" "),
);
const wordsOf = (name: string) => plain(name.replace(/[.'’]/g, "")).split(" ").filter(Boolean);
/** A name without those words: "S.L. Benfica", "SL Benfica" and "Benfica" are one. */
const core = (name: string) => {
  const words = wordsOf(name);
  return words.filter((w) => !FORM.has(w) && !/^\d+$/.test(w)).join(" ") || words.join(" ");
};
/** What people call the team: its name with only such words left out, where they are known to write it. */
function commonName({ name, thing }: Found): string | null {
  const full = wordsOf(name);
  return (
    thing.aliases
      .filter((alias) => {
        const words = wordsOf(alias);
        let at = 0;
        const dropped = full.filter((w) => (words[at] === w ? (at++, false) : true));
        return words.length < full.length && at === words.length && core(alias) === core(name) && !!dropped.length;
      })
      .sort((a, b) => wordsOf(b).length - wordsOf(a).length)[0] ?? null
  );
}

const notListed = (league: string) => `${league} isn't on Sports Leagues yet: it can be added there too.`;

/** The first of a team's competitions that is on Sports Leagues, by address; null when none is. */
async function leagueItem(names: string[], sport: string | null): Promise<string | null> {
  const list = conceptOfView("league");
  if (!list) return null;
  const author = parseCoordinate(list)?.pubkey;
  for (const name of names) {
    // eslint-disable-next-line no-restricted-syntax -- relay probe: which league is it, asked before a draft the person signs
    const items = await searchListItems([list], name.split(/\s+/));
    const its = items.filter((item) => sameOf({ name, ...(sport && { sport }) }, item));
    // The list's own author's item of a league, before anyone else's of the same.
    const item = its.find((i) => i.pubkey === author) ?? its[0];
    const d = item?.tags.find((t) => t[0] === "d")?.[1];
    if (d) return `${item.kind}:${item.pubkey}:${d}`;
  }
  return null;
}

/** Which team a draft means, with its league, its home and where that is. */
export function resolveTeam(given: ItemValues): Promise<Resolved> {
  // A league is said by name: its address on the list is found, never taken from what was said.
  const { [FIELDS.league]: _said, [FIELDS.spot]: _spot, ...said } = given;
  return resolveNamed(
    said,
    WANTED,
    async (one, sport) => {
      const [home, ...more] = one.thing.facts(FACT.venue);
      const [league, ground] = await Promise.all([
        leagueItem(one.leagues, sport).catch(() => undefined),
        home && !more.length ? readThings([home]).then((read) => read?.[0] ?? null) : null,
      ]);
      const common = commonName(one);
      return {
        values: {
          ...(league && { [FIELDS.league]: league }),
          ...(one.city && { [FIELDS.city]: one.city }),
          ...(ground?.name && { [FIELDS.venue]: ground.name }),
          ...(ground?.spot && { [FIELDS.spot]: encodeGeohash(ground.spot.lat, ground.spot.lon, CELLS[0]) }),
          ...(common && { [FIELDS.commonName]: common }),
        },
        ...(league === undefined && {
          note: "Sports Leagues couldn't be read just now, so this doesn't link to the team's league.",
        }),
        ...(league === null && one.leagues.length && { note: notListed(one.leagues[0]) }),
      };
    },
    core,
  );
}

/**
 * A team whose league is drafted or published in the same conversation: it links to the league once
 * that is published. A link to a draft would lead nowhere.
 */
export function takeLeague(
  draft: { values: ItemValues; note?: string },
  leagues: Beside[],
): { values: ItemValues; note?: string } {
  const { values, note } = draft;
  if (values[FIELDS.league]) return draft;
  const league = leagues.find((l) => note?.includes(notListed(l.values[FIELDS.name]?.trim() ?? "")));
  if (!league) return draft;
  const name = league.values[FIELDS.name].trim();
  if (league.at) {
    const left = note!.replace(notListed(name), "").trim();
    return { values: { ...values, [FIELDS.league]: league.at }, note: left || undefined };
  }
  const first = `${name} isn't on Sports Leagues yet: publish its draft first, and this will link to it.`;
  return { values, note: note!.replace(notListed(name), first) };
}

export const teamAddress = addressOf;
export const sameTeam = (values: ItemValues, item: { tags: string[][] }) => sameOf(values, item, [FIELDS.commonName]);

/** The wider cells of where a team plays, beside its ground's own: a map asking by area finds it by them. */
export function teamCells(values: ItemValues): string[][] {
  const spot = values[FIELDS.spot]?.trim() ?? "";
  return CELLS.slice(1).flatMap((length) => (spot.length > length ? [[FIELDS.spot, spot.slice(0, length)]] : []));
}

/** What a person changes by hand on a team's draft, and what is said of the rest. */
export function teamEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    fields: [
      FIELDS.description,
      FIELDS.commonName,
      FIELDS.knownAs,
      FIELDS.city,
      FIELDS.venue,
      FIELDS.website,
      FIELDS.image,
    ],
    note: "The name, sport and country say which team it is. For another, ask for it by name.",
  };
}

/** What a team's card draws (components/items/TeamDraft), its ground's cell being where its venue is. */
export const TEAM_DRAWN: readonly string[] = Object.values(FIELDS);
