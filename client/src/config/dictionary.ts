/**
 * Where the Dictionary's concepts come from, and which concepts play a role
 * the app relies on (URL Templates) — the one place the app reads
 * `dictionary.config.json`.
 *
 * The concepts themselves aren't here: they're the self-pointing headers of
 * the curators, the people the house tagged "Dictionary Concept Curator", so
 * adding one is a publish, not a deploy (lib/dictionaryConcepts,
 * hooks/useDictionaryConcepts). The house isn't here either: that's the house
 * observer the deployment names (VITE_HOUSE_OBSERVER, read like everywhere else
 * in the app through services/trustSource), never a key written here.
 *
 * The repo's rule for identifiers (config/tagging.config.json says it too):
 * a Nostr identifier that's the same on every deployment — a list's or a
 * tag's coordinate — is JSON config read through one module, never a literal
 * in code; what differs per deployment (relay and API URLs, flags) is a
 * VITE_* variable (lib/runtimeEnv). How a concept's items are drawn is never
 * here: that's its governing definition's fields, display hints and URL
 * templates (ADR 0004).
 */
import raw from "./dictionary.config.json";
import { parseCoordinate } from "@/lib/dlistFields";
import { tagRelays } from "@/config/tagging";

/** A job a concept does for the app beyond being shown: URL Templates' items are what links are built from. */
export type ConceptRole = "url-templates";

/**
 * A community concept the app knows by name: it draws it with a page of its own (ADR 0007, a tier-three
 * view), or the chat adds to it (items/assistant/lists/readyLists), or both.
 */
export type ConceptViewKey =
  "github-account" | "place" | "book" | "url" | "podcast" | "outlet" | "feed" | "league" | "team";

/** A list the Observer offers a reader's choices from: the teams they can pick, the outlets they can follow. */
export type ObserverList = "teams" | "outlets";

const config = raw as {
  curatorTag: string;
  newsTag?: string;
  roles: Partial<Record<ConceptRole, string>>;
  views?: Partial<Record<ConceptViewKey, string>>;
  observer?: Partial<Record<ObserverList, string>>;
};

/** The tag the house applies to make someone a curator, by its address (`#a` on a person tagging). */
export const CURATOR_TAG: string = config.curatorTag;

/** The News tag, by who made it and its slug, as a tag on an event is told apart (services/tags); null when none is configured. */
export const NEWS_TAG: { authorPubkey: string; slug: string } | null = (() => {
  const at = config.newsTag ? parseCoordinate(config.newsTag) : null;
  return at?.kind === 39999 ? { authorPubkey: at.pubkey, slug: at.d } : null;
})();

/** The concept that plays a role, if one is configured — resolved per reader like any other. */
export function conceptForRole(role: ConceptRole): string | null {
  const coordinate = config.roles[role];
  return coordinate && parseCoordinate(coordinate)?.kind === 39998 ? coordinate : null;
}

/** PROVISIONAL: URL Templates, the concept whose governing list the link picker offers (lib/linkTemplates). */
export const URL_TEMPLATES_CONCEPT: string | null = conceptForRole("url-templates");

/** The tier-three view a community concept has, by its coordinate, or null: it renders the tier-two way. */
export function conceptViewOf(coordinate: string | null | undefined): ConceptViewKey | null {
  if (!coordinate) return null;
  const hit = (Object.entries(config.views ?? {}) as [ConceptViewKey, string][]).find(([, c]) => c === coordinate);
  return hit ? hit[0] : null;
}

/** The community concept a tier-three view is of, by the view's key: `conceptViewOf` the other way round. */
export function conceptOfView(view: ConceptViewKey): string | null {
  return (config.views as Partial<Record<ConceptViewKey, string>> | undefined)?.[view] ?? null;
}

/**
 * The list the Observer offers choices from, if one is configured. Not a role: the list stays in
 * the Dictionary's view and search like any other, and the Observer only ever suggests from it.
 */
export function observerList(name: ObserverList): string | null {
  const coordinate = config.observer?.[name];
  return coordinate && parseCoordinate(coordinate)?.kind === 39998 ? coordinate : null;
}

/**
 * Infrastructure: concepts that play a role. Their items render through them,
 * but the Dictionary doesn't list them and search doesn't name them.
 */
export const ROLE_CONCEPTS: string[] = (Object.keys(config.roles) as ConceptRole[])
  .map(conceptForRole)
  .filter((c): c is string => !!c);

/**
 * The tag hub, where list events are published and read beside our index
 * (services/listReads). A function, as tagRelays is: Settings can change it.
 */
export function dictionaryRelays(): string[] {
  return tagRelays();
}
