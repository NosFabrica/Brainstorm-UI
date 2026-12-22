// @vitest-environment jsdom
/**
 * docs/assistant/OBSERVER-PAGE-ASK.md tells the Observer service what this app does to a page a
 * writer has finished. Its cases are run here through the app's own steps, so the two can't come
 * to say different things.
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Corpus } from "@/lib/frontPage/corpus";
import { setNumber } from "@/lib/frontPage/edition";
import { setLayout } from "@/lib/frontPage/layout";
import { BRAINSTORM_LINKS } from "@/lib/frontPage/links";
import { publishedCopy } from "@/lib/frontPage/personal";
import { LOOKS, type PersonalSection } from "@/lib/frontPage/readerSettings";
import { setQuoteSources, setSources } from "@/lib/frontPage/sources";
import { parsePage } from "@/lib/frontPage/validate";
import { loadEditionContext } from "./editionContext";

const DOCS = resolve(dirname(fileURLToPath(import.meta.url)), "../../../docs/assistant");
const read = (file: string) => readFileSync(resolve(DOCS, file), "utf8");

interface Post {
  id: string;
  pubkey: string;
  name: string | null;
  picture?: string;
  content?: string;
}
type Page<T> = { why: string; page: string } & T;
const cases = JSON.parse(read("observer-page.cases.json")) as {
  links: Record<string, string>;
  posts: Record<string, Post>;
  order: Page<{ order: string[]; across: boolean }>[];
  folio: Page<{ folio: string[]; dateline: boolean }>[];
  picture: Page<{ lead: string[] }>[];
  story: Page<{ column: string[]; headline: string }>[];
  /** `widths` in twelfths, null for a row left as written; not given where more than one would do. */
  columns: Page<{ columns: string[][]; widths?: string | null }>[];
  lists: Page<{ pairs: string[][] }>[];
  quotes: Page<{ becomes: string }>[];
  sources: Page<{ becomes: string }>[];
  number: {
    why: string;
    zone: string;
    days: string[];
    last: { number: number | null; printedAt: string } | null;
    now: string;
    number: number;
  }[];
  comment: Page<{ private: PersonalSection[]; becomes: string }>[];
};

const posts = Object.values(cases.posts);
const corpus = {
  links: BRAINSTORM_LINKS,
  desks: {
    notes: posts.map(({ id, pubkey, content = "" }) => ({
      id,
      pubkey,
      kind: 1,
      content,
      tags: [],
      created_at: 1,
      sig: "",
    })),
  },
  profiles: Object.fromEntries(posts.map((p) => [p.pubkey, { name: p.name, nip05: null }])),
  art: posts.flatMap((p, i) => (p.picture ? [{ id: `art-${i}`, url: p.picture, eventId: p.id }] : [])),
} as unknown as Corpus;

const linked = (html: string) => html.replace(/\{\{(\w+)\}\}/g, (_, name: string) => cases.links[name]);
const page = (sheet: string) =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body><div class="sheet">${linked(sheet)}</div></body></html>`;
const sheetOf = (doc: Document) => doc.querySelector(".sheet")!;
/** The same markup, however its attributes are ordered. */
const same = (html: string) => {
  const doc = parsePage(page(html));
  doc.querySelectorAll("*").forEach((el) => {
    const attrs = Array.from(el.attributes, (a) => [a.name, a.value] as const).sort(([a], [b]) => (a < b ? -1 : 1));
    attrs.forEach(([name]) => el.removeAttribute(name));
    attrs.forEach(([name, value]) => el.setAttribute(name, value));
  });
  return sheetOf(doc).innerHTML;
};
const named = <T extends { why: string }>(list: T[]) => list.map((c) => [c.why, c] as const);

describe("the page, as the Observer service is told to set it", () => {
  it.each(named(cases.order))("order: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setLayout(doc);
    expect(Array.from(sheetOf(doc).children, (el) => el.id)).toEqual(c.order);
    expect(doc.querySelector("#lead")!.matches(".flowed")).toBe(c.across);
  });

  it.each(named(cases.folio))("folio: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setLayout(doc);
    expect(Array.from(doc.querySelectorAll(".folio > span"), (el) => el.textContent)).toEqual(c.folio);
    expect(doc.querySelector(".dateline") !== null).toBe(c.dateline);
  });

  it.each(named(cases.picture))("picture: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setLayout(doc, corpus);
    expect(Array.from(doc.querySelector(".lead-head")!.parentElement!.children, (el) => el.className)).toEqual(c.lead);
  });

  it.each(named(cases.story))("the lead story: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setLayout(doc);
    expect(Array.from(doc.querySelector("#lead > .col")!.children, (el) => el.id)).toEqual(c.column);
    expect(doc.querySelector("#head")!.className).toBe(c.headline);
  });

  it.each(named(cases.columns))("columns: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setLayout(doc, corpus);
    const row = doc.querySelector("#row")!;
    // What is in a column is named by the ids inside it: a story set under another leaves its own element.
    expect(Array.from(row.children, (col) => Array.from(col.querySelectorAll("[id]"), (el) => el.id))).toEqual(
      c.columns,
    );
    if (c.widths !== undefined) expect(/\bset-([\d-]+)/.exec(row.className)?.[1] ?? null).toBe(c.widths);
  });

  it.each(named(cases.lists))("lists: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setLayout(doc);
    expect(Array.from(doc.querySelectorAll(".pair"), (pair) => Array.from(pair.children, (el) => el.id))).toEqual(
      c.pairs,
    );
  });

  it.each(named(cases.quotes))("a quote's source: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setQuoteSources(doc, corpus);
    expect(same(sheetOf(doc).innerHTML)).toBe(same(c.becomes));
  });

  it.each(named(cases.sources))("sources: %s", (_why, c) => {
    const doc = parsePage(page(c.page));
    setSources(doc, corpus);
    expect(same(sheetOf(doc).innerHTML)).toBe(same(c.becomes));
  });

  it.each(named(cases.comment))("comment: %s", (_why, c) => {
    const copy = parsePage(publishedCopy(page(c.page), c.private).html);
    expect(same(sheetOf(copy).innerHTML)).toBe(same(c.becomes));
  });
});

describe("the number, as the Observer service is told to count it", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(named(cases.number))("%s", async (_why, c) => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    localStorage.clear();
    const last = c.last && {
      html: page(`<div class="folio">${c.last.number === null ? "" : `Vol. I · No. ${c.last.number}`}</div>`),
      printedAt: Date.parse(c.last.printedAt),
    };
    const { number } = await loadEditionContext({
      pubkey: "aa".repeat(32),
      history: {
        site: c.days.map((day) => ({
          day,
          path: `/${day}.html`,
          sha256: day.padEnd(64, "0"),
          // The last paper's own entry says when it was printed, as the app's do.
          ...(last && c.last!.printedAt.startsWith(day) ? { printedAt: last.printedAt / 1000 } : {}),
        })),
        servers: [],
        session: last,
      },
      zone: c.zone,
      now: Date.parse(c.now),
    });
    expect(number).toBe(c.number);
    const doc = parsePage(page(`<div class="folio">Vol. I · No. 999</div>`));
    setNumber(doc, number);
    expect(sheetOf(doc).textContent).toBe(`Vol. I · No. ${c.number}`);
  });
});

it("the page names every look, and only files that are there", () => {
  const spec = read("OBSERVER-PAGE-ASK.md");
  for (const look of LOOKS) expect(spec).toContain(`\`${look}\``);
  const lib = resolve(DOCS, "../../client/src/lib/frontPage");
  const files = Array.from(spec.matchAll(/`([\w./-]+\.(?:ts|css))`/g), (m) => m[1]);
  expect(files.length).toBeGreaterThan(8);
  for (const file of files) expect(() => readFileSync(resolve(lib, file)), file).not.toThrow();
});
