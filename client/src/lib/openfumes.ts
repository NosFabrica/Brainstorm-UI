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
 * This module is what every surface reads (lib/thing, so the entry chunk):
 * whether an event is an OpenFumes record at all, and its title and few
 * facts. The record itself — who and what it names, which evidence backs a
 * price, a pump that charged something else, how fresh a price is now — is
 * lib/openfumesRecord's, read only by the card and the page in their lazily
 * loaded chunks, from the same line readers, so the two never disagree on
 * what is a record.
 *
 * Amounts are decimal strings with up to three decimals: they are read into
 * thousandths of a dollar ("mills"), never a float, so "2.899" stays 2899.
 * Nothing here depends on the time it is read at: lib/thing keeps what this
 * says per event, so what is fresh, expired or unpaid is the card's and the
 * page's to say at render.
 */

export type EventLike = { kind: number; tags: string[][]; content: string; created_at?: number; pubkey?: string };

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

/** What an OpenFumes event is: one word per kind. */
export type OpenFumesType = "report" | "station" | "points" | "pledge" | "claim" | "name" | "move" | "charging";
export type ChargeBasis = "free" | "kwh" | "minute" | "hour" | "session";

/** A price on a report (`["price", fuel, amount, "cash"?]`). */
export interface BasePrice {
  fuel: string;
  mills: number;
  cash: boolean;
}

export interface ChargeCost {
  /** `session` only when a session fee is the whole price; beside another basis it is `sessionFeeMills`. */
  basis: ChargeBasis;
  /** Null for free charging. */
  mills: number | null;
}

/** What every surface says of a record: lib/thing's title, facts, link and description. */
export interface OpenFumesThing {
  type: OpenFumesType;
  title: string;
  facts: string[];
  /** The station or charger it is about, as the event names it. */
  place: string | null;
  /** A bounty's note. */
  note: string | null;
}

// ——— Amounts ———

/**
 * "2.899" as 2899, "3" as 3000, "0.48" as 480: thousandths of a dollar. Null for
 * anything but one to nine digits with an optional dot and at most three
 * decimals — no sign, no exponent, no spaces — as the spec's scorer reads it.
 */
export function parseMills(text: string | undefined): number | null {
  const m = text ? /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(text) : null;
  return m ? Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0")) : null;
}

/** 2899 as "$2.899", 480 as "$0.48", 3000 as "$3.00": three decimals only when the third is not a zero. */
export function formatUsd(mills: number): string {
  const whole = Math.floor(mills / 1000).toLocaleString("en-US");
  const fraction = String(mills % 1000).padStart(3, "0");
  return `$${whole}.${fraction.endsWith("0") ? fraction.slice(0, 2) : fraction}`;
}

/** Whole sats from an `amount` tag, at least one, or null. */
export function sats(text: string | undefined): number | null {
  return text && /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null;
}

/** What a pledge may put up, and for how long (the spec's Pledges rules). */
export const PLEDGE_SATS = { min: 21, max: 50_000 };
export const PLEDGE_MAX_LIFETIME = 30 * 86_400;

// ——— Words ———

/** Every fuel the app names, in pump order: regular to premium, then diesel and the ethanol blends. */
export const FUELS: Record<string, string> = {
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

/** A fuel inside a sentence: "the next diesel price", "the next E15 price". */
const fuelWord = (code: string): string => {
  const label = fuelLabel(code);
  return /^E\d/.test(label) ? label : label.toLowerCase();
};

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

/** "+20 points", "+1 point": an award is never negative. */
export const pointsWords = (points: number): string =>
  `+${points.toLocaleString("en-US")} ${points === 1 ? "point" : "points"}`;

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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 9, 2026": a date that reads the same whenever it is read. */
export function dateWords(at: number): string {
  const d = new Date(at * 1000);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

// ——— Places ———

/** An OpenStreetMap element, its id without leading zeros (the spec's station id). */
const OSM = /^osm:(node|way|relation)\/([1-9]\d*)$/;

/** `osm:node/123` on openstreetmap.org, or null when the id is not an OpenStreetMap element. */
export function osmUrl(id: string | null | undefined): string | null {
  const m = id ? OSM.exec(id) : null;
  return m ? `https://www.openstreetmap.org/${m[1]}/${m[2]}` : null;
}

// ——— Reading: the lines both readers share ———

export const HEX64 = /^[0-9a-f]{64}$/;
export const tagOf = (ev: EventLike, k: string): string | undefined =>
  ev.tags.find((t) => t[0] === k && t[1]?.trim())?.[1]?.trim();
export const unixOf = (text: string | undefined): number | null =>
  text && /^\d{1,12}$/.test(text) && Number(text) > 0 ? Number(text) : null;
export const asSpeed = (s: string | undefined): "fast" | "slow" | null => (s === "fast" || s === "slow" ? s : null);
const payment = (t: string | undefined) => t === "credit" || t === "cash";

/** Keeps the first of each fuel and payment type: the spec allows one price per pair. */
export function firstPerPair<T extends { fuel: string; cash: boolean }>(lines: T[]): T[] {
  const seen = new Set<string>();
  return lines.filter((p) => !seen.has(`${p.fuel}:${p.cash}`) && !!seen.add(`${p.fuel}:${p.cash}`));
}

/** Version one prices US dollars per gallon only: a report that says otherwise is not drawn in dollars. */
const priced = (ev: EventLike, unit: boolean) =>
  (tagOf(ev, "currency") ?? "USD") === "USD" && (!unit || (tagOf(ev, "unit") ?? "gal") === "gal");

/**
 * A report's prices, one per fuel and payment type: a fuel, an amount, and
 * nothing or `cash` (another payment is no price the spec has). None when it
 * is priced in anything but US dollars per gallon.
 */
export function reportPrices(ev: EventLike): BasePrice[] {
  if (!priced(ev, true)) return [];
  const prices: BasePrice[] = [];
  for (const t of ev.tags) {
    const mills = t[0] === "price" && t[1]?.trim() ? parseMills(t[2]) : null;
    if (mills !== null && (!t[3] || t[3] === "cash")) prices.push({ fuel: t[1], mills, cash: t[3] === "cash" });
  }
  return firstPerPair(prices);
}

/** A station's `price` tag, when whole: fuel, amount, `credit` or `cash`, `reported` or `confirmed`, observed-at. */
export function stationPrice(t: string[]): (BasePrice & { observedAt: number }) | null {
  const mills = t[0] === "price" && t[1]?.trim() ? parseMills(t[2]) : null;
  const observedAt = unixOf(t[5]);
  if (mills === null || observedAt === null || !payment(t[3])) return null;
  return t[4] === "reported" || t[4] === "confirmed" ? { fuel: t[1], mills, cash: t[3] === "cash", observedAt } : null;
}

/** A station's `pump` tag, when whole: fuel, shown, `credit` or `cash`, charged, last seen, reports. */
export function stationPump(
  t: string[],
): { fuel: string; shownMills: number; cash: boolean; chargedMills: number; lastSeen: number } | null {
  const shownMills = t[0] === "pump" && t[1]?.trim() ? parseMills(t[2]) : null;
  const chargedMills = parseMills(t[4]);
  const lastSeen = unixOf(t[5]);
  if (shownMills === null || chargedMills === null || lastSeen === null || !payment(t[3])) return null;
  return { fuel: t[1], shownMills, cash: t[3] === "cash", chargedMills, lastSeen };
}

/** An award's points — a whole number, at least one — and whether for a cash price; null when either is not the spec's. */
export function pointsOf(ev: EventLike): { points: number; cash: boolean } | null {
  const raw = tagOf(ev, "points");
  const paid = tagOf(ev, "payment");
  if (!raw || !/^[1-9]\d{0,8}$/.test(raw) || (paid !== undefined && !payment(paid))) return null;
  return { points: Number(raw), cash: paid === "cash" };
}

/**
 * A pledge's sats and end: 21 to 50,000 sats, ending within 30 days of when it
 * was made. Anything else is not a pledge the scorer honours.
 */
export function pledgeOf(ev: EventLike): { sats: number; expiresAt: number } | null {
  const amount = sats(tagOf(ev, "amount"));
  const expiresAt = unixOf(tagOf(ev, "expires_at"));
  if (amount === null || amount < PLEDGE_SATS.min || amount > PLEDGE_SATS.max || expiresAt === null) return null;
  const lifetime = ev.created_at === undefined ? null : expiresAt - ev.created_at;
  return lifetime !== null && (lifetime <= 0 || lifetime > PLEDGE_MAX_LIFETIME) ? null : { sats: amount, expiresAt };
}

/**
 * A page that shows a name, as the spec's scorer takes one: an https address of
 * at most 500 characters, with a dotted host and no user name or password in
 * it, which would hide where it goes. Anyone can give any link.
 */
function cleanLink(text: string | undefined): string | null {
  if (!text || text.length > 500 || !text.startsWith("https://")) return null;
  try {
    const { username, password, hostname } = new URL(text);
    return username || password || !hostname.includes(".") ? null : text;
  } catch {
    return null;
  }
}

/** A name's evidence: where it was seen, or a link that shows it. */
export function nameEvidence(ev: EventLike): { source: string; url: string | null }[] {
  const evidence: { source: string; url: string | null }[] = [];
  for (const t of ev.tags) {
    if (t[0] !== "evidence" || !t[1]) continue;
    const url = t[1] === "link" ? cleanLink(t[2]) : null;
    if (t[1] !== "link" || url) evidence.push({ source: t[1], url });
  }
  return evidence;
}

/** A key move's other key and direction; a key cannot move to itself. */
export function moveOf(ev: EventLike): { direction: "to" | "from"; other: string } | null {
  const t = ev.tags.find((x) => x[0] === "p" && HEX64.test(x[1] ?? "") && (x[3] === "to" || x[3] === "from"));
  return t && t[1] !== ev.pubkey ? { direction: t[3] as "to" | "from", other: t[1] } : null;
}

/** What charging costs, and a fee to start beside it; null when no `cost` says. */
export function chargeOf(ev: EventLike): { cost: ChargeCost; sessionFeeMills: number | null } | null {
  if (!priced(ev, false)) return null;
  let cost: ChargeCost | null = null;
  let fee: number | null = null;
  for (const t of ev.tags) {
    if (t[0] !== "cost") continue;
    if (t[1] === "free") cost ??= { basis: "free", mills: null };
    else if (t[1] === "kwh" || t[1] === "minute" || t[1] === "hour") {
      const mills = parseMills(t[2]);
      if (mills !== null) cost ??= { basis: t[1], mills };
    } else if (t[1] === "session") fee ??= parseMills(t[2]);
  }
  // A session fee on its own is the whole price: per session.
  if (!cost) return fee === null ? null : { cost: { basis: "session", mills: fee }, sessionFeeMills: null };
  return { cost, sessionFeeMills: cost.basis === "free" ? null : fee };
}

// ——— What every surface says ———

/** "Regular $2.899", "Diesel $3.459 cash": a price as one short fact. */
export const priceFact = (p: BasePrice): string => `${fuelLabel(p.fuel)} ${formatUsd(p.mills)}${p.cash ? " cash" : ""}`;

/** Three days: past it a gas price is stale (the spec's freshness table). */
const AGING = 3 * 86_400;

const facts = (...parts: (string | null | false | undefined)[]): string[] => parts.filter((f): f is string => !!f);

/**
 * What every surface calls an OpenFumes event, or null for another kind or one
 * missing what its kind needs (it is then drawn as any other event): its
 * title and its few quiet facts. Price first: a charging price by what it
 * costs, points and sats by how many.
 *
 * Nothing here changes with the time it is read at (lib/thing keeps it per
 * event): a station's list is the prices that were current when the scorer
 * last updated it, with that date; a pledge says the date it ends. How fresh
 * each price is now, whether a bounty was paid and whether a pump warning
 * still counts are the card's and the page's to say. The city is theirs too
 * ("Gas prices near Washington", components/search/openFumesParts): its list
 * stays out of the entry chunk, which every surface that reads this is in.
 */
export function openFumesThing(ev: EventLike): OpenFumesThing | null {
  const station = tagOf(ev, "station") ?? null;
  const of = (type: OpenFumesType, title: string, f: string[], place = station, note: string | null = null) => ({
    type,
    title,
    facts: f,
    place,
    note,
  });
  switch (ev.kind) {
    case OPENFUMES_REPORT_KIND: {
      const prices = reportPrices(ev);
      return prices.length ? of("report", "Gas prices", prices.map(priceFact)) : null;
    }
    case OPENFUMES_STATION_KIND: {
      const prices = firstPerPair(ev.tags.map(stationPrice).filter((p) => p !== null));
      if (!prices.length && !ev.tags.some((t) => stationPump(t))) return null;
      const latest = prices.reduce((at, p) => Math.max(at, p.observedAt), 0);
      // A price already stale beside the newest one says nothing current, whenever this is read.
      const current = prices.filter((p) => latest - p.observedAt < AGING).map(priceFact);
      return of(
        "station",
        "Gas prices",
        [...current, ...facts(latest > 0 && `Updated ${dateWords(latest)}`)],
        tagOf(ev, "d") ?? null,
      );
    }
    case OPENFUMES_POINTS_KIND: {
      const p = pointsOf(ev);
      const reason = tagOf(ev, "reason");
      const fuel = tagOf(ev, "fuel");
      const speed = asSpeed(tagOf(ev, "speed"));
      return p
        ? of(
            "points",
            pointsWords(p.points),
            facts(reason && reasonLabel(reason), fuel && fuelLabel(fuel), speed && speedLabel(speed), p.cash && "Cash"),
          )
        : null;
    }
    case OPENFUMES_PLEDGE_KIND: {
      const p = pledgeOf(ev);
      const fuel = tagOf(ev, "fuel");
      return p
        ? of(
            "pledge",
            `${satsWords(p.sats)} for the next ${fuel ? fuelWord(fuel) : "gas"} price`,
            [`Until ${dateWords(p.expiresAt)}`],
            station,
            ev.content.trim() || null,
          )
        : null;
    }
    case OPENFUMES_CLAIM_KIND: {
      const n = sats(tagOf(ev, "amount"));
      return n === null ? null : of("claim", `${satsWords(n)} bounty earned`, []);
    }
    case OPENFUMES_NAME_KIND: {
      const name = tagOf(ev, "name");
      return name ? of("name", name, ["Gas station name", ...facts(...nameEvidence(ev).map(evidenceLabel))]) : null;
    }
    case OPENFUMES_MOVE_KIND: {
      const m = moveOf(ev);
      if (!m) return null;
      return of(
        "move",
        m.direction === "to" ? "Moving my OpenFumes account" : "Taking over an OpenFumes account",
        [],
        null,
      );
    }
    case OPENFUMES_CHARGING_KIND: {
      const c = chargeOf(ev);
      const speed = asSpeed(tagOf(ev, "speed"));
      return c
        ? of(
            "charging",
            c.cost.basis === "free" ? "Free charging" : chargeWords(c.cost),
            facts(speed && speedLabel(speed), !!c.sessionFeeMills && `${formatUsd(c.sessionFeeMills)} to start`),
            tagOf(ev, "charger") ?? null,
          )
        : null;
    }
    default:
      return null;
  }
}
