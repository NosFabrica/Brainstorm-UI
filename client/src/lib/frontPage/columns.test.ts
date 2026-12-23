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
const undated = post(31923, "Some day", []);
const note = { ...post(1, ""), tags: [], content: "Frost on the hill." };

const corpus = {
  desks: { all: [radio, tv, party, record, watch, sold, phone, vignola, fair, undated, locker, note] },
  profiles: { [radio.pubkey]: { name: "zap.stream", nip05: null }, [record.pubkey]: { name: "Logues", nip05: null } },
  art: [],
  until: Date.parse("2026-12-23T00:41:00Z") / 1000,
} as unknown as Corpus;

const NEW_YORK = EditionClock.of("America/New_York")!;
const cite = (event: NostrEvent, text = "x") => `<a href="${BRAINSTORM_LINKS.citation(event)}">${text}</a>`;
const wire = (...items: string[]) => items.map((i) => `<div class="wire-item"><p>${i}</p></div>`).join("");

/** The page of `body` with its columns set, and its lines as text. */
function set(body: string, language: string | null = "en-US") {
  const doc = parsePage(`<!doctype html><html><head></head><body>${body}</body></html>`);
  setColumns(doc, corpus, NEW_YORK, language);
  const lines = Array.from(doc.querySelectorAll(".wire-item"), (el) => el.textContent!.replace(/\s+/g, " ").trim());
  return { doc, lines };
}
const cell = (head: string, ...items: string[]) =>
  `<div class="agate"><div class="cell"><div class="box-head">${head}</div>${wire(...items)}</div></div>`;

describe("the columns the app sets", () => {
  it("prints a stream's own start and host, whatever the writer said", () => {
    const { lines } = set(
      cell(
        "On Air",
        `${cite(radio)}, on from 7:39 p.m.`,
        `${cite(tv)} went on at 7:40 p.m.`,
        `${cite(party)}, the longest-running`,
      ),
    );
    expect(lines).toEqual([
      "Glass Radio · since 10:22 a.m. · zap.stream",
      "Cyberspace TV · since Nov 30, 1:14 p.m. · zap.stream",
      "Party Room",
    ]);
  });

  it("prints a listing's own price, condition and seller", () => {
    const { lines, doc } = set(
      cell("For Sale", `${cite(record)}, near mint, $20`, cite(watch, "A quartz watch, no brand")),
    );
    expect(lines).toEqual([
      "Some Girls (COC 39108) · $15 · Very good plus · Logues",
      "Orologio al quarzo senza marca · 21,000 sats · Logues",
    ]);
    expect(doc.querySelector(".box-head")!.textContent).toBe("For Sale");
  });

  it("leaves out a price that names no currency", () => {
    expect(set(cell("For Sale", cite(locker))).lines).toEqual(["Lightning Locker · Logues"]);
  });

  it("prints a seller's own warning about paying, word for word", () => {
    const { lines } = set(cell("For Sale", cite(phone)));
    expect(lines[0]).toContain("This listing is crossposted - Do NOT pay on this profile.");
  });

  it("prints an event on its own clock, with its zone, and in order of date", () => {
    const { lines } = set(cell("Coming Up", cite(fair), `${cite(vignola)}, tomorrow in Vignola`));
    expect(lines[0]).toBe(
      "Meetup Vignola · Wed, Dec 23, 8:00 – 10:00 p.m. GMT+1 · Circolo Paradosso, Via San Giovanni, Modena, Emilia-Romagna, Italy",
    );
    expect(lines[1]).toBe("Winter Fair · Thu, Jan 21, 2027 · Elmhurst");
  });

  it("writes dates and numbers in the paper's language", () => {
    const { lines } = set(
      cell("Agenda", cite(fair)) + cell("Zu verkaufen", cite(watch)) + cell("Live", cite(tv)),
      "de",
    );
    expect(lines).toEqual([
      "Winter Fair · Do., 21. Jan. 2027 · Elmhurst",
      "Orologio al quarzo senza marca · 21.000 sats · Logues",
      "Cyberspace TV · 30. Nov., 13:14 · zap.stream",
    ]);
  });

  it("leaves out what is sold or has no date, and a column left with nothing", () => {
    const { doc, lines } = set(cell("For Sale", cite(sold)) + cell("Coming Up", cite(undated), cite(fair)));
    expect(lines).toHaveLength(1);
    expect(doc.body.textContent).not.toContain("For Sale");
  });

  it("prints none of the writer's own words for a thing", () => {
    expect(set(cell("For Sale", cite(watch, "a diver's watch"))).lines).toEqual([
      "Orologio al quarzo senza marca · 21,000 sats · Logues",
    ]);
  });

  it("sets several in one passage as a line each, and drops what was said around them", () => {
    const { lines, doc } = set(
      `<div class="cell"><div class="box-head">On Air</div><p>Three streams from one operator: ${cite(radio)} and ${cite(tv)}.</p><p>All of them good.</p></div>`,
    );
    expect(lines).toHaveLength(2);
    expect(doc.body.textContent).not.toMatch(/operator|All of them good/);
  });

  it("leaves an item of its own that links to nothing", () => {
    const { lines } = set(cell("On Air", cite(radio), "Noderunners Radio ran 346 songs today."));
    expect(lines).toEqual(["Glass Radio · since 10:22 a.m. · zap.stream", "Noderunners Radio ran 346 songs today."]);
    const nested = set(
      `<div class="cell"><div>${wire(cite(radio), "Noderunners Radio ran 346 songs today.")}</div></div>`,
    );
    expect(nested.lines).toEqual(lines);
  });

  it("leaves a story, a line on another post, and the reader's own section alone", () => {
    const story = `<article class="story"><h3>A fair in the snow</h3><p>It opens in January. ${cite(fair, "Source")}</p></article>`;
    const mixed = `<div class="cell"><div class="box-head">Wire</div>${wire(`Frost. ${cite(note, "Source")}`, cite(radio))}</div>`;
    const own = `<div class="box" data-personal="topics"><div class="box-head">Your topics</div><p>Vinyl: ${cite(record)}, cheap.</p></div>`;
    const { doc } = set(story + mixed + own);
    expect(doc.querySelector(".story")!.textContent).toBe("A fair in the snowIt opens in January. Source");
    expect(doc.querySelector(".cell")!.textContent).toContain("Frost. Source");
    expect(doc.querySelector(".cell")!.textContent).toContain("Glass Radio · since");
    expect(doc.querySelector(".box")!.textContent).toContain("Vinyl: x, cheap.");
  });

  it("sets a column's line wherever it stands, and a list's as a list's", () => {
    const { doc, lines } = set(
      `<article class="story"><div class="kicker">On Air</div>${wire(`${cite(tv)}, from 7:40 p.m.`)}</article>` +
        `<div class="cell"><div class="box-head">Shop</div><ul><li>Frost. ${cite(note, "Source")}</li><li>${cite(record)}, near mint</li></ul></div>`,
    );
    expect(lines[0]).toBe("Cyberspace TV · since Nov 30, 1:14 p.m. · zap.stream");
    expect(doc.querySelector("ul > li.wire-item")!.textContent).toContain("Very good plus");
  });

  it("sets a post named by its id alone, wherever it stands", () => {
    const named = (id: string) => `<div class="wire-item" data-post="${id}"></div>`;
    const { doc, lines } = set(
      `<div class="cell"><div class="box-head">Coming Up</div>${named(fair.id)}${named(vignola.id)}</div>` +
        `<section>${named(tv.id)}</section>`,
    );
    expect(lines.map((line) => line.split(" · ")[0])).toEqual(["Meetup Vignola", "Winter Fair", "Cyberspace TV"]);
    expect(doc.querySelector(".wire-item .wire-item, [data-post]")).toBeNull();
  });

  it("takes out an id of any other post, and a column with nothing else", () => {
    const { doc } = set(
      `<div class="agate"><div class="cell"><div class="box-head">On Air</div><div class="wire-item" data-post="${note.id}"></div></div>` +
        `<div class="cell"><div class="box-head">Shop</div><div class="wire-item" data-post="${sold.id}"></div></div></div><p>End.</p>`,
    );
    expect(doc.body.textContent!.trim()).toBe("End.");
  });

  it("keeps the mark on a passage found for the reader, on its own line alone", () => {
    const { doc, lines } = set(
      `<div class="cell"><div class="box-head">For Sale</div><p data-personal="topics">${cite(record)}, $20</p><p>${cite(watch)}</p></div>`,
    );
    expect(lines[0]).toContain("$15");
    expect(Array.from(doc.querySelectorAll(".wire-item"), (el) => el.getAttribute("data-personal"))).toEqual([
      "topics",
      null,
    ]);
  });

  it("makes a page that still passes the check", () => {
    const { doc } = set(cell("All", cite(phone), cite(tv), cite(vignola)));
    expect(check(doc, corpus).violations).toEqual([]);
  });
});
