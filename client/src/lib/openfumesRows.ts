/**
 * An OpenFumes price list as its card and its page draw it (lib/openfumes
 * reads the records): one row per fuel and payment type, in pump order, each
 * as fresh as it is now, and what backs a price in a word. Apart from
 * lib/openfumes because only the card and the page need it, and both load
 * on the way to a record: what every surface reads stays small. The readers
 * keep one price per fuel and payment type, so a row's key is unique.
 */
import { formatUsd, FUELS } from "@/lib/openfumes";
import { freshnessOf, type Freshness, type OpenFumesRecord, type PriceSource } from "@/lib/openfumesRecord";

const SOURCES: Record<PriceSource, string> = {
  receipt: "Receipt",
  photo: "Pump photo",
  sign: "Price sign",
  station: "Station",
};

export const sourceLabel = (source: PriceSource): string => SOURCES[source];

/** One line of a price list, as every surface draws it. */
export interface PriceRow {
  /** Unique within its list: the fuel and payment type. */
  key: string;
  fuel: string;
  /** "$2.899", or a dash for a price too old to say anything about today. */
  price: string;
  cash: boolean;
  confirmed: boolean;
  source: PriceSource | null;
  freshness: Freshness;
  /** When the price was seen, for its age beside an aging or stale one; null on a report (the report says it once). */
  observedAt: number | null;
}

const FUEL_ORDER = Object.keys(FUELS);
const fuelRank = (fuel: string) => {
  const i = FUEL_ORDER.indexOf(fuel);
  return i < 0 ? FUEL_ORDER.length : i;
};
/** Pump order — regular to premium, then diesel and the ethanol blends — the card price before the cash one. */
const byPump = <T extends { fuel: string; cash: boolean }>(a: T, b: T) =>
  fuelRank(a.fuel) - fuelRank(b.fuel) || a.fuel.localeCompare(b.fuel) || Number(a.cash) - Number(b.cash);

/** A report's prices, in pump order: what the reporter saw, when they saw it. */
export function reportRows(r: Extract<OpenFumesRecord, { type: "report" }>): PriceRow[] {
  return [...r.prices].sort(byPump).map((p) => ({
    key: `${p.fuel}:${p.cash ? "cash" : "credit"}`,
    fuel: p.fuel,
    price: formatUsd(p.mills),
    cash: p.cash,
    confirmed: false,
    source: p.source,
    freshness: "fresh",
    observedAt: null,
  }));
}

/** A station's current prices, in pump order, each as fresh as it is now: an expired one is a dash. */
export function stationRows(r: Extract<OpenFumesRecord, { type: "station" }>, now: number): PriceRow[] {
  return [...r.prices].sort(byPump).map((p) => {
    const freshness = freshnessOf(p.observedAt, now);
    return {
      key: `${p.fuel}:${p.cash ? "cash" : "credit"}`,
      fuel: p.fuel,
      price: freshness === "expired" ? "—" : formatUsd(p.mills),
      cash: p.cash,
      confirmed: p.confirmed,
      source: p.source,
      freshness,
      observedAt: p.observedAt,
    };
  });
}
