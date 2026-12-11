// @vitest-environment node
/**
 * OpenFumes records read as the v1 spec writes them (its own examples), and
 * the junk a provisional kind number can also carry refused.
 */
import { describe, expect, it } from "vitest";
import {
  chargeWords,
  claimOverdue,
  evidenceLabel,
  expiryWords,
  formatUsd,
  freshnessOf,
  fuelLabel,
  openFumesHeadline,
  osmUrl,
  parseMills,
  placeIdWords,
  pledgeExpired,
  pointsWords,
  pumpWarningActive,
  readOpenFumes,
  sameAmount,
  type OpenFumesRecord,
} from "./openfumes";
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

  it("links an OpenStreetMap element and says any other id in words", () => {
    expect(osmUrl("osm:node/123456789")).toBe("https://www.openstreetmap.org/node/123456789");
    expect(osmUrl("osm:way/42")).toBe("https://www.openstreetmap.org/way/42");
    expect(osmUrl("osm:relation/7")).toBe("https://www.openstreetmap.org/relation/7");
    expect(osmUrl("osm:area/7")).toBeNull();
    expect(osmUrl("osm:node/12a")).toBeNull();
    expect(osmUrl("afdc:123456")).toBeNull();
    expect(placeIdWords("afdc:123456")).toBe("DOE charger 123456");
    expect(placeIdWords("osm:way/42")).toBe("OpenStreetMap way 42");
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

  it("expires a pledge at its time and calls a claim unpaid after 14 days", () => {
    expect(pledgeExpired(T, T - 1)).toBe(false);
    expect(pledgeExpired(T, T)).toBe(true);
    expect(pledgeExpired(null, T)).toBe(false);
    expect(claimOverdue(T, T + 14 * DAY)).toBe(false);
    expect(claimOverdue(T, T + 14 * DAY + 1)).toBe(true);
  });

  it("says when a pledge ends", () => {
    expect(expiryWords(T + 6 * DAY + 10, T)).toBe("Expires in 6 days");
    expect(expiryWords(T + 3600, T)).toBe("Expires today");
    expect(expiryWords(T - 10, T)).toMatch(/^Expired /);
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
    const r = as(readOpenFumes(spec), "report");
    expect(r).toMatchObject({ station: "osm:node/123456789", geohash: "dngy5k", observedAt: 1796850000 });
    expect(r.prices).toEqual([
      { fuel: "regular", mills: 2899, cash: false, source: null },
      { fuel: "diesel", mills: 3459, cash: true, source: null },
    ]);
    // No place in the headline: the card and the page add the city (openFumesParts).
    expect(openFumesHeadline(r, T)).toEqual({
      title: "Gas prices",
      facts: ["Regular $2.899", "Diesel $3.459 cash"],
    });
  });

  it("marks the fuels each kind of evidence backs, and a pump that showed another price", () => {
    const r = as(
      readOpenFumes(
        ev(1573, [
          ["station", "osm:node/1"],
          ["price", "regular", "2.899"],
          ["price", "midgrade", "3.199"],
          ["price", "premium", "3.499"],
          ["evidence", "receipt", "regular"],
          ["evidence", "photo", "midgrade", "premium"],
          ["pump", "regular", "3.899"],
          ["pump", "premium", "3.49"],
        ]),
      ),
      "report",
    );
    expect(r.prices.map((p) => p.source)).toEqual(["receipt", "photo", "photo"]);
    expect(r.pump).toEqual([
      { fuel: "regular", mills: 3899, receiptMills: 2899, mismatch: true },
      // 3.49 and 3.499 are one price.
      { fuel: "premium", mills: 3490, receiptMills: 3499, mismatch: false },
    ]);
    expect(openFumesHeadline(r, T).facts).toContain("Pump mismatch");
  });

  it("orders its rows as the pumps do, the card price before the cash one", () => {
    const r = as(
      readOpenFumes(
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
    expect(readOpenFumes(ev(1573, [["price", "regular", "2.8999"]]))).toBeNull();
    expect(readOpenFumes(ev(1573, [["station", "osm:node/1"]]))).toBeNull();
    expect(
      readOpenFumes(
        ev(1573, [
          ["price", "regular", "1.799"],
          ["currency", "EUR"],
        ]),
      ),
    ).toBeNull();
    expect(
      readOpenFumes(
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
      detail: { type: "openfumes", record: { type: "report" } },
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
    const r = as(readOpenFumes(spec), "station");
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
    const rows = stationRows(as(readOpenFumes(spec), "station"), T + 3600);
    expect(rows.map((x) => [x.fuel, x.price, x.freshness])).toEqual([
      ["regular", "$2.899", "fresh"],
      ["premium", "—", "expired"],
      ["diesel", "$3.459", "stale"],
    ]);
  });

  it("leaves an expired price and an old pump warning out of what it says in a line", () => {
    const r = as(readOpenFumes(spec), "station");
    expect(openFumesHeadline(r, T + 3600)).toEqual({
      title: "Gas prices",
      facts: ["Regular $2.899", "Diesel $3.459 cash", "Pump mismatch"],
    });
    expect(openFumesHeadline(r, T + 30 * DAY).facts).toEqual([]);
  });

  it("refuses a price with an unknown payment or status, and an event with nothing it can read", () => {
    expect(
      readOpenFumes(
        ev(31573, [
          ["d", "x"],
          ["price", "regular", "2.899", "debit", "reported", String(T)],
        ]),
      ),
    ).toBeNull();
    expect(
      readOpenFumes(
        ev(31573, [
          ["d", "x"],
          ["price", "regular", "2.899", "credit", "maybe", String(T)],
        ]),
      ),
    ).toBeNull();
    expect(readOpenFumes(ev(31573, [["d", "x"]]))).toBeNull();
  });
});

describe("the scorer's points, a bounty and its claim (1574, 1575, 1576)", () => {
  it("reads points for a report: how many, why, who earned them and for what", () => {
    const r = as(
      readOpenFumes(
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
    expect(openFumesHeadline(r, T)).toEqual({ title: "+20 points", facts: ["New price reported", "Regular", "Cash"] });
  });

  it("reads points for a charger by its speed, and refuses an award with no number", () => {
    const r = as(
      readOpenFumes(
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
    expect(openFumesHeadline(r, T).facts).toEqual(["Confirmed a price", "Fast charger"]);
    expect(readOpenFumes(ev(1574, [["points", "lots"]]))).toBeNull();
  });

  it("reads a bounty: its sats, the fuel or any, when it ends and its note", () => {
    const r = as(
      readOpenFumes(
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
    expect(openFumesHeadline(r, T)).toEqual({
      title: "500 sats for the next gas price",
      facts: ["Expires in 7 days"],
    });
    // A fuel is said in the title, as the pump names it.
    const diesel = as(
      readOpenFumes(
        ev(1575, [
          ["amount", "21"],
          ["fuel", "diesel"],
        ]),
      ),
      "pledge",
    );
    expect(openFumesHeadline(diesel, T).title).toBe("21 sats for the next diesel price");
    const e15 = as(
      readOpenFumes(
        ev(1575, [
          ["amount", "21"],
          ["fuel", "unl88"],
        ]),
      ),
      "pledge",
    );
    expect(openFumesHeadline(e15, T).title).toBe("21 sats for the next E15 price");
    expect(describeThing(ev(1575, [["amount", "500"]], "A note"))?.description).toBe("A note");
    expect(readOpenFumes(ev(1575, [["amount", "0"]]))).toBeNull();
    expect(readOpenFumes(ev(1575, [["amount", "5.5"]]))).toBeNull();
  });

  it("reads a claim's parties and events by their roles, and calls it unpaid after 14 days", () => {
    const r = as(
      readOpenFumes(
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
    expect(openFumesHeadline(r, T + DAY)).toEqual({ title: "500 sats bounty earned", facts: [] });
    expect(openFumesHeadline(r, T + 15 * DAY).facts).toEqual(["Unpaid after 14 days"]);
  });
});

describe("a station name, a key move and a charging price (1577, 1578, 1579)", () => {
  it("reads a name and its evidence, an https link only", () => {
    const r = as(
      readOpenFumes(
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
    expect(openFumesHeadline(r, T)).toEqual({
      title: "Corner Fuel",
      facts: ["Gas station name", "example.com", "On the sign"],
    });
    expect(readOpenFumes(ev(1577, [["station", "osm:node/1"]]))).toBeNull();
  });

  it("reads each half of a key move, and refuses a p tag with no direction", () => {
    expect(readOpenFumes(ev(1578, [["p", BOB, "", "to"]]))).toEqual({ type: "move", direction: "to", other: BOB });
    expect(readOpenFumes(ev(1578, [["p", ALICE, "wss://r.example", "from"]]))).toEqual({
      type: "move",
      direction: "from",
      other: ALICE,
    });
    expect(openFumesHeadline({ type: "move", direction: "from", other: ALICE }, T).title).toBe(
      "Taking over an OpenFumes account",
    );
    expect(readOpenFumes(ev(1578, [["p", BOB]]))).toBeNull();
  });

  it("reads a charging price with its session fee, free charging, and a fee that is the whole price", () => {
    const spec = as(
      readOpenFumes(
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
    expect(openFumesHeadline(spec, T)).toEqual({
      title: "$0.48 per kWh",
      facts: ["Fast charger", "$1.00 to start"],
    });
    const free = as(
      readOpenFumes(
        ev(1579, [
          ["speed", "slow"],
          ["cost", "free"],
          ["cost", "session", "1.000"],
        ]),
      ),
      "charging",
    );
    expect(openFumesHeadline(free, T)).toEqual({ title: "Free charging", facts: ["Slow charger"] });
    const fee = as(readOpenFumes(ev(1579, [["cost", "session", "2.500"]])), "charging");
    expect(openFumesHeadline(fee, T).title).toBe("$2.50 per session");
    expect(readOpenFumes(ev(1579, [["cost", "kwh", "cheap"]]))).toBeNull();
  });
});
