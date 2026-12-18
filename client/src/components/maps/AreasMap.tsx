/**
 * Areas on a map: each a geohash cell (lib/geohash) drawn as the box it is,
 * the map framed to hold them all. For what is said of an area and not of a
 * spot: the places a piece of news affects, as its taggings name them. The
 * same tiles and the same manners as a place's map (PlaceMap): Leaflet loads
 * only when a map is drawn, the wheel keeps scrolling the page unless the map
 * is one to explore (`wheelZoom`), dark mode inverts the tiles, and the
 * container is a stacking context of its own.
 *
 * A map to choose on (a tag's page) takes `onPick`: a tap on a box picks that
 * box's cell. Smaller boxes lie over larger ones, so a box inside another is
 * picked by tapping it, and the larger one by tapping around it. `lit` names
 * the cells a choice holds; the others fade. `onView` hears the part of the
 * world in view each time the map settles. `closest` lets a map of one spot
 * (a gas station's cell) frame it nearer than an area would be.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { decodeGeohash, type GeohashView } from "@/lib/geohash";

/** The widest the map zooms in on a single small cell: a city and its surroundings, not its streets. */
const CLOSEST = 9;

const BRAND = "#7237ff";
const PLAIN = { weight: 1.5, opacity: 1, fillOpacity: 0.16 };
const LIT = { weight: 2, opacity: 1, fillOpacity: 0.32 };
const FADED = { weight: 1, opacity: 0.35, fillOpacity: 0.05 };

export function AreasMap({
  cells,
  label,
  lit = null,
  onPick,
  onView,
  wheelZoom = false,
  closest = CLOSEST,
}: {
  cells: string[];
  label: string;
  /** The cells a choice holds, drawn stronger, the rest faded; null when nothing is chosen. */
  lit?: string[] | null;
  onPick?: (cell: string) => void;
  onView?: (view: GeohashView) => void;
  wheelZoom?: boolean;
  /** The nearest the map frames its cells, as a Leaflet zoom: a city by default. */
  closest?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const drawn = useRef(new Map<string, import("leaflet").Rectangle>());
  const pick = useRef(onPick);
  pick.current = onPick;
  const view = useRef(onView);
  view.current = onView;
  const choosable = !!onPick;
  // By value: a parent's new array of the same cells doesn't redraw the map.
  const key = cells.join(",");
  const boxes = useMemo(
    () =>
      [...new Set(key.split(","))]
        .flatMap((cell) => {
          const box = decodeGeohash(cell);
          return box ? [{ cell, box }] : [];
        })
        // Larger first, so the smaller boxes lie on top and take the taps that land on them.
        .sort((a, b) => a.cell.length - b.cell.length),
    [key],
  );
  const litKey = lit?.join(",") ?? null;
  const litRef = useRef<Set<string> | null>(null);
  litRef.current = litKey === null ? null : new Set(litKey ? litKey.split(",") : []);

  useEffect(() => {
    if (!boxes.length) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    let cleanup: (() => void) | null = null;
    const rects = drawn.current;
    void (async () => {
      try {
        const [L] = await Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]);
        if (cancelled || !host.current) return;
        map = L.map(host.current, {
          scrollWheelZoom: wheelZoom,
          attributionControl: true,
          maxZoom: Math.max(12, closest),
        });
        map.attributionControl.setPrefix(false);
        const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
        L.tileLayer(`${esri}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: 16,
          attribution:
            'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Esri, HERE, Garmin, OpenStreetMap contributors',
        }).addTo(map);
        L.tileLayer(`${esri}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16 }).addTo(map);
        rects.clear();
        for (const { cell, box } of boxes) {
          const rect = L.rectangle(
            [
              [box.south, box.west],
              [box.north, box.east],
            ],
            { color: BRAND, fillColor: BRAND, ...PLAIN, interactive: choosable },
          ).addTo(map);
          if (choosable) rect.on("click", () => pick.current?.(cell));
          rects.set(cell, rect);
        }
        restyle(rects, litRef.current);
        const said = () => {
          const b = map?.getBounds();
          if (b) view.current?.({ south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() });
        };
        map.on("moveend", said);
        const frame = () =>
          map?.fitBounds(
            L.featureGroup([...rects.values()])
              .getBounds()
              .pad(0.35),
            { maxZoom: closest },
          );
        frame();
        said();
        // The page sets the container's size; when that settles, the tiles and the frame follow,
        // until the reader moves the map themselves: from then on the view is theirs to keep.
        const el = host.current;
        let theirs = false;
        const taken = () => {
          theirs = true;
        };
        el.addEventListener("pointerdown", taken);
        el.addEventListener("keydown", taken);
        el.addEventListener("wheel", taken, { passive: true });
        const ro =
          typeof ResizeObserver === "undefined"
            ? null
            : new ResizeObserver(() => {
                map?.invalidateSize();
                if (!theirs) frame();
              });
        ro?.observe(el);
        cleanup = () => {
          ro?.disconnect();
          el.removeEventListener("pointerdown", taken);
          el.removeEventListener("keydown", taken);
          el.removeEventListener("wheel", taken);
        };
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cleanup?.();
      map?.remove();
      rects.clear();
    };
  }, [boxes, choosable, wheelZoom, closest]);

  // A new choice restyles the boxes in place: the map keeps its view.
  useEffect(() => {
    restyle(drawn.current, litRef.current);
  }, [litKey]);

  if (!boxes.length) return null;
  // The size lives on a frame around the host: Leaflet adds its own classes to the host at init.
  return (
    <div
      className="relative isolate z-0 aspect-[16/9] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 sm:aspect-[16/6] dark:[&_.leaflet-bar_a]:border-slate-700 dark:[&_.leaflet-bar_a]:bg-slate-800 dark:[&_.leaflet-bar_a]:text-slate-100 [&_.leaflet-control-attribution]:text-[10px] [&_.leaflet-control-attribution]:text-slate-500 dark:[&_.leaflet-control-attribution]:bg-slate-900/80 dark:[&_.leaflet-control-attribution]:text-slate-400 dark:[&_.leaflet-tile-pane]:[filter:invert(1)_hue-rotate(180deg)_brightness(0.82)_contrast(0.9)]"
      data-testid="areas-map"
    >
      <div ref={host} className="h-full w-full" role="img" aria-label={label}>
        {failed && (
          <p className="flex h-full items-center justify-center text-sm text-slate-500">The map couldn&rsquo;t load.</p>
        )}
      </div>
    </div>
  );
}

function restyle(rects: Map<string, import("leaflet").Rectangle>, lit: Set<string> | null) {
  for (const [cell, rect] of rects) rect.setStyle(!lit ? PLAIN : lit.has(cell) ? LIT : FADED);
}
