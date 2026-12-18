// @vitest-environment node
/**
 * OpenFumes records read as the v1 spec writes them (its own examples), and
 * the junk a provisional kind number can also carry refused.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chargeWords,
  dateWords,
  evidenceLabel,
  formatUsd,
  fuelLabel,
  openFumesThing,
  osmUrl,
  parseMills,
  pointsWords,
} from "./openfumes";
import {
  claimOverdue,
  claimStatus,
  expiryWords,
  freshnessOf,
  pledgeExpired,
  pumpWarningActive,
  readOpenFumesRecord,
  sameAmount,
  type OpenFumesRecord,
} from "./openfumesRecord";
import { reportRows, stationRows } from "./openfumesRows";
import { describeThing } from "./thing";

const T = 1_796_850_000;
const DAY = 86_400;
const REPORT_ID = "e".repeat(64);
const ALICE = "a".repeat(64);
const BOB = "b".repeat(64);
const ev = (kind: number, tags: string[][], content = "", created_at = T) => ({ kind, tags, content, created_at });

function as<K extends OpenFumesRecord["type"]>(r: OpenFumesRecord | null, type: K) {
  expect(r?.type).toBe(type);
  return r as Extract<OpenFumesRecord, { type: K }>;
}

type Ev = Parameters<typeof openFumesThing>[0];
const readFrom = new WeakMap<object, Ev>();

/** The record the card and the page draw; what every surface reads (lib/openfumes) must accept exactly the same events. */
function read(e: Ev): OpenFumesRecord | null {
  const full = readOpenFumesRecord(e);
  expect(full === null).toBe(openFumesThing(e) === null);
  if (full) readFrom.set(full, e);
  return full;
}

/** What every surface says of the event a record was read from: its title and facts (lib/openfumes, kept by lib/thing). */
function openFumesHeadline(r: OpenFumesRecord) {
  const thing = openFumesThing(readFrom.get(r)!);
  return thing && { title: thing.title, facts: thing.facts };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("amounts", () => {
  it("reads a decimal string into thousandths of a dollar, never through a float", () => {
    expect(parseMills("2.899")).toBe(2899);
    expect(parseMills("3")).toBe(3000);
    expect(parseMills("0.48")).toBe(480);
    expect(parseMills("0.1")).toBe(100);
    // 0.1 + 0.2 is not 0.3 in floating point: here it is 300.
    expect((parseMills("0.1") ?? 0) + (parseMills("0.2") ?? 0)).toBe(parseMills("0.3"));
  });

  it("refuses more than three decimals, signs, exponents, spaces and empty parts", () => {
    for (const bad of ["2.8999", "-2.899", "+2.8", "1e3", " 2.8", "2.", ".5", "", "2,899", "abc"])
      expect(parseMills(bad)).toBeNull();
    expect(parseMills(undefined)).toBeNull();
  });

  it("refuses a whole part longer than nine digits, as the spec's scorer does", () => {
    expect(parseMills("123456789.999")).toBe(123_456_789_999);
    expect(parseMills("1234567890")).toBeNull();
    expect(parseMills("0000000001.5")).toBeNull();
  });

  it("writes dollars with two decimals, or three when the third says something", () => {
    expect(formatUsd(2899)).toBe("$2.899");
    expect(formatUsd(480)).toBe("$0.48");
    expect(formatUsd(3000)).toBe("$3.00");
    expect(formatUsd(1_234_500)).toBe("$1,234.50");
  });

  it("matches two amounts within $0.011, as the scorer does", () => {
    expect(sameAmount(2890, 2899)).toBe(true);
    expect(sameAmount(2899, 2911)).toBe(false);
  });
});

describe("words", () => {
  it("names the fuels as the pump does, E15 for unl88, and keeps an unknown code", () => {
    expect(["regular", "midgrade", "premium", "diesel", "e85", "unl88", "kerosene"].map(fuelLabel)).toEqual([
      "Regular",
      "Midgrade",
      "Premium",
      "Diesel",
      "E85",
      "E15",
      "kerosene",
    ]);
  });

  it("says a charging price per its basis, or Free", () => {
    expect(chargeWords({ basis: "kwh", mills: 480 })).toBe("$0.48 per kWh");
    expect(chargeWords({ basis: "minute", mills: 50 })).toBe("$0.05 per minute");
    expect(chargeWords({ basis: "hour", mills: 2000 })).toBe("$2.00 per hour");
    expect(chargeWords({ basis: "session", mills: 1000 })).toBe("$1.00 per session");
    expect(chargeWords({ basis: "free", mills: null })).toBe("Free");
  });

  it("counts points with their sign", () => {
    expect(pointsWords(20)).toBe("+20 points");
    expect(pointsWords(1)).toBe("+1 point");
  });

  it("writes a date that reads the same whenever it is read", () => {
    expect(dateWords(new Date(2026, 11, 9, 15, 40).getTime() / 1000)).toBe("Dec 9, 2026");
  });

  it("links an OpenStreetMap element and says any other id in words", () => {
    expect(osmUrl("osm:node/123456789")).toBe("https://www.openstreetmap.org/node/123456789");
    expect(osmUrl("osm:way/42")).toBe("https://www.openstreetmap.org/way/42");
    expect(osmUrl("osm:relation/7")).toBe("https://www.openstreetmap.org/relation/7");
    expect(osmUrl("osm:area/7")).toBeNull();
    expect(osmUrl("osm:node/12a")).toBeNull();
    expect(osmUrl("afdc:123456")).toBeNull();
  });

  it("refuses an OpenStreetMap id with leading zeros, which is no element's id", () => {
    expect(osmUrl("osm:node/0123")).toBeNull();
    expect(osmUrl("osm:node/0")).toBeNull();
    expect(
      describeThing(
        ev(1573, [
          ["station", "osm:node/0123"],
          ["price", "regular", "2.899"],
        ]),
      )?.link,
    ).toBeNull();
  });

  it("says where a name was seen, and only the site a link goes to", () => {
    expect(evidenceLabel({ source: "sign", url: null })).toBe("On the sign");
    expect(evidenceLabel({ source: "receipt", url: null })).toBe("On a receipt");
    expect(evidenceLabel({ source: "link", url: "https://www.example.com/corner-fuel" })).toBe("example.com");
  });
});

describe("time", () => {
  it("labels a gas price fresh under a day, aging to 3, stale to 14, then expired", () => {
    expect(freshnessOf(T, T + DAY - 1)).toBe("fresh");
    expect(freshnessOf(T, T + DAY)).toBe("aging");
    expect(freshnessOf(T, T + 3 * DAY)).toBe("stale");
    expect(freshnessOf(T, T + 14 * DAY)).toBe("stale");
    expect(freshnessOf(T, T + 14 * DAY + 1)).toBe("expired");
  });

  it("gives a charging price 7, 30 and 90 days", () => {
    expect(freshnessOf(T, T + 6 * DAY, "charging")).toBe("fresh");
    expect(freshnessOf(T, T + 7 * DAY, "charging")).toBe("aging");
    expect(freshnessOf(T, T + 30 * DAY, "charging")).toBe("stale");
    expect(freshnessOf(T, T + 91 * DAY, "charging")).toBe("expired");
  });

  it("ends a pump warning 7 days after it was last seen", () => {
    const w = { fuel: "regular", shownMills: 3899, cash: false, chargedMills: 3099, lastSeen: T, reports: 1 };
    expect(pumpWarningActive(w, T + 7 * DAY - 1)).toBe(true);
    expect(pumpWarningActive(w, T + 7 * DAY)).toBe(false);
  });

  it("expires a pledge at its time and calls a claim overdue after 14 days", () => {
    expect(pledgeExpired(T, T - 1)).toBe(false);
    expect(pledgeExpired(T, T)).toBe(true);
    expect(claimOverdue(T, T + 14 * DAY)).toBe(false);
    expect(claimOverdue(T, T + 14 * DAY + 1)).toBe(true);
  });

  it("calls a claim paid by a zap receipt, unpaid only when a complete ask found none after 14 days", () => {
    const late = T + 15 * DAY;
    // A receipt pays it, however late.
    expect(claimStatus(T, { found: true, complete: false }, late)).toBe("paid");
    expect(claimStatus(T, { found: true, complete: true }, late)).toBe("paid");
    // Age alone says nothing: the receipts may not have been asked for, or the relay did not finish.
    expect(claimStatus(T, { found: false, complete: false }, late)).toBeNull();
    expect(claimStatus(T, { found: false, complete: true }, late)).toBe("unpaid");
    // Not yet due.
    expect(claimStatus(T, { found: false, complete: true }, T + DAY)).toBeNull();
    expect(claimStatus(null, { found: false, complete: true }, late)).toBeNull();
  });

  it("says when a pledge ends by the calendar: today, tomorrow, in N days", () => {
    const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime() / 1000;
    expect(expiryWords(at(11, 18), at(11, 9))).toBe("Expires today");
    // Two hours away, but past midnight: tomorrow, not today.
    expect(expiryWords(at(12, 1), at(11, 23))).toBe("Expires tomorrow");
    expect(expiryWords(at(17, 0, 30), at(11, 23))).toBe("Expires in 6 days");
    expect(expiryWords(at(11, 8), at(11, 9))).toBe("Expired Dec 11");
  });

  it("puts the year on a date outside the current one", () => {
    const now = new Date(2026, 0, 10, 12).getTime() / 1000;
    expect(expiryWords(new Date(2025, 11, 3, 12).getTime() / 1000, now)).toBe("Expired Dec 3, 2025");
    expect(expiryWords(new Date(2027, 2, 1, 12).getTime() / 1000, now)).toBe("Expires Mar 1, 2027");
    expect(expiryWords(new Date(2026, 2, 1, 12).getTime() / 1000, now)).toBe("Expires Mar 1");
  });
});

describe("a fuel price report (1573)", () => {
  const spec = ev(1573, [
    ["station", "osm:node/123456789"],
    ["g", "dngy5k"],
    ["observed_at", "1796850000"],
    ["price", "regular", "2.899"],
    ["price", "diesel", "3.459", "cash"],
    ["currency", "USD"],
    ["unit", "gal"],
    ["evidence", "none"],
    ["client", "openfumes"],
  ]);

  it("reads the spec's example: the station, its cell, when, and each price with cash marked", () => {
    const r = as(read(spec), "report");
    expect(r).toMatchObject({ station: "osm:node/123456789", geohash: "dngy5k", observedAt: 1796850000 });
    expect(r.prices).toEqual([
      { fuel: "regular", mills: 2899, cash: false, source: null },
      { fuel: "diesel", mills: 3459, cash: true, source: null },
    ]);
    // No place in the headline: the card and the page add the city (openFumesParts).
    expect(openFumesHeadline(r)).toEqual({
      title: "Gas prices",
      facts: ["Regular $2.899", "Diesel $3.459 cash"],
    });
  });

  it("marks the fuels each kind of evidence backs, and a pump that showed another price than the receipt", () => {
    const r = as(
      read(
        ev(1573, [
          ["station", "osm:node/1"],
          ["price", "regular", "2.899"],
          ["price", "midgrade", "3.199"],
          ["price", "premium", "3.499"],
          ["evidence", "receipt", "regular", "premium"],
          ["evidence", "photo", "midgrade"],
          ["pump", "regular", "3.899"],
          ["pump", "premium", "3.49"],
        ]),
      ),
      "report",
    );
    expect(r.prices.map((p) => p.source)).toEqual(["receipt", "photo", "receipt"]);
    expect(r.pump).toEqual([
      { fuel: "regular", mills: 3899, receipts: [{ fuel: "regular", mills: 2899, cash: false }], mismatch: true },
      // 3.49 and 3.499 are one price.
      { fuel: "premium", mills: 3490, receipts: [{ fuel: "premium", mills: 3499, cash: false }], mismatch: false },
    ]);
  });

  it("reads a pump only beside a receipt for its fuel, never against a typed or photographed price", () => {
    const r = as(
      read(
        ev(1573, [
          ["price", "regular", "2.899"],
          ["price", "premium", "3.499"],
          ["evidence", "photo", "premium"],
          // Typed, and from a photo: the spec puts a pump only beside a receipt, and nothing here was paid.
          ["pump", "regular", "3.899"],
          ["pump", "premium", "3.999"],
        ]),
      ),
      "report",
    );
    expect(r.pump).toEqual([]);
  });

  it("matches a pump against every receipt-backed price of its fuel, the card and the cash one alike", () => {
    const r = as(
      read(
        ev(1573, [
          ["price", "regular", "2.999"],
          ["price", "regular", "2.899", "cash"],
          ["evidence", "receipt", "regular"],
          // The pump showed the cash price: it matches one receipt-backed price, so nothing is wrong.
          ["pump", "regular", "2.899"],
        ]),
      ),
      "report",
    );
    expect(r.pump[0]).toMatchObject({ fuel: "regular", mismatch: false });
    const wrong = as(
      read(
        ev(1573, [
          ["price", "regular", "2.899", "cash"],
          ["evidence", "receipt", "regular"],
          ["pump", "regular", "3.099"],
        ]),
      ),
      "report",
    );
    // The receipt was for the cash price: the warning says so, rather than calling it the card price.
    expect(wrong.pump).toEqual([
      { fuel: "regular", mills: 3099, receipts: [{ fuel: "regular", mills: 2899, cash: true }], mismatch: true },
    ]);
  });

  it("keeps one price per fuel and payment type, the first, so every row has its own key", () => {
    const r = as(
      read(
        ev(1573, [
          ["price", "regular", "2.899"],
          ["price", "regular", "2.799"],
          ["price", "regular", "2.699", "cash"],
        ]),
      ),
      "report",
    );
    expect(r.prices.map((p) => [p.mills, p.cash])).toEqual([
      [2899, false],
      [2699, true],
    ]);
    const keys = reportRows(r).map((x) => x.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("drops a price with a payment the spec has no word for", () => {
    const r = as(
      read(
        ev(1573, [
          ["price", "regular", "2.899", "debit"],
          ["price", "diesel", "3.459", "cash"],
        ]),
      ),
      "report",
    );
    expect(r.prices).toEqual([{ fuel: "diesel", mills: 3459, cash: true, source: null }]);
    expect(read(ev(1573, [["price", "regular", "2.899", "debit"]]))).toBeNull();
  });

  it("orders its rows as the pumps do, the card price before the cash one", () => {
    const r = as(
      read(
        ev(1573, [
          ["price", "diesel", "3.459"],
          ["price", "regular", "2.799", "cash"],
          ["price", "regular", "2.899"],
        ]),
      ),
      "report",
    );
    expect(reportRows(r).map((x) => `${x.fuel} ${x.price}${x.cash ? " cash" : ""}`)).toEqual([
      "regular $2.899",
      "regular $2.799 cash",
      "diesel $3.459",
    ]);
  });

  it("refuses a report with no price it can read, or in another currency or unit", () => {
    expect(read(ev(1573, [["price", "regular", "2.8999"]]))).toBeNull();
    expect(read(ev(1573, [["station", "osm:node/1"]]))).toBeNull();
    expect(
      read(
        ev(1573, [
          ["price", "regular", "1.799"],
          ["currency", "EUR"],
        ]),
      ),
    ).toBeNull();
    expect(
      read(
        ev(1573, [
          ["price", "regular", "1.799"],
          ["unit", "l"],
        ]),
      ),
    ).toBeNull();
  });

  it("is a thing every surface can draw, linked to the station on OpenStreetMap", () => {
    const thing = describeThing(spec);
    expect(thing).toMatchObject({
      title: "Gas prices",
      link: "https://www.openstreetmap.org/node/123456789",
      detail: { type: "openfumes", kind: "report" },
    });
  });
});

describe("a station's prices (31573)", () => {
  const spec = ev(31573, [
    ["d", "osm:node/123456789"],
    ["g", "dngy5k"],
    ["price", "regular", "2.899", "credit", "confirmed", String(T), REPORT_ID],
    ["price", "diesel", "3.459", "cash", "reported", String(T - 5 * DAY), REPORT_ID, "receipt"],
    ["price", "premium", "3.999", "credit", "reported", String(T - 20 * DAY), REPORT_ID],
    ["pump", "regular", "3.899", "credit", "3.099", String(T - DAY), "2"],
    ["rules", "v1"],
  ]);

  it("reads each price's payment, status, time, report and source, and the pump warnings", () => {
    const r = as(read(spec), "station");
    expect(r.station).toBe("osm:node/123456789");
    expect(r.prices[0]).toEqual({
      fuel: "regular",
      mills: 2899,
      cash: false,
      confirmed: true,
      observedAt: T,
      reportId: REPORT_ID,
      source: null,
    });
    expect(r.prices[1]).toMatchObject({ cash: true, confirmed: false, source: "receipt" });
    expect(r.pumpWarnings).toEqual([
      { fuel: "regular", shownMills: 3899, cash: false, chargedMills: 3099, lastSeen: T - DAY, reports: 2 },
    ]);
  });

  it("dims a stale price with its age and dashes an expired one", () => {
    const rows = stationRows(as(read(spec), "station"), T + 3600);
    expect(rows.map((x) => [x.fuel, x.price, x.freshness])).toEqual([
      ["regular", "$2.899", "fresh"],
      ["premium", "—", "expired"],
      ["diesel", "$3.459", "stale"],
    ]);
  });

  it("says in a line the prices current when it was updated, with that date, whenever it is read", () => {
    vi.useFakeTimers();
    const facts = ["Regular $2.899", `Updated ${dateWords(T)}`];
    // Diesel was 5 days older than the newest price, premium 20: stale already, so not in the line.
    expect(openFumesHeadline(as(read(spec), "station"))).toEqual({ title: "Gas prices", facts });
    // lib/thing keeps this per event: the same words a month on, and nothing in them claims to be current.
    vi.setSystemTime((T + 3600) * 1000);
    expect(describeThing({ ...spec })?.facts).toEqual(facts);
    vi.setSystemTime((T + 30 * DAY) * 1000);
    expect(describeThing({ ...spec })?.facts).toEqual(facts);
  });

  it("keeps one price and one pump warning per fuel and payment type", () => {
    const r = as(
      read(
        ev(31573, [
          ["d", "osm:node/1"],
          ["price", "regular", "2.899", "credit", "reported", String(T)],
          ["price", "regular", "2.999", "credit", "confirmed", String(T)],
          ["pump", "regular", "3.899", "credit", "3.099", String(T), "1"],
          ["pump", "regular", "3.999", "credit", "3.099", String(T), "1"],
        ]),
      ),
      "station",
    );
    expect(r.prices.map((p) => p.mills)).toEqual([2899]);
    expect(r.pumpWarnings.map((w) => w.shownMills)).toEqual([3899]);
    expect(stationRows(r, T).map((x) => x.key)).toEqual(["regular:credit"]);
  });

  it("refuses a price with an unknown payment or status, and an event with nothing it can read", () => {
    expect(
      read(
        ev(31573, [
          ["d", "x"],
          ["price", "regular", "2.899", "debit", "reported", String(T)],
        ]),
      ),
    ).toBeNull();
    expect(
      read(
        ev(31573, [
          ["d", "x"],
          ["price", "regular", "2.899", "credit", "maybe", String(T)],
        ]),
      ),
    ).toBeNull();
    expect(read(ev(31573, [["d", "x"]]))).toBeNull();
  });
});

describe("the scorer's points, a bounty and its claim (1574, 1575, 1576)", () => {
  it("reads points for a report: how many, why, who earned them and for what", () => {
    const r = as(
      read(
        ev(1574, [
          ["p", ALICE],
          ["e", REPORT_ID],
          ["station", "osm:node/123456789"],
          ["fuel", "regular"],
          ["points", "20"],
          ["reason", "price_change"],
          ["payment", "cash"],
          ["rules", "v1"],
        ]),
      ),
      "points",
    );
    expect(r).toMatchObject({ points: 20, reason: "price_change", reporter: ALICE, report: REPORT_ID, cash: true });
    expect(openFumesHeadline(r)).toEqual({ title: "+20 points", facts: ["New price reported", "Regular", "Cash"] });
  });

  it("reads points for a charger by its speed, and refuses an award with no number", () => {
    const r = as(
      read(
        ev(1574, [
          ["p", ALICE],
          ["charger", "afdc:1"],
          ["speed", "fast"],
          ["points", "3"],
          ["reason", "confirmation"],
        ]),
      ),
      "points",
    );
    expect(openFumesHeadline(r)?.facts).toEqual(["Confirmed a price", "Fast charger"]);
    expect(read(ev(1574, [["points", "lots"]]))).toBeNull();
  });

  it("refuses points that are not a whole number above zero, and a payment the spec has no word for", () => {
    for (const bad of ["0", "-5", "1.5", "1234567890"]) expect(read(ev(1574, [["points", bad]]))).toBeNull();
    expect(
      read(
        ev(1574, [
          ["points", "20"],
          ["payment", "debit"],
        ]),
      ),
    ).toBeNull();
    expect(
      as(
        read(
          ev(1574, [
            ["points", "20"],
            ["payment", "credit"],
          ]),
        ),
        "points",
      ).cash,
    ).toBe(false);
  });

  it("reads a bounty: its sats, the fuel or any, when it ends and its note", () => {
    const r = as(
      read(
        ev(
          1575,
          [
            ["station", "osm:node/123456789"],
            ["g", "dngy5k"],
            ["amount", "500"],
            ["expires_at", String(T + 7 * DAY)],
          ],
          "  Please!  ",
        ),
      ),
      "pledge",
    );
    expect(r).toMatchObject({ sats: 500, fuel: null, expiresAt: T + 7 * DAY, note: "Please!" });
    // The date it ends, not "in 7 days": lib/thing keeps these words per event.
    expect(openFumesHeadline(r)).toEqual({
      title: "500 sats for the next gas price",
      facts: [`Until ${dateWords(T + 7 * DAY)}`],
    });
    const week = ["expires_at", String(T + 7 * DAY)];
    // A fuel is said in the title, as the pump names it.
    const diesel = as(read(ev(1575, [["amount", "21"], ["fuel", "diesel"], week])), "pledge");
    expect(openFumesHeadline(diesel)?.title).toBe("21 sats for the next diesel price");
    const e15 = as(read(ev(1575, [["amount", "21"], ["fuel", "unl88"], week])), "pledge");
    expect(openFumesHeadline(e15)?.title).toBe("21 sats for the next E15 price");
    expect(describeThing(ev(1575, [["amount", "500"], week], "A note"))?.description).toBe("A note");
    expect(read(ev(1575, [["amount", "0"], week]))).toBeNull();
    expect(read(ev(1575, [["amount", "5.5"], week]))).toBeNull();
  });

  it("refuses a bounty outside the spec's 21 to 50,000 sats, or ending later than 30 days on", () => {
    const at = (amount: string, expires: number | null) =>
      read(ev(1575, [["amount", amount], ...(expires === null ? [] : [["expires_at", String(expires)]])]));
    expect(at("21", T + DAY)?.type).toBe("pledge");
    expect(at("50000", T + 30 * DAY)?.type).toBe("pledge");
    expect(at("20", T + DAY)).toBeNull();
    expect(at("50001", T + DAY)).toBeNull();
    expect(at("500", T + 30 * DAY + 1)).toBeNull();
    // Ending before it was made, or never.
    expect(at("500", T)).toBeNull();
    expect(at("500", null)).toBeNull();
    // Refused, it is drawn as any other event, not as a bounty.
    expect(
      describeThing(
        ev(1575, [
          ["amount", "100000"],
          ["expires_at", String(T + DAY)],
        ]),
      ),
    ).toBeNull();
  });

  it("reads a claim's parties and events by their roles, and says nothing in a line about paying it", () => {
    const r = as(
      read(
        ev(1576, [
          ["e", "c".repeat(64), "", "pledge"],
          ["e", REPORT_ID, "", "report"],
          ["p", ALICE, "", "pledger"],
          ["p", BOB, "", "reporter"],
          ["station", "osm:node/123456789"],
          ["amount", "500"],
        ]),
      ),
      "claim",
    );
    expect(r).toMatchObject({ sats: 500, pledger: ALICE, reporter: BOB, pledge: "c".repeat(64), report: REPORT_ID });
    // Paid or not is its zap receipts' to say (hooks/useClaimPayment), at render: never its age, never kept.
    expect(openFumesHeadline(r)).toEqual({ title: "500 sats bounty earned", facts: [] });
    vi.useFakeTimers();
    vi.setSystemTime((T + 30 * DAY) * 1000);
    expect(describeThing({ ...ev(1576, [["amount", "500"]]) })?.facts).toEqual([]);
  });
});

describe("a station name, a key move and a charging price (1577, 1578, 1579)", () => {
  it("reads a name and its evidence, an https link only", () => {
    const r = as(
      read(
        ev(1577, [
          ["station", "osm:node/123456789"],
          ["name", "Corner Fuel"],
          ["evidence", "link", "https://example.com/corner-fuel"],
          ["evidence", "link", "http://example.org/plain"],
          ["evidence", "sign"],
        ]),
      ),
      "name",
    );
    expect(r.evidence).toEqual([
      { source: "link", url: "https://example.com/corner-fuel" },
      { source: "sign", url: null },
    ]);
    expect(openFumesHeadline(r)).toEqual({
      title: "Corner Fuel",
      facts: ["Gas station name", "example.com", "On the sign"],
    });
    expect(read(ev(1577, [["station", "osm:node/1"]]))).toBeNull();
  });

  it("shows no link that hides where it goes: a user name, a host with no dot, more than 500 characters", () => {
    const links = [
      "https://user:pw@example.com/x",
      "https://example.org@evil.example/x",
      "https://localhost/x",
      `https://example.com/${"a".repeat(500)}`,
    ];
    const r = as(read(ev(1577, [["name", "Corner Fuel"], ...links.map((l) => ["evidence", "link", l])])), "name");
    expect(r.evidence).toEqual([]);
  });

  it("reads each half of a key move, and refuses a p tag with no direction", () => {
    expect(read(ev(1578, [["p", BOB, "", "to"]]))).toEqual({ type: "move", direction: "to", other: BOB });
    expect(read(ev(1578, [["p", ALICE, "wss://r.example", "from"]]))).toEqual({
      type: "move",
      direction: "from",
      other: ALICE,
    });
    expect(openFumesThing(ev(1578, [["p", ALICE, "", "from"]]))?.title).toBe("Taking over an OpenFumes account");
    expect(read(ev(1578, [["p", BOB]]))).toBeNull();
  });

  it("refuses a key moving to itself", () => {
    expect(read({ ...ev(1578, [["p", BOB, "", "to"]]), pubkey: BOB })).toBeNull();
    expect(read({ ...ev(1578, [["p", BOB, "", "to"]]), pubkey: ALICE })?.type).toBe("move");
  });

  it("reads a charging price with its session fee, free charging, and a fee that is the whole price", () => {
    const spec = as(
      read(
        ev(1579, [
          ["charger", "afdc:123456"],
          ["g", "dngy5k"],
          ["observed_at", "1796850000"],
          ["speed", "fast"],
          ["cost", "kwh", "0.480"],
          ["cost", "session", "1.000"],
          ["currency", "USD"],
        ]),
      ),
      "charging",
    );
    expect(spec).toMatchObject({ charger: "afdc:123456", speed: "fast", cost: { basis: "kwh", mills: 480 } });
    expect(openFumesHeadline(spec)).toEqual({
      title: "$0.48 per kWh",
      facts: ["Fast charger", "$1.00 to start"],
    });
    const free = as(
      read(
        ev(1579, [
          ["speed", "slow"],
          ["cost", "free"],
          ["cost", "session", "1.000"],
        ]),
      ),
      "charging",
    );
    expect(openFumesHeadline(free)).toEqual({ title: "Free charging", facts: ["Slow charger"] });
    const fee = as(read(ev(1579, [["cost", "session", "2.500"]])), "charging");
    expect(openFumesHeadline(fee)?.title).toBe("$2.50 per session");
    expect(read(ev(1579, [["cost", "kwh", "cheap"]]))).toBeNull();
  });
});
