/**
 * A map to choose areas on: a tap adds the geohash cell under it at the size
 * in hand, or takes it away when it is chosen already; the chosen cells are
 * drawn as the boxes they are, and the cell a tap would add is outlined under
 * the pointer. Zooming sets the size to one that suits the view
 * (`sizeForZoom`); a city picked elsewhere flies the map to it (`focus`).
 * The same tiles and manners as AreasMap: Leaflet loads only when drawn, the
 * wheel keeps scrolling the page, dark mode inverts the tiles.
 */
import { useEffect, useRef, useState } from "react";
import { decodeGeohash, encodeGeohash } from "@/lib/geohash";

/** The size a view suits: a few cells across, not one nor hundreds. */
export function sizeForZoom(zoom: number): number {
  if (zoom <= 4) return 2;
  if (zoom <= 6) return 3;
  if (zoom <= 8) return 4;
  return 5;
}

/** The zoom that frames one cell of a size, for a city picked by name. */
export function zoomForSize(precision: number): number {
  return { 2: 4, 3: 6, 4: 8, 5: 10 }[precision] ?? 6;
}

const BRAND = "#7237ff";

export function AreaPickerMap({
  cells,
  precision,
  focus,
  onToggle,
  onZoomSize,
  label,
}: {
  cells: string[];
  precision: number;
  /** Where to fly to: a city picked by name. A new object each time it should fly. */
  focus: { lat: number; lon: number; zoom: number } | null;
  onToggle: (cell: string) => void;
  /** The size the view now suits, after the reader zooms. */
  onZoomSize: (precision: number) => void;
  label: string;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const mapRef = useRef<import("leaflet").Map | null>(null);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const chosenLayer = useRef<import("leaflet").LayerGroup | null>(null);
  // Read inside Leaflet's handlers, which are bound once.
  const precisionRef = useRef(precision);
  precisionRef.current = precision;
  const onToggleRef = useRef(onToggle);
  onToggleRef.current = onToggle;
  const onZoomSizeRef = useRef(onZoomSize);
  onZoomSizeRef.current = onZoomSize;
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let map: import("leaflet").Map | null = null;
    let ro: ResizeObserver | null = null;
    void (async () => {
      try {
        const [L] = await Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")]);
        if (cancelled || !host.current) return;
        map = L.map(host.current, {
          scrollWheelZoom: false,
          attributionControl: true,
          maxZoom: 12,
          worldCopyJump: true,
        });
        map.attributionControl.setPrefix(false);
        const esri = "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas";
        L.tileLayer(`${esri}/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, {
          maxZoom: 16,
          attribution:
            'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Esri, HERE, Garmin, OpenStreetMap contributors',
        }).addTo(map);
        L.tileLayer(`${esri}/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 16 }).addTo(map);
        map.setView([30, 0], 2);
        chosenLayer.current = L.layerGroup().addTo(map);

        const box = (cell: string) => {
          const c = decodeGeohash(cell)!;
          return [
            [c.south, c.west],
            [c.north, c.east],
          ] as [[number, number], [number, number]];
        };
        const cellAt = (e: import("leaflet").LeafletMouseEvent) =>
          encodeGeohash(e.latlng.lat, L.Util.wrapNum(e.latlng.lng, [-180, 180], true), precisionRef.current);

        let hover: import("leaflet").Rectangle | null = null;
        map.on("mousemove", (e) => {
          const b = box(cellAt(e));
          if (hover) hover.setBounds(b);
          else
            hover = L.rectangle(b, {
              color: BRAND,
              weight: 1,
              dashArray: "4 4",
              fill: false,
              interactive: false,
            }).addTo(map!);
        });
        map.on("mouseout", () => {
          hover?.remove();
          hover = null;
        });
        map.on("click", (e) => onToggleRef.current(cellAt(e)));
        map.on("zoomend", () => onZoomSizeRef.current(sizeForZoom(map!.getZoom())));

        ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => map?.invalidateSize());
        ro?.observe(host.current);
        leafletRef.current = L;
        mapRef.current = map;
        setReady(true);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      ro?.disconnect();
      map?.remove();
      mapRef.current = null;
      chosenLayer.current = null;
    };
  }, []);

  // The chosen cells, redrawn when they change.
  const key = cells.join(",");
  useEffect(() => {
    const L = leafletRef.current;
    const layer = chosenLayer.current;
    if (!ready || !L || !layer) return;
    layer.clearLayers();
    for (const cell of key ? key.split(",") : []) {
      const c = decodeGeohash(cell);
      if (!c) continue;
      L.rectangle(
        [
          [c.south, c.west],
          [c.north, c.east],
        ],
        { color: BRAND, weight: 1.5, fillColor: BRAND, fillOpacity: 0.2, interactive: false },
      ).addTo(layer);
    }
  }, [key, ready]);

  useEffect(() => {
    if (ready && focus) mapRef.current?.setView([focus.lat, focus.lon], focus.zoom);
  }, [focus, ready]);

  // The size lives on a frame around the host: Leaflet adds its own classes to the host at init.
  return (
    <div
      className="relative isolate z-0 aspect-[4/3] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800 sm:aspect-[16/10] dark:[&_.leaflet-bar_a]:border-slate-700 dark:[&_.leaflet-bar_a]:bg-slate-800 dark:[&_.leaflet-bar_a]:text-slate-100 [&_.leaflet-container]:cursor-crosshair [&_.leaflet-control-attribution]:text-[10px] [&_.leaflet-control-attribution]:text-slate-500 dark:[&_.leaflet-control-attribution]:bg-slate-900/80 dark:[&_.leaflet-control-attribution]:text-slate-400 dark:[&_.leaflet-tile-pane]:[filter:invert(1)_hue-rotate(180deg)_brightness(0.82)_contrast(0.9)]"
      data-testid="area-picker-map"
    >
      <div ref={host} className="h-full w-full" role="application" aria-label={label}>
        {failed && (
          <p className="flex h-full items-center justify-center text-sm text-slate-500">The map couldn&rsquo;t load.</p>
        )}
      </div>
    </div>
  );
}
