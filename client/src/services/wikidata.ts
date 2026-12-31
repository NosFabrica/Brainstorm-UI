/**
 * Facts from Wikidata, the free database of what things are: for the assistant's News Outlets,
 * Sports Teams and Sports Leagues, whose items were first filed from it.
 *
 * Asked of our own origin (`GET /wikidata/search?q=…`, `/wikidata/things?ids=…`, `/wikidata/names?ids=…`,
 * `/wikidata/picture?file=…`), which nginx proxies to www.wikidata.org and caches, never of
 * Wikidata from the person's browser: the link-preview rule (services/unfurl). In development Vite
 * proxies the same paths. Asked only when someone adds a thing.
 */

/** A thing a name gave, before its record is read. */
export interface NamedThing {
  id: string;
  /** What it is, in a few words: "Spanish newspaper". */
  description: string | null;
}

export interface Thing {
  id: string;
  name: string | null;
  description: string | null;
  aliases: string[];
  /** What a property of it says today: an address, a file's name, or the id of another thing. */
  facts: (property: string) => string[];
  /** Where it is, for a place. */
  spot: { lat: number; lon: number } | null;
}

interface Claim {
  rank?: string;
  mainsnak?: { datavalue?: { value?: unknown } };
  qualifiers?: Record<string, unknown>;
}
type Said = Record<string, { value?: unknown }>;
interface Entity {
  labels?: Said;
  descriptions?: Said;
  aliases?: Record<string, { value?: unknown }[]>;
  claims?: Record<string, Claim[]>;
}

const TIMEOUT_MS = 8000;
/** Said of a fact that has stopped being so. */
const ENDED = "P582";
/** A logo wider than this for its height is a wordmark, which a square frame shows nothing of. */
const WIDEST = 2;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

async function ask<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`/wikidata/${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

/** The things of that name, or null: Wikidata didn't answer. */
export async function searchThings(words: string): Promise<NamedThing[] | null> {
  const answer = await ask<{ search?: { id?: unknown; description?: unknown }[] }>(
    `search?q=${encodeURIComponent(words)}`,
  );
  if (!Array.isArray(answer?.search)) return null;
  return answer.search.flatMap((row) => {
    const id = str(row.id);
    return id ? [{ id, description: str(row.description) }] : [];
  });
}

/** What its claims of a property say today: the preferred ones where there are any, none withdrawn or over. */
function factsOf(claims: Claim[] = []): string[] {
  const now = claims.filter((c) => c.rank !== "deprecated" && !c.qualifiers?.[ENDED]);
  const preferred = now.filter((c) => c.rank === "preferred");
  return (preferred.length ? preferred : now).flatMap((c) => {
    const value = c.mainsnak?.datavalue?.value;
    return str(typeof value === "object" && value ? (value as { id?: unknown }).id : value) ?? [];
  });
}

const PLACED = "P625";
function spotOf(claims: Claim[] = []): Thing["spot"] {
  const at = claims.find((c) => c.rank !== "deprecated")?.mainsnak?.datavalue?.value;
  const { latitude: lat, longitude: lon } = (at ?? {}) as { latitude?: unknown; longitude?: unknown };
  return typeof lat === "number" && typeof lon === "number" ? { lat, lon } : null;
}

/** The answer is in English, or in what the record has where it has no English. */
const first = (said: Said | undefined) => str(Object.values(said ?? {})[0]?.value);

/** The records of these things, in the order asked for, or null: Wikidata didn't answer. */
export async function readThings(ids: string[]): Promise<Thing[] | null> {
  if (!ids.length) return [];
  const answer = await ask<{ entities?: Record<string, Entity> }>(`things?ids=${encodeURIComponent(ids.join("|"))}`);
  if (!answer?.entities) return null;
  return ids.flatMap((id) => {
    const entity = answer.entities![id];
    if (!entity?.claims) return [];
    return {
      id,
      name: first(entity.labels),
      description: first(entity.descriptions),
      aliases: Object.values(entity.aliases ?? {}).flatMap((all) => all.flatMap((a) => str(a.value) ?? [])),
      facts: (property: string) => factsOf(entity.claims![property]),
      spot: spotOf(entity.claims[PLACED]),
    };
  });
}

/** What these things are called, by id: what couldn't be read is left out. */
export async function namesOf(ids: string[]): Promise<Map<string, string>> {
  const each = [...new Set(ids)].slice(0, 50);
  if (!each.length) return new Map();
  const answer = await ask<{ entities?: Record<string, Entity> }>(`names?ids=${encodeURIComponent(each.join("|"))}`);
  return new Map(
    each.flatMap((id) => {
      const name = first(answer?.entities?.[id]?.labels);
      return name ? [[id, name] as const] : [];
    }),
  );
}

/** Where a logo's picture is, by its file's name: null for a wordmark, or one that can't be measured. */
export async function logoOf(file: string): Promise<string | null> {
  const answer = await ask<{ query?: { pages?: { imageinfo?: { width?: number; height?: number }[] }[] } }>(
    `picture?file=${encodeURIComponent(file)}`,
  );
  const { width = 0, height = 0 } = answer?.query?.pages?.[0]?.imageinfo?.[0] ?? {};
  if (!width || !height || width / height > WIDEST) return null;
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file)}?width=400`;
}
