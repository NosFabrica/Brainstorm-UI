/**
 * Where the things carrying a tag apply, for a tag whose tagging header
 * declares areas (lib/taggingExtras): News's page shows where its news is.
 * A map of every area the taggings name, and a chip per place in view, said by
 * city (lib/nearCity), that narrows the tagged things to those about it. A
 * tap on a box narrows them to that box: the things naming it or an area
 * inside it. The wheel zooms the map, and the chips follow what it shows. A tag
 * whose header declares other fields would get its own panel beside this one;
 * a tag whose header declares none (most) gets nothing.
 */
import { useMemo, useState } from "react";
import { MapPin } from "lucide-react";
import { AreasMap } from "@/components/maps/AreasMap";
import { cellInView, type GeohashView } from "@/lib/geohash";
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

/** What narrows a tag's things to an area: a place's chip, or a box on the map with what lies inside it. */
export type AreaChoice = { place: string } | { cell: string };

/** Whether a thing names an area of the choice: for a box, the box itself or a smaller one inside it. */
export const inArea = (thing: { areas?: string[] }, choice: AreaChoice) =>
  "place" in choice ? inPlace(thing, choice.place) : (thing.areas ?? []).some((cell) => cell.startsWith(choice.cell));

export function TagAreas({
  tagName,
  things,
  total,
  chosen,
  onChoose,
}: {
  tagName: string;
  /** The tagged things the other filters leave, each with the areas its taggings name. */
  things: ReadonlyArray<{ areas?: string[] }>;
  /** How many things carry the tag, an area named or not. */
  total: number;
  chosen: AreaChoice | null;
  onChoose: (choice: AreaChoice | null) => void;
}) {
  const places = useMemo(() => placesOf(things), [things]);
  // What the map shows; until it says, every place.
  const [view, setView] = useState<GeohashView | null>(null);
  if (!places.length) return null;
  const cells = places.flatMap((p) => p.cells);
  const box = chosen && "cell" in chosen ? chosen.cell : null;
  const place = chosen && "place" in chosen ? chosen.place : null;
  const lit = box
    ? cells.filter((c) => c.startsWith(box))
    : place
      ? (places.find((p) => p.name === place)?.cells ?? [])
      : null;
  // The place pressed stays, in view or not, so it can be let go.
  const shown = view ? places.filter((p) => p.name === place || p.cells.some((c) => cellInView(c, view))) : places;
  const boxSaid = box ? areaLabel(box) : null;
  return (
    <div className="mb-6" data-testid="tag-areas">
      <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">
        <MapPin className="h-3.5 w-3.5" />
        Where
      </div>
      <AreasMap
        cells={cells}
        lit={lit}
        label={`Map of the areas “${tagName}” is tagged with`}
        onPick={(cell) => onChoose(box === cell ? null : { cell })}
        onView={setView}
        wheelZoom
      />
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="tag-areas-places">
        <TagFilterChip active={!chosen} onClick={() => onChoose(null)} count={total} testId="tag-areas-all">
          Everywhere
        </TagFilterChip>
        {box && boxSaid && (
          <TagFilterChip
            active
            onClick={() => onChoose(null)}
            count={things.filter((t) => inArea(t, { cell: box })).length}
            testId="tag-areas-box"
          >
            {boxSaid.name ? `${boxSaid.size}: ${boxSaid.name}` : `${boxSaid.size} at ${boxSaid.where}`}
          </TagFilterChip>
        )}
        {shown.map((p) => (
          <TagFilterChip
            key={p.name}
            active={place === p.name}
            onClick={() => onChoose(place === p.name ? null : { place: p.name })}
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
