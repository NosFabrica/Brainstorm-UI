/**
 * The areas a tagging names, chosen before it is published: for a tag whose
 * tagging header declares a `geohash` field (lib/taggingExtras), News first.
 * The picker opens it after a tag is confirmed, and again from a tag the
 * reader applied, to change what their tagging says.
 *
 * Two ways to an area, one result: type a city from the list the app holds
 * (lib/majorCities, so nothing is asked of a server), or tap the map. Either
 * adds the cell of the size in hand; zooming the map sets the size to one the
 * view suits, and the size can be picked by hand. The chosen areas are chips,
 * said by city (lib/nearCity), never as geohashes.
 *
 * Optional areas never stand between the reader and the tag: with none
 * chosen, the main button tags without them. A required one keeps the button
 * off until there is one.
 */
import { useState } from "react";
import { MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { encodeGeohash } from "@/lib/geohash";
import { AREA_SIZES, areaLabel, citiesMatching } from "@/lib/nearCity";
import { AreaPickerMap, zoomForSize } from "@/components/maps/AreaPickerMap";

/** A city's size to start from: the one people tag news with most. */
const START_SIZE = 3;

export function AreaPickerDialog({
  open,
  tagName,
  required = false,
  initial = [],
  editing = false,
  onCancel,
  onDone,
}: {
  open: boolean;
  /** The tag being applied, as the picker names it: "News". */
  tagName: string;
  required?: boolean;
  /** The areas already named, when the reader is changing their tagging. */
  initial?: string[];
  /** Changing an existing tagging, rather than adding the tag. */
  editing?: boolean;
  onCancel: () => void;
  onDone: (areas: string[]) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
      <DialogContent className="max-w-lg" data-testid="area-picker">
        {/* Mounted per opening, so each starts from `initial`. */}
        {open && (
          <AreaPickerBody
            tagName={tagName}
            required={required}
            initial={initial}
            editing={editing}
            onCancel={onCancel}
            onDone={onDone}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function AreaPickerBody({
  tagName,
  required,
  initial,
  editing,
  onCancel,
  onDone,
}: {
  tagName: string;
  required: boolean;
  initial: string[];
  editing: boolean;
  onCancel: () => void;
  onDone: (areas: string[]) => void;
}) {
  const [areas, setAreas] = useState<string[]>(initial);
  const [precision, setPrecision] = useState(START_SIZE);
  const [typed, setTyped] = useState("");
  const [focus, setFocus] = useState<{ lat: number; lon: number; zoom: number } | null>(null);
  const matches = citiesMatching(typed);

  const toggle = (cell: string) =>
    setAreas((now) => (now.includes(cell) ? now.filter((a) => a !== cell) : [...now, cell]));
  const add = (cell: string) => setAreas((now) => (now.includes(cell) ? now : [...now, cell]));

  const main = editing
    ? areas.length
      ? "Save areas"
      : "Save without areas"
    : areas.length
      ? `Tag with ${areas.length} ${areas.length === 1 ? "area" : "areas"}`
      : "Tag without areas";

  return (
    <>
      <DialogHeader>
        <DialogTitle>Where does &ldquo;{tagName}&rdquo; apply?</DialogTitle>
        <DialogDescription>
          {required ? "Choose at least one area" : "Optional. Choose the areas it is about"}, by city or on the map.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        <div>
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Search a city"
            aria-label="Search a city"
            data-testid="area-picker-search"
          />
          {matches.length > 0 && (
            <ul className="mt-1 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
              {matches.map(([name, lat, lon]) => (
                <li key={name}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800"
                    data-testid="area-picker-city"
                    onClick={() => {
                      add(encodeGeohash(lat, lon, precision));
                      setFocus({ lat, lon, zoom: zoomForSize(precision) });
                      setTyped("");
                    }}
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    {name}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            Size
          </span>
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            value={String(precision)}
            onValueChange={(v) => v && setPrecision(Number(v))}
            data-testid="area-picker-size"
          >
            {AREA_SIZES.map((s) => (
              <ToggleGroupItem key={s.precision} value={String(s.precision)} className="text-xs">
                {s.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <AreaPickerMap
          cells={areas}
          precision={precision}
          focus={focus}
          onToggle={toggle}
          onZoomSize={setPrecision}
          label={`Map: tap to add or remove an area where “${tagName}” applies`}
        />
        <p className="text-[11px] text-slate-400 dark:text-slate-500">
          Tap the map to add the area under your finger, or tap a chosen one to take it away.
        </p>

        <div className="flex min-h-6 flex-wrap gap-1.5" data-testid="area-picker-chosen">
          {areas.length === 0 ? (
            <span className="text-xs text-slate-400">No areas chosen.</span>
          ) : (
            areas.map((a) => {
              // An area no city names is said by where it is, never as its geohash.
              const { name: city, size, where } = areaLabel(a);
              const name = city ?? where;
              return (
                <Chip key={a} tone="brand" data-testid="area-picker-chip" data-area={a}>
                  {name}
                  <span className="opacity-60">{size}</span>
                  <button
                    type="button"
                    className="-mr-1 rounded-full p-0.5 hover:bg-black/10 dark:hover:bg-white/10"
                    aria-label={`Remove ${name}`}
                    onClick={() => toggle(a)}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Chip>
              );
            })
          )}
        </div>
      </div>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onCancel} data-testid="area-picker-cancel">
          Cancel
        </Button>
        <Button
          type="button"
          disabled={required && areas.length === 0}
          onClick={() => onDone(areas)}
          data-testid="area-picker-done"
        >
          {main}
        </Button>
      </DialogFooter>
    </>
  );
}
