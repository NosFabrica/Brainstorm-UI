/**
 * Where the things carrying a tag apply, for a tag whose tagging header
 * declares areas (lib/taggingExtras): News's page shows where its news is.
 * A map of every area the taggings name, and a chip per place, said by city
 * (lib/nearCity), that narrows the tagged things to those about it. A tag
 * whose header declares other fields would get its own panel beside this one;
 * a tag whose header declares none (most) gets nothing.
 */
import { MapPin } from "lucide-react";
import { AreasMap } from "@/components/maps/AreasMap";
import { areaLabel } from "@/lib/nearCity";
import { TagFilterChip } from "@/components/tags/TagFilterChip";

/** Where the areas no city in the list is near go: one chip, last, never a geohash each. */
export const OTHER_AREAS = "Other areas";

/** The place an area is filed under: its city, or the other areas. */
const placeOf = (cell: string) => areaLabel(cell).name ?? OTHER_AREAS;

export interface Place {
  /** The city that names the areas, or an area no city names. */
  name: string;
  cells: string[];
  /** How many tagged things name an area here. */
  count: number;
}

/** The places tagged things name, most named first and the other areas last; a thing counts once per place. */
export function placesOf(things: ReadonlyArray<{ areas?: string[] }>): Place[] {
  const byName = new Map<string, { cells: Set<string>; count: number }>();
  for (const thing of things) {
    const named = new Set<string>();
    for (const cell of thing.areas ?? []) {
      const name = placeOf(cell);
      const held = byName.get(name) ?? { cells: new Set<string>(), count: 0 };
      held.cells.add(cell);
      if (!named.has(name)) {
        named.add(name);
        held.count++;
      }
      byName.set(name, held);
    }
  }
  return [...byName.entries()]
    .map(([name, { cells, count }]) => ({ name, cells: [...cells], count }))
    .sort(
      (a, b) =>
        Number(a.name === OTHER_AREAS) - Number(b.name === OTHER_AREAS) ||
        b.count - a.count ||
        a.name.localeCompare(b.name),
    );
}

/** Whether a thing names an area in `place`. */
export const inPlace = (thing: { areas?: string[] }, place: string) =>
  (thing.areas ?? []).some((cell) => placeOf(cell) === place);

export function TagAreas({
  tagName,
  places,
  total,
  chosen,
  onChoose,
}: {
  tagName: string;
  places: Place[];
  /** How many things carry the tag, an area named or not. */
  total: number;
  chosen: string | null;
  onChoose: (place: string | null) => void;
}) {
  if (!places.length) return null;
  const cells = (chosen ? places.filter((p) => p.name === chosen) : places).flatMap((p) => p.cells);
  return (
    <div className="mb-6" data-testid="tag-areas">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
        <MapPin className="h-3.5 w-3.5" />
        Where
      </div>
      <AreasMap cells={cells} label={`Map of the areas “${tagName}” is tagged with`} />
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="tag-areas-places">
        <TagFilterChip active={!chosen} onClick={() => onChoose(null)} count={total} testId="tag-areas-all">
          Everywhere
        </TagFilterChip>
        {places.map((p) => (
          <TagFilterChip
            key={p.name}
            active={chosen === p.name}
            onClick={() => onChoose(chosen === p.name ? null : p.name)}
            count={p.count}
            testId="tag-areas-place"
          >
            {p.name}
          </TagFilterChip>
        ))}
      </div>
    </div>
  );
}
