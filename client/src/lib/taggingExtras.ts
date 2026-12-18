/**
 * What a tagging may say besides "this tag fits": the fields a tag's tagging
 * header declares (lib/dlistFields). A per-tag tagging header
 * (`39999:<author>:tagging:<slug>-tagging`) is the list header every tagging
 * that applies the tag is filed under, so a field it declares is a field
 * those taggings can carry. News is the first: its header declares the areas
 * the news affects. The picker asks for a tag's extras by reading its header,
 * never by knowing the tag.
 *
 * Every tagging already carries `d`, its target (`e` or `a`), its `z`s and
 * `polarity`; a header declaring one of those adds nothing to ask for.
 *
 * The one input type so far is `geohash` (provisional, Brainstorm
 * 2026-12-07, docs/dictionary/dlist-presentation-conventions.md §2.2): the
 * field holds areas. One area is written as its own `g` and every shorter
 * prefix of it, so a relay's `#g` filter for a wider region finds it; when
 * the header also declares `i`, each area is written once more as NIP-73
 * `["i", "geo:<area>"]`, which is what readers take the areas from
 * (services/tags `areasOf`). The `i` is that same input's, not a field of
 * its own.
 */
import { parseFieldDecls, type FieldDecl, type FieldRequirement } from "@/lib/dlistFields";
import { decodeGeohash } from "@/lib/geohash";

/** Tags every event tagging carries, whatever its header declares. */
const TAGGING_OWN = new Set(["d", "e", "a", "z", "polarity"]);

export const GEOHASH_TYPE = "geohash";

/** The areas a tagging may name, as its header declares them. */
export interface AreaField {
  /** The field the areas are written to, with every prefix: `g`. */
  name: string;
  requirement: FieldRequirement;
  /** Also write each area as `["i", "geo:<area>"]`: the header declares `i`. */
  geoRefs: boolean;
}

export interface TaggingExtras {
  /** Where the tagging's areas go, when the header asks for areas. */
  areas: AreaField | null;
  /**
   * Fields declared with a type the picker has no input for yet. Listed, not
   * asked: a tagging is complete without them unless one is required.
   */
  unsupported: FieldDecl[];
}

export const NO_EXTRAS: TaggingExtras = { areas: null, unsupported: [] };

/** The extras a tagging header declares. A header that declares none (most) gives `NO_EXTRAS`. */
export function taggingExtrasOf(header: { tags: string[][] } | null | undefined): TaggingExtras {
  if (!header) return NO_EXTRAS;
  const fields = parseFieldDecls(header).filter((f) => !TAGGING_OWN.has(f.name));
  const area = fields.find((f) => f.type === GEOHASH_TYPE);
  const geoRefs = !!area && fields.some((f) => f.name === "i");
  const unsupported = fields.filter((f) => f !== area && !(geoRefs && f.name === "i"));
  return {
    areas: area ? { name: area.name, requirement: area.requirement, geoRefs } : null,
    unsupported,
  };
}

/** A geohash as a tagging names it: lowercase, and only when it decodes. */
export function normalArea(geohash: string): string | null {
  const h = geohash.trim().toLowerCase();
  return h && decodeGeohash(h) ? h : null;
}

/**
 * The tags that name `areas` on a tagging, as `field` says to write them:
 * each area and every shorter prefix in `g` (each value once), then each area
 * as `["i", "geo:<area>"]` when the header declares `i`.
 */
export function areaTags(areas: string[], field: AreaField): string[][] {
  const chosen = Array.from(new Set(areas.map(normalArea).filter((a): a is string => !!a)));
  const prefixes: string[] = [];
  const seen = new Set<string>();
  for (const area of chosen) {
    for (let n = area.length; n >= 1; n--) {
      const p = area.slice(0, n);
      if (!seen.has(p)) {
        seen.add(p);
        prefixes.push(p);
      }
    }
  }
  return [...prefixes.map((p) => [field.name, p]), ...(field.geoRefs ? chosen.map((a) => ["i", `geo:${a}`]) : [])];
}
