/**
 * OpenFumes (openfumes.org): crowd-sourced US gas and EV-charging prices on
 * Nostr, read as its v1 spec writes them (docs/spec/openfumes-v1.md in the
 * project's repo, 2026-12-10; the kind numbers are still provisional).
 *
 * A driver reports what a station's sign, pump or receipt shows (1573) or what
 * a charger costs (1579), names a station the map has no name for (1577), or
 * puts sats on the next report at a station (1575). The scorer keeps one
 * current price list per station (31573), awards points (1574) and says who
 * won a pledge (1576). A person moving to another key signs one half of the
 * move with each key (1578).
 *
 * Amounts are decimal strings with up to three decimals: they are read into
 * thousandths of a dollar ("mills"), never a float, so "2.899" stays 2899.
 * What is fresh, expired or overdue depends on now, so it is asked of a
 * record with the time, never stored in it.
 */

type EventLike = { kind: number; tags: string[][]; content: string; created_at?: number };

export const OPENFUMES_REPORT_KIND = 1573;
export const OPENFUMES_POINTS_KIND = 1574;
export const OPENFUMES_PLEDGE_KIND = 1575;
export const OPENFUMES_CLAIM_KIND = 1576;
export const OPENFUMES_NAME_KIND = 1577;
export const OPENFUMES_MOVE_KIND = 1578;
export const OPENFUMES_CHARGING_KIND = 1579;
export const OPENFUMES_STATION_KIND = 31573;

/** Every kind lib/openfumes reads. */
export const OPENFUMES_KINDS: readonly number[] = [
  OPENFUMES_REPORT_KIND,
  OPENFUMES_POINTS_KIND,
  OPENFUMES_PLEDGE_KIND,
  OPENFUMES_CLAIM_KIND,
  OPENFUMES_NAME_KIND,
  OPENFUMES_MOVE_KIND,
  OPENFUMES_CHARGING_KIND,
  OPENFUMES_STATION_KIND,
];

/** Where a reported price was read from; null when it was typed. `station` is reserved by the spec. */
export type PriceSource = "receipt" | "photo" | "sign" | "station";
export type ChargeBasis = "free" | "kwh" | "minute" | "hour" | "session";
export type Freshness = "fresh" | "aging" | "stale" | "expired";

export interface ReportedPrice {
  fuel: string;
  mills: number;
  cash: boolean;
  source: PriceSource | null;
}

/** What a pump showed for a fuel the reporter also has a receipt for. */
export interface PumpReading {
  fuel: string;
  mills: number;
  /** The receipt's price for the same fuel, when the report has one. */
  receiptMills: number | null;
  /** The pump showed something other than the receipt charged (more than the spec's $0.011 apart). */
  mismatch: boolean;
}

export interface StationPrice {
  fuel: string;
  mills: number;
  cash: boolean;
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

export interface ChargeCost {
  /** `session` only when a session fee is the whole price; beside another basis it is `sessionFeeMills`. */
  basis: ChargeBasis;
  /** Null for free charging. */
  mills: number | null;
}

export type OpenFumesRecord =
  | {
      type: "report";
      station: string | null;
      geohash: string | null;
      observedAt: number | null;
      prices: ReportedPrice[];
      pump: PumpReading[];
    }
  | {
      type: "station";
      station: string | null;
      geohash: string | null;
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
      expiresAt: number | null;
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

// ——— Amounts ———

/**
 * "2.899" as 2899, "3" as 3000, "0.48" as 480: thousandths of a dollar. Null for
 * anything but digits with an optional dot and at most three decimals — no sign,
 * no exponent, no spaces — as Quartz's UsdAmount reads it.
 */
export function parseMills(text: string | undefined): number | null {
  if (!text || text.length > 15 || !/^\d+(\.\d{1,3})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
}

/** 2899 as "$2.899", 480 as "$0.48", 3000 as "$3.00": three decimals only when the third is not a zero. */
export function formatUsd(mills: number): string {
  const whole = Math.floor(mills / 1000).toLocaleString("en-US");
  const fraction = String(mills % 1000).padStart(3, "0");
  return `$${whole}.${fraction.endsWith("0") ? fraction.slice(0, 2) : fraction}`;
}

/** Two amounts match when they differ by no more than $0.011 (the spec's rule: 2.89 and 2.899 are one price). */
export const sameAmount = (a: number, b: number) => Math.abs(a - b) <= 11;

/** Whole sats from an `amount` tag, or null. */
function sats(text: string | undefined): number | null {
  if (!text || !/^\d{1,15}$/.test(text)) return null;
  const n = Number(text);
  return n > 0 ? n : null;
}

// ——— Words ———

const FUELS: Record<string, string> = {
  regular: "Regular",
  midgrade: "Midgrade",
  premium: "Premium",
  diesel: "Diesel",
  e85: "E85",
  // 88 octane with 15% ethanol, sold as E15.
  unl88: "E15",
};

/** A fuel as the pump names it; an unknown code as written. */
export const fuelLabel = (code: string): string => FUELS[code] ?? code;

const SOURCES: Record<PriceSource, string> = {
  receipt: "Receipt",
  photo: "Pump photo",
  sign: "Price sign",
  station: "Station",
};

export const sourceLabel = (source: PriceSource): string => SOURCES[source];

const REASONS: Record<string, string> = {
  price_change: "New price reported",
  confirmation: "Confirmed a price",
  confirmed_bonus: "Their price was confirmed",
  station_name: "Named a station",
  name_confirmation: "Confirmed a station name",
};

/** Why points were awarded; an unknown reason as written. */
export const reasonLabel = (reason: string): string => REASONS[reason] ?? reason;

export const speedLabel = (speed: "fast" | "slow"): string => (speed === "fast" ? "Fast charger" : "Slow charger");

/** "$0.48 per kWh", "$2.00 per hour", "Free". */
export function chargeWords(cost: ChargeCost): string {
  if (cost.basis === "free" || cost.mills === null) return "Free";
  const per = { kwh: "kWh", minute: "minute", hour: "hour", session: "session" }[cost.basis];
  return `${formatUsd(cost.mills)} per ${per}`;
}

/** "+20 points", "+1 point". */
export const pointsWords = (points: number): string =>
  `${points >= 0 ? "+" : "−"}${Math.abs(points).toLocaleString("en-US")} ${Math.abs(points) === 1 ? "point" : "points"}`;

export const satsWords = (n: number): string => `${n.toLocaleString("en-US")} ${n === 1 ? "sat" : "sats"}`;

/** What a name's evidence says: where it was seen, or the site a link goes to. */
export function evidenceLabel(e: { source: string; url: string | null }): string | null {
  if (e.source === "link" && e.url) {
    try {
      return new URL(e.url).host.replace(/^www\./, "");
    } catch {
      return null;
    }
  }
  if (e.source === "sign") return "On the sign";
  if (e.source === "receipt") return "On a receipt";
  return null;
}

// ——— Places ———

const OSM = /^osm:(node|way|relation)\/(\d+)$/;

/** `osm:node/123` on openstreetmap.org, or null when the id is not an OpenStreetMap element. */
export function osmUrl(id: string | null | undefined): string | null {
  const m = id ? OSM.exec(id) : null;
  return m ? `https://www.openstreetmap.org/${m[1]}/${m[2]}` : null;
}

/** "OpenStreetMap node 123456789", "DOE charger 123456", or the id as written. */
export function placeIdWords(id: string): string {
  const osm = OSM.exec(id);
  if (osm) return `OpenStreetMap ${osm[1]} ${osm[2]}`;
  const afdc = /^afdc:(\S+)$/.exec(id);
  if (afdc) return `DOE charger ${afdc[1]}`;
  return id;
}

// ——— Time ———

const DAY = 86_400;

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
export const pumpWarningActive = (w: PumpWarning, now: number): boolean => now - w.lastSeen < 7 * DAY;

/** A pledge stops counting at its `expires_at`. */
export const pledgeExpired = (expiresAt: number | null, now: number): boolean => expiresAt !== null && now >= expiresAt;

/** A claim not paid 14 days after the winning report counts as unpaid. */
export const claimOverdue = (createdAt: number | null, now: number): boolean =>
  createdAt !== null && now - createdAt > 14 * DAY;

const MONTH_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });

/** "Expires in 6 days", "Expires today", "Expired Dec 3". */
export function expiryWords(expiresAt: number, now: number): string {
  const date = MONTH_DAY.format(new Date(expiresAt * 1000));
  if (now >= expiresAt) return `Expired ${date}`;
  const days = Math.floor((expiresAt - now) / DAY);
  if (days === 0) return "Expires today";
  if (days < 30) return `Expires in ${days} ${days === 1 ? "day" : "days"}`;
  return `Expires ${date}`;
}

// ——— Reading ———

const HEX64 = /^[0-9a-f]{64}$/;
const tagOf = (ev: EventLike, k: string): string | undefined =>
  ev.tags.find((t) => t[0] === k && t[1]?.trim())?.[1]?.trim();
const unixOf = (text: string | undefined): number | null =>
  text && /^\d{1,12}$/.test(text) && Number(text) > 0 ? Number(text) : null;

/** The most precise `g` the event carries (NIP-52 events often carry every prefix). */
function geohashOf(ev: EventLike): string | null {
  let best: string | null = null;
  for (const t of ev.tags) {
    const g = t[0] === "g" ? t[1]?.trim().toLowerCase() : undefined;
    if (g && /^[0-9b-hjkmnp-z]+$/.test(g) && (!best || g.length > best.length)) best = g;
  }
  return best;
}

const asSource = (s: string | undefined): PriceSource | null =>
  s === "receipt" || s === "photo" || s === "sign" || s === "station" ? s : null;
const asSpeed = (s: string | undefined): "fast" | "slow" | null => (s === "fast" || s === "slow" ? s : null);
/** A tag naming someone by role (`["p", key, relay, role]`). */
const keyWithRole = (ev: EventLike, k: string, role: string): string | null => {
  const key = ev.tags.find((t) => t[0] === k && t[3] === role && HEX64.test(t[1] ?? ""))?.[1];
  return key ?? null;
};
const firstKey = (ev: EventLike, k: string): string | null =>
  ev.tags.find((t) => t[0] === k && HEX64.test(t[1] ?? ""))?.[1] ?? null;

/** Version one prices US dollars per gallon only: a report that says otherwise is not drawn in dollars. */
const priced = (ev: EventLike, unit: boolean) =>
  (tagOf(ev, "currency") ?? "USD") === "USD" && (!unit || (tagOf(ev, "unit") ?? "gal") === "gal");

function readReport(ev: EventLike): OpenFumesRecord | null {
  if (!priced(ev, true)) return null;
  // Evidence: one tag per source with the fuels it is for; fuels in none were typed.
  const sourceOf = new Map<string, PriceSource>();
  for (const t of ev.tags) {
    const source = t[0] === "evidence" ? asSource(t[1]) : null;
    if (source) for (const fuel of t.slice(2)) if (fuel && !sourceOf.has(fuel)) sourceOf.set(fuel, source);
  }
  const prices: ReportedPrice[] = [];
  for (const t of ev.tags) {
    if (t[0] !== "price" || !t[1]?.trim()) continue;
    const mills = parseMills(t[2]);
    if (mills === null) continue;
    prices.push({ fuel: t[1], mills, cash: t[3] === "cash", source: sourceOf.get(t[1]) ?? null });
  }
  if (prices.length === 0) return null;
  const pump: PumpReading[] = [];
  for (const t of ev.tags) {
    if (t[0] !== "pump" || !t[1]?.trim()) continue;
    const mills = parseMills(t[2]);
    if (mills === null) continue;
    // The receipt's price for the fuel: the one read from a receipt, else any for it.
    const receipt =
      prices.find((p) => p.fuel === t[1] && p.source === "receipt") ?? prices.find((p) => p.fuel === t[1]);
    const receiptMills = receipt?.mills ?? null;
    pump.push({
      fuel: t[1],
      mills,
      receiptMills,
      mismatch: receiptMills !== null && !sameAmount(mills, receiptMills),
    });
  }
  return {
    type: "report",
    station: tagOf(ev, "station") ?? null,
    geohash: geohashOf(ev),
    observedAt: unixOf(tagOf(ev, "observed_at")) ?? ev.created_at ?? null,
    prices,
    pump,
  };
}

function readStation(ev: EventLike): OpenFumesRecord | null {
  const prices: StationPrice[] = [];
  const pumpWarnings: PumpWarning[] = [];
  for (const t of ev.tags) {
    if (t[0] === "price" && t[1]?.trim()) {
      const mills = parseMills(t[2]);
      const observedAt = unixOf(t[5]);
      if (mills === null || observedAt === null) continue;
      if (t[3] !== "credit" && t[3] !== "cash") continue;
      if (t[4] !== "reported" && t[4] !== "confirmed") continue;
      prices.push({
        fuel: t[1],
        mills,
        cash: t[3] === "cash",
        confirmed: t[4] === "confirmed",
        observedAt,
        reportId: HEX64.test(t[6] ?? "") ? t[6] : null,
        source: asSource(t[7]),
      });
    } else if (t[0] === "pump" && t[1]?.trim()) {
      const shownMills = parseMills(t[2]);
      const chargedMills = parseMills(t[4]);
      const lastSeen = unixOf(t[5]);
      const reports = Number(t[6]);
      if (shownMills === null || chargedMills === null || lastSeen === null) continue;
      if (t[3] !== "credit" && t[3] !== "cash") continue;
      pumpWarnings.push({
        fuel: t[1],
        shownMills,
        cash: t[3] === "cash",
        chargedMills,
        lastSeen,
        reports: Number.isInteger(reports) && reports > 0 ? reports : 1,
      });
    }
  }
  if (prices.length === 0 && pumpWarnings.length === 0) return null;
  return { type: "station", station: tagOf(ev, "d") ?? null, geohash: geohashOf(ev), prices, pumpWarnings };
}

function readPoints(ev: EventLike): OpenFumesRecord | null {
  const raw = tagOf(ev, "points");
  if (!raw || !/^-?\d{1,9}$/.test(raw)) return null;
  return {
    type: "points",
    points: Number(raw),
    reason: tagOf(ev, "reason") ?? null,
    reporter: firstKey(ev, "p"),
    report: firstKey(ev, "e"),
    station: tagOf(ev, "station") ?? null,
    fuel: tagOf(ev, "fuel") ?? null,
    charger: tagOf(ev, "charger") ?? null,
    speed: asSpeed(tagOf(ev, "speed")),
    cash: tagOf(ev, "payment") === "cash",
  };
}

function readPledge(ev: EventLike): OpenFumesRecord | null {
  const amount = sats(tagOf(ev, "amount"));
  if (amount === null) return null;
  return {
    type: "pledge",
    sats: amount,
    station: tagOf(ev, "station") ?? null,
    geohash: geohashOf(ev),
    fuel: tagOf(ev, "fuel") ?? null,
    expiresAt: unixOf(tagOf(ev, "expires_at")),
    note: ev.content.trim() || null,
  };
}

function readClaim(ev: EventLike): OpenFumesRecord | null {
  const amount = sats(tagOf(ev, "amount"));
  if (amount === null) return null;
  return {
    type: "claim",
    sats: amount,
    pledger: keyWithRole(ev, "p", "pledger"),
    reporter: keyWithRole(ev, "p", "reporter"),
    pledge: keyWithRole(ev, "e", "pledge"),
    report: keyWithRole(ev, "e", "report"),
    station: tagOf(ev, "station") ?? null,
    createdAt: ev.created_at ?? null,
  };
}

function readName(ev: EventLike): OpenFumesRecord | null {
  const name = tagOf(ev, "name");
  if (!name) return null;
  const evidence: { source: string; url: string | null }[] = [];
  for (const t of ev.tags) {
    if (t[0] !== "evidence" || !t[1]) continue;
    if (t[1] === "link") {
      // Anyone can give any link: only an https one is shown, and it says which site it goes to.
      if (t[2]?.startsWith("https://")) evidence.push({ source: "link", url: t[2] });
    } else evidence.push({ source: t[1], url: null });
  }
  return { type: "name", name, station: tagOf(ev, "station") ?? null, geohash: geohashOf(ev), evidence };
}

function readMove(ev: EventLike): OpenFumesRecord | null {
  const t = ev.tags.find((x) => x[0] === "p" && HEX64.test(x[1] ?? "") && (x[3] === "to" || x[3] === "from"));
  return t ? { type: "move", direction: t[3] as "to" | "from", other: t[1] } : null;
}

function readCharging(ev: EventLike): OpenFumesRecord | null {
  if (!priced(ev, false)) return null;
  let cost: ChargeCost | null = null;
  let sessionFeeMills: number | null = null;
  for (const t of ev.tags) {
    if (t[0] !== "cost") continue;
    if (t[1] === "free") cost ??= { basis: "free", mills: null };
    else if (t[1] === "kwh" || t[1] === "minute" || t[1] === "hour") {
      const mills = parseMills(t[2]);
      if (mills !== null) cost ??= { basis: t[1], mills };
    } else if (t[1] === "session") sessionFeeMills ??= parseMills(t[2]);
  }
  // A session fee on its own is the whole price: per session.
  if (!cost && sessionFeeMills !== null) return chargingOf(ev, { basis: "session", mills: sessionFeeMills }, null);
  if (!cost) return null;
  return chargingOf(ev, cost, cost.basis === "free" ? null : sessionFeeMills);
}

function chargingOf(ev: EventLike, cost: ChargeCost, sessionFeeMills: number | null): OpenFumesRecord {
  return {
    type: "charging",
    charger: tagOf(ev, "charger") ?? null,
    geohash: geohashOf(ev),
    observedAt: unixOf(tagOf(ev, "observed_at")) ?? ev.created_at ?? null,
    speed: asSpeed(tagOf(ev, "speed")),
    cost,
    sessionFeeMills,
  };
}

/** The OpenFumes record an event is, or null for another kind or one missing what its kind needs. */
export function readOpenFumes(ev: EventLike): OpenFumesRecord | null {
  switch (ev.kind) {
    case OPENFUMES_REPORT_KIND:
      return readReport(ev);
    case OPENFUMES_STATION_KIND:
      return readStation(ev);
    case OPENFUMES_POINTS_KIND:
      return readPoints(ev);
    case OPENFUMES_PLEDGE_KIND:
      return readPledge(ev);
    case OPENFUMES_CLAIM_KIND:
      return readClaim(ev);
    case OPENFUMES_NAME_KIND:
      return readName(ev);
    case OPENFUMES_MOVE_KIND:
      return readMove(ev);
    case OPENFUMES_CHARGING_KIND:
      return readCharging(ev);
    default:
      return null;
  }
}

/** "Regular $2.899", "Diesel $3.459 cash": a price as one short fact. */
export const priceFact = (p: { fuel: string; mills: number; cash: boolean }): string =>
  `${fuelLabel(p.fuel)} ${formatUsd(p.mills)}${p.cash ? " cash" : ""}`;

/** What every surface calls the record: its title, and its few quiet facts. */
export function openFumesHeadline(r: OpenFumesRecord, now: number): { title: string; facts: string[] } {
  switch (r.type) {
    case "report":
      return {
        title: "Gas price report",
        facts: [...r.prices.map(priceFact), ...(r.pump.some((p) => p.mismatch) ? ["Pump mismatch"] : [])],
      };
    case "station": {
      // An expired price says nothing about today: it is left out of the facts.
      const current = r.prices.filter((p) => freshnessOf(p.observedAt, now) !== "expired");
      const warned = r.pumpWarnings.some((w) => pumpWarningActive(w, now));
      return {
        title: "Gas station prices",
        facts: [...current.map(priceFact), ...(warned ? ["Pump mismatch"] : [])],
      };
    }
    case "points":
      return {
        title: pointsWords(r.points),
        facts: [
          r.reason ? reasonLabel(r.reason) : null,
          r.fuel ? fuelLabel(r.fuel) : null,
          r.speed ? speedLabel(r.speed) : null,
          r.cash ? "Cash" : null,
        ].filter((f): f is string => !!f),
      };
    case "pledge":
      return {
        title: `${satsWords(r.sats)} for the next price report`,
        facts: [
          r.fuel ? fuelLabel(r.fuel) : "Any fuel",
          r.expiresAt !== null ? expiryWords(r.expiresAt, now) : null,
        ].filter((f): f is string => !!f),
      };
    case "claim":
      return {
        title: `${satsWords(r.sats)} bounty earned`,
        facts: claimOverdue(r.createdAt, now) ? ["Unpaid after 14 days"] : [],
      };
    case "name":
      return {
        title: r.name,
        facts: ["Gas station name", ...r.evidence.map(evidenceLabel).filter((f): f is string => !!f)],
      };
    case "move":
      return {
        title: r.direction === "to" ? "Moving my OpenFumes account" : "Taking over an OpenFumes account",
        facts: [],
      };
    case "charging":
      return {
        title: r.cost.basis === "free" ? "Free charging" : chargeWords(r.cost),
        facts: [
          r.speed ? speedLabel(r.speed) : null,
          r.sessionFeeMills ? `${formatUsd(r.sessionFeeMills)} session fee` : null,
        ].filter((f): f is string => !!f),
      };
  }
}

// ——— Rows ———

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
