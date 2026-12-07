/**
 * Areas on a map: each a geohash cell (lib/geohash) drawn as the box it is,
 * the map framed to hold them all. For what is said of an area and not of a
 * spot: the places a piece of news affects, as its taggings name them. The
 * same tiles and the same manners as a place's map (PlaceMap): Leaflet loads
 * only when a map is drawn, the wheel keeps scrolling the page, dark mode
 * inverts the tiles, and the container is a stacking context of its own.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { decodeGeohash } from "@/lib/geohash";

/** The widest the map zooms in on a single small cell: a city and its surroundings, not its streets. */
const CLOSEST = 9;

export function AreasMap({ cells, label }: { cells: string[]; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  // By value: a parent's new array of the same cells doesn't redraw the map.
  const key = cells.join(",");
  const boxes = useMemo(
    () =>
      key
        .split(",")
        .map(decodeGeohash)
        .filter((c): c is NonNullable<typeof c> => c !== null),
    [key],
  );

  useEffect(() => {
    if (!boxes.length) return;
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    let cleanup: (() => void) | null = null;
    void (async () => {
      try {
        const [L] = await Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]);
        if (cancelled || !host.current) return;
        map = L.map(host.current, { scrollWheelZoom: false, attributionControl: true, maxZoom: 12 });
        map.attributionControl.setPrefix(false);
        const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
        L.tileLayer(`${esri}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: 16,
          attribution:
            'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Esri, HERE, Garmin, OpenStreetMap contributors',
        }).addTo(map);
        L.tileLayer(`${esri}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16 }).addTo(map);
        const drawn = boxes.map((c) =>
          L.rectangle(
            [
              [c.south, c.west],
              [c.north, c.east],
            ],
            { color: "#7237ff", weight: 1.5, fillColor: "#7237ff", fillOpacity: 0.16, interactive: false },
          ).addTo(map!),
        );
        const frame = () => map?.fitBounds(L.featureGroup(drawn).getBounds().pad(0.35), { maxZoom: CLOSEST });
        frame();
        // The page sets the container's size; when that settles, the tiles and the frame follow,
        // until the reader moves the map themselves: from then on the view is theirs to keep.
        const el = host.current;
        let theirs = false;
        const taken = () => {
          theirs = true;
        };
        el.addEventListener("pointerdown", taken);
        el.addEventListener("keydown", taken);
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
        };
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      cleanup?.();
      map?.remove();
    };
  }, [boxes]);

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
