// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { setColumns } from "./columns";
import type { Corpus } from "./corpus";
import { EditionClock } from "./edition";
import { BRAINSTORM_LINKS } from "./links";
import { check, parsePage } from "./validate";

const HEX = "0123456789abcdef";
let made = 0;
const post = (kind: number, title: string, tags: string[][] = [], content = "", author = "a"): NostrEvent => {
  const n = made++;
  const id = (HEX[Math.floor(n / 16)] + HEX[n % 16]).repeat(32);
  return {
    id,
    pubkey: author.repeat(64),
    kind,
    content,
    tags: [["d", `d-${n}`], ["title", title], ...tags],
    created_at: 1_798_000_000,
    sig: "",
  };
};
const at = (iso: string) => String(Date.parse(iso) / 1000);

const radio = post(30311, "Glass Radio", [["starts", at("2026-12-22T15:22:00Z")]], "", "b");
const tv = post(30311, "Cyberspace TV", [["starts", at("2026-11-30T18:14:00Z")]], "", "b");
const party = post(30311, "Party Room", [], "", "c");
const record = post(30402, "Some Girls (COC 39108)", [
  ["price", "15", "USD"],
  ["condition", "Very good plus"],
]);
const watch = post(30402, "Orologio al quarzo senza marca", [["price", "21000", "SATS"]]);
const sold = post(30402, "Echo Dot 4", [
  ["price", "30", "EUR"],
  ["status", "sold"],
]);
const phone = post(
  30402,
  "Open source phone",
  [["price", "99", "USD"]],
  "Runs anything.\n\nThis listing is crossposted - Do NOT pay on this profile.\n\nContact the seller.",
);
const vignola = post(31923, "Meetup Vignola", [
  ["start", at("2026-12-23T19:00:00Z")],
  ["end", at("2026-12-23T21:00:00Z")],
  ["start_tzid", "Europe/Rome"],
  [
    "location",
    "Circolo Paradosso, 40, Via San Giovanni, Bocchirolo, Spilamberto, Modena, Emilia-Romagna, 41057, Italy",
  ],
]);
const fair = post(31922, "Winter Fair", [
  ["start", "2027-01-21"],
  ["location", "Elmhurst"],
]);
const locker = post(30402, "Lightning Locker", [["price", "550"]]);
const long = post(
  30402,
  "Phone, boxed",
  [["price", "99", "USD"]],
  `${"It comes with a case and a cable and ".repeat(6)}please do NOT pay on this profile but write to the seller first, ${"who answers most days ".repeat(8)}`,
);
const zoneless = post(31923, "Pranzo", [
  ["start", at("2026-12-28T18:00:00Z")],
  ["location", "Rome, Italy"],
]);
const hosted = post(30311, "The Goat Feeder", [["p", "e".repeat(64), "", "host"]], "", "b");
const undated = post(31923, "Some day", []);
const note = { ...post(1, ""), tags: [], content: "Frost on the hill." };

const corpus = {
  desks: {
    all: [radio, tv, party, record, watch, sold, phone, vignola, fair, undated, locker, long, zoneless, hosted, note],
  },
  profiles: {
    [radio.pubkey]: { name: "zap.stream", nip05: null },
    [record.pubkey]: { name: "Logues", nip05: null },
    ["e".repeat(64)]: { name: "Ann", nip05: null },
  },
  art: [],
  until: Date.parse("2026-12-23T00:41:00Z") / 1000,
} as unknown as Corpus;

const NEW_YORK = EditionClock.of("America/New_York")!;
const cite = (event: NostrEvent, text = "x") => `<a href="${BRAINSTORM_LINKS.citation(event)}">${text}</a>`;
const line = (event: NostrEvent) => `<div class="wire-item" data-post="${event.id}"></div>`;

/** The page of `body` with its columns set, and its lines as text. */
function set(body: string, language: string | null = "en-US") {
  const doc = parsePage(`<!doctype html><html><head></head><body>${body}</body></html>`);
  setColumns(doc, corpus, NEW_YORK, language);
  const lines = Array.from(doc.querySelectorAll(".wire-item"), (el) => el.textContent!.replace(/\s+/g, " ").trim());
  return { doc, lines, html: doc.body.innerHTML };
}
const cell = (head: string, ...events: NostrEvent[]) =>
  `<div class="agate"><div class="cell"><div class="box-head">${head}</div>${events.map(line).join("")}</div></div>`;

describe("the columns the app sets", () => {
  it("prints a stream's own start, and its host", () => {
    expect(set(cell("On Air", radio, tv, party, hosted)).lines).toEqual([
      "Glass Radio · since 10:22 a.m. · zap.stream",
      "Cyberspace TV · since Nov 30, 1:14 p.m. · zap.stream",
      "Party Room",
      "The Goat Feeder · Ann",
    ]);
  });

  it("prints a listing's own price, condition and seller, under the writer's heading", () => {
    const { lines, doc } = set(cell("For Sale", record, watch));
    expect(lines).toEqual([
      "Some Girls (COC 39108) · $15 · Very good plus · Logues",
      "Orologio al quarzo senza marca · 21,000 sats · Logues",
    ]);
    expect(doc.querySelector(".box-head")!.textContent).toBe("For Sale");
  });

  it("leaves out a price that names no currency", () => {
    expect(set(cell("For Sale", locker)).lines).toEqual(["Lightning Locker · Logues"]);
  });

  it("prints a seller's own warning about paying, word for word", () => {
    expect(set(cell("For Sale", phone)).lines[0]).toContain(
      "This listing is crossposted - Do NOT pay on this profile.",
    );
  });

  it("cuts a warning too long for a column to the seller's words around it", () => {
    const { doc, lines } = set(cell("For Sale", long));
    const quoted = doc.querySelector("q")!.textContent!;
    expect(quoted).toContain("do NOT pay on this profile but write to the seller first");
    expect(long.content).toContain(quoted);
    expect(quoted.length).toBeLessThanOrEqual(200);
    expect(lines[0]).toContain(`\u2026 ${quoted} \u2026`);
  });

  it("prints an event on its own clock, with its zone, and in order of date", () => {
    expect(set(cell("Coming Up", fair, vignola)).lines).toEqual([
      "Meetup Vignola · Wed, Dec 23, 8:00 – 10:00 p.m. GMT+1 · Circolo Paradosso, Via San Giovanni, Modena, Emilia-Romagna, Italy",
      "Winter Fair · Thu, Jan 21, 2027 · Elmhurst",
    ]);
  });

  it("names the zone of an event that gives none, so the reader's own isn't taken for the place's", () => {
    expect(set(cell("Coming Up", zoneless)).lines).toEqual(["Pranzo · Mon, Dec 28, 1:00 p.m. EST · Rome, Italy"]);
  });

  it("writes dates and numbers in the paper's language", () => {
    expect(set(cell("Agenda", fair) + cell("Zu verkaufen", watch) + cell("Live", tv), "de").lines).toEqual([
      "Winter Fair · Do., 21. Jan. 2027 · Elmhurst",
      "Orologio al quarzo senza marca · 21.000 sats · Logues",
      "Cyberspace TV · 30. Nov., 13:14 · zap.stream",
    ]);
  });

  it("leaves out what is sold, has no date, is any other post or stands there already", () => {
    const { doc, lines } = set(cell("For Sale", sold) + cell("Coming Up", undated, fair, fair) + cell("On Air", note));
    expect(lines).toEqual(["Winter Fair · Thu, Jan 21, 2027 · Elmhurst"]);
    expect(doc.body.textContent).not.toMatch(/For Sale|On Air/);
  });

  it("sorts events and takes out an empty heading whatever they stand in", () => {
    const { lines, doc } = set(
      `<section><div class="band-head"><h2>Coming Up</h2></div>${line(fair)}${line(vignola)}</section>` +
        `<section><div class="band-head"><h2>The Desk</h2></div><div class="col"><h3>For Sale</h3>${line(sold)}<h3>On Air</h3>${line(tv)}</div></section>` +
        `<section><div class="band-head"><h2>The Shop</h2></div><div class="col"><p class="kicker">Today</p><h3>Goods</h3>${line(sold)}</div></section>`,
    );
    expect(lines.map((text) => text.split(" · ")[0])).toEqual(["Meetup Vignola", "Winter Fair", "Cyberspace TV"]);
    expect(Array.from(doc.querySelectorAll("h2, h3, .kicker"), (el) => el.textContent)).toEqual([
      "Coming Up",
      "The Desk",
      "On Air",
    ]);
  });

  it.each([
    [
      "a story in a cell",
      `<div class="cell"><h3>Meetup called off</h3><p>The organiser fell ill.</p><p>${cite(vignola, "Source")}</p></div>`,
    ],
    [
      "news with no link beside a listing",
      `<div class="cell"><ul><li>Relay X went down.</li><li>${cite(record)}</li></ul></div>`,
    ],
    [
      "a stream named in a sentence",
      `<div class="cell"><p><strong>${cite(tv)}</strong> drew a crowd. ${cite(note, "Source")}</p></div>`,
    ],
    [
      "the reader's own section",
      `<div class="box" data-personal="topics"><div class="box-head">Your topics</div><p>Vinyl: ${cite(record)}</p></div>`,
    ],
  ])("leaves %s as the writer wrote it", (_, body) => {
    expect(set(body).html).toBe(body);
  });

  it("empties nothing that has something in it", () => {
    const { doc } = set(
      `<article class="story" data-post="${vignola.id}"><h3>Called off</h3><p>He fell ill.</p></article>`,
    );
    expect(doc.querySelector(".story")!.outerHTML).toBe(
      `<article class="story"><h3>Called off</h3><p>He fell ill.</p></article>`,
    );
  });

  it("fills a line in the reader's own section, and keeps its mark", () => {
    const { doc, lines } = set(
      `<section data-personal="topics"><h2>Your topics</h2><p data-post="${record.id}"></p></section>`,
    );
    expect(lines).toEqual(["Some Girls (COC 39108) · $15 · Very good plus · Logues"]);
    expect(doc.querySelector("a")!.textContent).toBe("Some Girls (COC 39108)");
    expect(doc.querySelector(".wire-item")!.closest("[data-personal]")).not.toBeNull();
  });

  it("makes a page that reads back the same, and still passes the check", () => {
    const { doc, html } = set(
      cell("All", phone, long, tv, vignola) +
        `<ul><li data-post="${record.id}"></li></ul><p>Tonight: <span data-post="${party.id}"></span></p><p data-post="${fair.id}"></p>`,
    );
    expect(parsePage(`<!doctype html><html><head></head><body>${html}</body></html>`).body.innerHTML).toBe(html);
    expect(check(doc, corpus).violations).toEqual([]);
    expect(doc.body.textContent).toContain("Tonight: Party Room");
  });
});
