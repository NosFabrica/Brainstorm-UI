/**
 * An OpenFumes record as its card and its page draw it (lib/openfumes reads
 * what every surface needs): which evidence backs each price on a report, a
 * pump that showed one price and charged another, and what is fresh, expired
 * or unpaid now. Only the card (components/search/OpenFumesCard) and the page
 * (components/share/things/OpenFumesPage) import it, both loaded lazily, so
 * none of it is in the entry chunk.
 *
 * What depends on the time is asked with it, never stored: the same record
 * reads as fresh today and stale next week.
 */
import {
  chargeOf,
  firstPerPair,
  HEX64,
  moveOf,
  nameEvidence,
  openFumesThing,
  parseMills,
  pledgeOf,
  pointsOf,
  reportPrices,
  sats,
  stationPrice,
  stationPump,
  asSpeed,
  tagOf,
  unixOf,
  type BasePrice,
  type ChargeCost,
  type EventLike,
} from "@/lib/openfumes";

export type Freshness = "fresh" | "aging" | "stale" | "expired";

/** Where a reported price was read from; null when it was typed. `station` is reserved by the spec. */
export type PriceSource = "receipt" | "photo" | "sign" | "station";

export interface ReportedPrice extends BasePrice {
  source: PriceSource | null;
}

/**
 * What a pump showed for a fuel the reporter has a receipt for (the spec puts a
 * `pump` tag only beside one). The receipt is what was paid.
 */
export interface PumpReading {
  fuel: string;
  /** What the pump showed. */
  mills: number;
  /** The fuel's prices that a receipt backs — a card and a cash one, when the reporter gave both. */
  receipts: BasePrice[];
  /** The pump showed none of them (more than the spec's $0.011 apart from each). */
  mismatch: boolean;
}

export interface StationPrice extends BasePrice {
  confirmed: boolean;
  observedAt: number;
  reportId: string | null;
  source: PriceSource | null;
}

/** A pump at a station that showed one amount and charged another (31573's `pump` tag). */
export interface PumpWarning {
  fuel: string;
  shownMills: number;
  cash: boolean;
  chargedMills: number;
  lastSeen: number;
  reports: number;
}

export type OpenFumesRecord =
  | {
      type: "report";
      station: string | null;
      geohash: string | null;
      observedAt: number | null;
      /** One per fuel and payment type, the first the event gives. */
      prices: ReportedPrice[];
      pump: PumpReading[];
    }
  | {
      type: "station";
      station: string | null;
      geohash: string | null;
      /** One per fuel and payment type, the first the event gives. */
      prices: StationPrice[];
      pumpWarnings: PumpWarning[];
    }
  | {
      type: "points";
      points: number;
      reason: string | null;
      reporter: string | null;
      /** The report (or name report) that earned them. */
      report: string | null;
      station: string | null;
      fuel: string | null;
      charger: string | null;
      speed: "fast" | "slow" | null;
      cash: boolean;
    }
  | {
      type: "pledge";
      sats: number;
      station: string | null;
      geohash: string | null;
      /** Null: any fuel wins it. */
      fuel: string | null;
      expiresAt: number;
      note: string | null;
    }
  | {
      type: "claim";
      sats: number;
      pledger: string | null;
      reporter: string | null;
      pledge: string | null;
      report: string | null;
      station: string | null;
      /** The winning report's time, which the claim carries: the 14 days to pay run from it. */
      createdAt: number | null;
    }
  | {
      type: "name";
      name: string;
      station: string | null;
      geohash: string | null;
      evidence: { source: string; url: string | null }[];
    }
  | {
      type: "move";
      /** `to`: this key moves its account to `other`; `from`: this key takes over `other`'s. */
      direction: "to" | "from";
      other: string;
    }
  | {
      type: "charging";
      charger: string | null;
      geohash: string | null;
      observedAt: number | null;
      speed: "fast" | "slow" | null;
      cost: ChargeCost;
      sessionFeeMills: number | null;
    };

const DAY = 86_400;

/** Two amounts match when they differ by no more than $0.011 (the spec's rule: 2.89 and 2.899 are one price). */
export const sameAmount = (a: number, b: number) => Math.abs(a - b) <= 11;

export const asSource = (s: string | undefined): PriceSource | null =>
  s === "receipt" || s === "photo" || s === "sign" || s === "station" ? s : null;

/** The most precise `g` the event carries (NIP-52 events often carry every prefix). */
function geohashOf(ev: EventLike): string | null {
  let best: string | null = null;
  for (const t of ev.tags) {
    const g = t[0] === "g" ? t[1]?.trim().toLowerCase() : undefined;
    if (g && /^[0-9b-hjkmnp-z]+$/.test(g) && (!best || g.length > best.length)) best = g;
  }
  return best;
}

/** A tag naming someone or something by role (`["p", key, relay, role]`), or the first of its letter. */
const keyOf = (ev: EventLike, k: string, role?: string): string | null =>
  ev.tags.find((t) => t[0] === k && (role === undefined || t[3] === role) && HEX64.test(t[1] ?? ""))?.[1] ?? null;

/**
 * A report's evidence: one tag per source with the fuels it is for, a fuel in
 * at most one (the first that names it wins); fuels in none were typed.
 */
function sourcesOf(ev: EventLike): Map<string, PriceSource> {
  const sourceOf = new Map<string, PriceSource>();
  for (const t of ev.tags) {
    const source = t[0] === "evidence" ? asSource(t[1]) : null;
    if (source) for (const fuel of t.slice(2)) if (fuel && !sourceOf.has(fuel)) sourceOf.set(fuel, source);
  }
  return sourceOf;
}

/**
 * What each pump showed against what a receipt for the same fuel charged, as
 * the spec's scorer compares them: only for a fuel a receipt backs (evidence
 * is per fuel, so it backs the card and the cash price alike), and a reading
 * is a mismatch only when it matches none of them. One reading per fuel, the
 * first.
 */
function pumpReadings(ev: EventLike, prices: ReportedPrice[]): PumpReading[] {
  const out: PumpReading[] = [];
  for (const t of ev.tags) {
    if (t[0] !== "pump" || !t[1]?.trim() || out.some((p) => p.fuel === t[1])) continue;
    const mills = parseMills(t[2]);
    const receipts = prices
      .filter((p) => p.fuel === t[1] && p.source === "receipt")
      .map(({ fuel, mills: m, cash }) => ({ fuel, mills: m, cash }))
      // The card price before the cash one, as the price list has them.
      .sort((a, b) => Number(a.cash) - Number(b.cash));
    if (mills === null || receipts.length === 0) continue;
    out.push({ fuel: t[1], mills, receipts, mismatch: !receipts.some((p) => sameAmount(p.mills, mills)) });
  }
  return out;
}

function readRecord(ev: EventLike): OpenFumesRecord | null {
  const thing = openFumesThing(ev);
  if (!thing) return null;
  const station = tagOf(ev, "station") ?? null;
  const observedAt = unixOf(tagOf(ev, "observed_at")) ?? ev.created_at ?? null;
  switch (thing.type) {
    case "report": {
      const sourceOf = sourcesOf(ev);
      const prices = reportPrices(ev).map((p) => ({ ...p, source: sourceOf.get(p.fuel) ?? null }));
      return { type: "report", station, geohash: geohashOf(ev), observedAt, prices, pump: pumpReadings(ev, prices) };
    }
    case "station": {
      const prices: StationPrice[] = [];
      const pumpWarnings: PumpWarning[] = [];
      for (const t of ev.tags) {
        const price = stationPrice(t);
        if (price)
          prices.push({
            ...price,
            confirmed: t[4] === "confirmed",
            reportId: HEX64.test(t[6] ?? "") ? t[6] : null,
            source: asSource(t[7]),
          });
        const pump = stationPump(t);
        const reports = Number(t[6]);
        if (pump) pumpWarnings.push({ ...pump, reports: Number.isInteger(reports) && reports > 0 ? reports : 1 });
      }
      return {
        type: "station",
        station: tagOf(ev, "d") ?? null,
        geohash: geohashOf(ev),
        prices: firstPerPair(prices),
        pumpWarnings: firstPerPair(pumpWarnings),
      };
    }
    case "points": {
      const { points, cash } = pointsOf(ev)!;
      return {
        type: "points",
        points,
        cash,
        reason: tagOf(ev, "reason") ?? null,
        reporter: keyOf(ev, "p"),
        report: keyOf(ev, "e"),
        station,
        fuel: tagOf(ev, "fuel") ?? null,
        charger: tagOf(ev, "charger") ?? null,
        speed: asSpeed(tagOf(ev, "speed")),
      };
    }
    case "pledge":
      return {
        type: "pledge",
        ...pledgeOf(ev)!,
        station,
        geohash: geohashOf(ev),
        fuel: tagOf(ev, "fuel") ?? null,
        note: thing.note,
      };
    case "claim":
      return {
        type: "claim",
        sats: sats(tagOf(ev, "amount"))!,
        pledger: keyOf(ev, "p", "pledger"),
        reporter: keyOf(ev, "p", "reporter"),
        pledge: keyOf(ev, "e", "pledge"),
        report: keyOf(ev, "e", "report"),
        station,
        createdAt: ev.created_at ?? null,
      };
    case "name":
      return { type: "name", name: thing.title, station, geohash: geohashOf(ev), evidence: nameEvidence(ev) };
    case "move":
      return { type: "move", ...moveOf(ev)! };
    case "charging":
      return {
        type: "charging",
        ...chargeOf(ev)!,
        charger: thing.place,
        geohash: geohashOf(ev),
        observedAt,
        speed: asSpeed(tagOf(ev, "speed")),
      };
  }
}

const records = new WeakMap<object, OpenFumesRecord | null>();

/**
 * The OpenFumes record an event is, with everything its card and page draw;
 * null exactly when lib/openfumes calls it no OpenFumes event (it reads the
 * same lines, and refuses nothing more). Read once per event object.
 */
export function readOpenFumesRecord(ev: EventLike): OpenFumesRecord | null {
  let record = records.get(ev);
  if (record === undefined) {
    record = readRecord(ev);
    records.set(ev, record);
  }
  return record;
}

// ——— Time ———

/**
 * How old a price is, as the spec labels it: a gas price is fresh under a day,
 * aging to three, stale to 14 and then expired; a charging price changes less
 * often — 7, 30 and 90 days.
 */
export function freshnessOf(observedAt: number, now: number, of: "fuel" | "charging" = "fuel"): Freshness {
  const [fresh, aging, stale] = of === "fuel" ? [1, 3, 14] : [7, 30, 90];
  const age = now - observedAt;
  if (age < fresh * DAY) return "fresh";
  if (age < aging * DAY) return "aging";
  if (age <= stale * DAY) return "stale";
  return "expired";
}

/** A pump warning counts for 7 days after it was last seen. */
export const pumpWarningActive = (w: { lastSeen: number }, now: number): boolean => now - w.lastSeen < 7 * DAY;

/** A pledge stops counting at its `expires_at`. */
export const pledgeExpired = (expiresAt: number, now: number): boolean => now >= expiresAt;

/** 14 days after the winning report, a claim no zap receipt has paid counts as unpaid. */
export const claimOverdue = (createdAt: number | null, now: number): boolean =>
  createdAt !== null && now - createdAt > 14 * DAY;

/**
 * Whether a claim was paid, by its zap receipts (kind 9735 that `e`-tag it):
 * paid once one is in hand; unpaid only when the ask for them came back
 * complete with none and the 14 days to pay are over; otherwise nothing is
 * said — not yet due, or not known.
 */
export function claimStatus(
  createdAt: number | null,
  receipts: { found: boolean; complete: boolean },
  now: number,
): "paid" | "unpaid" | null {
  if (receipts.found) return "paid";
  return receipts.complete && claimOverdue(createdAt, now) ? "unpaid" : null;
}

let monthDay: Intl.DateTimeFormat | undefined;
let monthDayYear: Intl.DateTimeFormat | undefined;

/** "Dec 3", or "Dec 3, 2025" outside the current year. Made the first time it is needed. */
function dayWords(at: number, now: number): string {
  const date = new Date(at * 1000);
  if (date.getFullYear() === new Date(now * 1000).getFullYear()) {
    monthDay ??= new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
    return monthDay.format(date);
  }
  monthDayYear ??= new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
  return monthDayYear.format(date);
}

/** Whole calendar days from `now` to `at`, in the reader's time zone. */
function calendarDays(at: number, now: number): number {
  const day = (t: number) => {
    const d = new Date(t * 1000);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / (DAY * 1000);
  };
  return day(at) - day(now);
}

/** "Expires today" (the calendar day), "Expires tomorrow", "Expires in 6 days", "Expires Jan 9", "Expired Dec 3". */
export function expiryWords(expiresAt: number, now: number): string {
  if (now >= expiresAt) return `Expired ${dayWords(expiresAt, now)}`;
  const days = calendarDays(expiresAt, now);
  if (days === 0) return "Expires today";
  if (days === 1) return "Expires tomorrow";
  if (days < 30) return `Expires in ${days} days`;
  return `Expires ${dayWords(expiresAt, now)}`;
}
