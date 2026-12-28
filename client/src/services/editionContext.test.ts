// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import type { EditionEntry } from "@/lib/frontPage/observerSite";
import { __resetBlobCache } from "@/lib/blobCache";
import { loadEditionContext, readLocalPrints, rememberLocalPrint } from "./editionContext";

const READER = "aa".repeat(32);
const sha = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const NOW = Date.parse("2026-11-13T12:00:00Z");

const page = (comments: string) => `<!doctype html><html><body>${comments}<h2>x</h2></body></html>`;
const NEWEST = page(
  "<!-- masthead: The Purple Gazette | the network voted --><!-- sections: The Diary · Long Reads -->",
);
const entry = (day: string, html: string, headline: string): EditionEntry => ({
  day,
  path: `/${day}.html`,
  sha256: sha(html),
  headline,
  printedAt: Math.floor(Date.parse(`${day}T06:00:00Z`) / 1000),
});

beforeEach(() => {
  localStorage.clear();
  __resetBlobCache();
});
afterEach(() => vi.unstubAllGlobals());

describe("the edition's context", () => {
  it("counts every site's and this browser's days, and reads the newest page back from a site", async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(NEWEST)));
    vi.stubGlobal("fetch", fetch);
    rememberLocalPrint(READER, { day: "2026-11-09", headline: "Printed here only", recipe: "30023:x:bread" });
    const context = await loadEditionContext({
      pubkey: READER,
      history: {
        site: [entry("2026-11-12", NEWEST, "Bitcoin loses seventy thousand"), entry("2026-11-10", page(""), "Older")],
        runnerSite: [entry("2026-11-11", page(""), "By the Assistant")],
        servers: ["https://blossom.example"],
      },
      zone: "America/New_York",
      now: NOW,
    });
    // 9, 10, 11, 12: today is the fifth.
    expect(context.number).toBe(5);
    expect(context.recent.map((r) => r.headline)).toEqual([
      "Bitcoin loses seventy thousand",
      "By the Assistant",
      "Older",
      "Printed here only",
    ]);
    expect(context.paper).toEqual({
      masthead: "The Purple Gazette",
      motto: null,
      sections: ["The Diary", "Long Reads"],
    });
    expect(context.clock.zoneId).toBe("America/New_York");
    expect(context.recentRecipes).toEqual(new Set(["30023:x:bread"]));
    // Only the newest page is fetched; the rest only if held here.
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(`https://blossom.example/${sha(NEWEST)}`);
  });

  it("this tab's paper is the newest page when it is, and nothing is fetched", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const html = page("<!-- motto: Read through one reader's trust | why -->");
    const context = await loadEditionContext({
      pubkey: READER,
      history: {
        site: [entry("2026-11-11", page(""), "Older")],
        servers: ["https://blossom.example"],
        session: { html, printedAt: Date.parse("2026-11-12T07:00:00Z") },
      },
      zone: null,
      now: NOW,
    });
    expect(context.paper.motto).toBe("Read through one reader's trust");
    expect(context.number).toBe(3);
    expect(fetch).not.toHaveBeenCalled();
  });

  describe("the motto and sections come from the last paper in the same voice", () => {
    const LETTER = page("<!-- motto: Dear reader --><!-- sections: From Abroad --><!-- voice: letter -->");
    const PLAIN = page("<!-- motto: The usual --><!-- sections: The Diary -->No. 8");
    const letter = { masthead: "The Nostr Observer", motto: "Dear reader", sections: ["From Abroad"] };
    /** Serves `pages` by hash, and says which were asked for. */
    const serve = (...pages: string[]) => {
      const fetch = vi.fn((url: string) => {
        const found = pages.find((html) => url.endsWith(sha(html)));
        return found ? Promise.resolve(new Response(found)) : Promise.reject(new Error("gone"));
      });
      vi.stubGlobal("fetch", fetch);
      return fetch;
    };
    const load = (history: { site: EditionEntry[]; runnerSite?: EditionEntry[] }, voice?: "letter") =>
      loadEditionContext({
        pubkey: READER,
        history: { ...history, servers: ["https://blossom.example"] },
        zone: "UTC",
        voice,
        now: NOW,
      });
    // Each test's pages are its own: a page fetched once is held from then on.
    const unique = (html: string, n: string) => html.replace("</body>", `<p>${n}</p></body>`);

    it("fetched when the newest is in another voice, the reader's own before the Assistant's", async () => {
      const [mine, newest] = [unique(LETTER, "a"), unique(PLAIN, "a")];
      const others = ["b", "c", "d", "e"].map((n) => unique(PLAIN, n));
      const fetch = serve(mine, newest, ...others);
      const context = await load(
        {
          site: [entry("2026-11-08", mine, "Mine")],
          runnerSite: [
            entry("2026-11-13", newest, "Today"),
            ...others.map((html, i) => entry(`2026-11-${12 - i}`.replace(/-(\d)$/, "-0$1"), html, "Older")),
          ],
        },
        "letter",
      );
      expect(context.paper).toEqual(letter);
      expect(fetch).toHaveBeenCalledTimes(4);
    });

    it("found though another paper was printed later the same day", async () => {
      const [mine, theirs] = [unique(LETTER, "f"), unique(PLAIN, "f")];
      serve(mine, theirs);
      const later = entry("2026-11-12", theirs, "Theirs");
      const history = {
        site: [entry("2026-11-12", mine, "Mine")],
        runnerSite: [{ ...later, printedAt: later.printedAt! + 3600 }],
      };
      expect((await load(history, "letter")).paper).toEqual(letter);
      // The usual wording still reads the usual paper.
      expect((await load(history)).paper.motto).toBe("The usual");
    });

    it("nothing more is asked of the servers when the newest page can't be had", async () => {
      const fetch = serve();
      const site = [entry("2026-11-12", unique(PLAIN, "g"), "x"), entry("2026-11-11", unique(LETTER, "g"), "y")];
      expect((await load({ site }, "letter")).paper.motto).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe("the number follows the last paper's own", () => {
    const numbered = (n: number) => page(`<div class="folio">Vol. I · No. ${n}</div>`);
    /** The number of a print at `now`, the last paper being No. 10, printed at `last`. */
    const after = async (last: string, now: string) => {
      vi.stubGlobal("fetch", vi.fn());
      const context = await loadEditionContext({
        pubkey: READER,
        history: { site: [], servers: [], session: { html: numbered(10), printedAt: Date.parse(last) } },
        zone: "America/Chicago",
        now: Date.parse(now),
      });
      return context.number;
    };

    it("one more, though this browser knows of fewer papers than were printed", async () => {
      expect(await after("2026-11-12T12:00:00Z", "2026-11-13T12:00:00Z")).toBe(11);
      // This morning's and tonight's are two papers: tonight is already tomorrow in UTC.
      expect(await after("2026-11-12T12:00:00Z", "2026-11-13T04:00:00Z")).toBe(11);
    });

    it("one more the morning after an evening print, though the two share a UTC day", async () => {
      expect(await after("2026-11-12T04:00:00Z", "2026-11-12T12:00:00Z")).toBe(11);
    });

    it("the same for a paper printed again, which takes the first one's place", async () => {
      expect(await after("2026-11-12T12:00:00Z", "2026-11-12T15:00:00Z")).toBe(10);
    });
  });

  it("with nothing to read, is the first edition of the house paper", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const context = await loadEditionContext({
      pubkey: READER,
      history: { site: [entry("2026-11-12", NEWEST, "x")], servers: ["https://blossom.example"] },
      zone: "Not/A_Zone",
      now: NOW,
    });
    expect(context.paper.masthead).toBe("The Nostr Observer");
    expect(context.number).toBe(2);
    expect(context.clock.zoneId).not.toBe("Not/A_Zone");
  });

  it("remembers this browser's prints per account, one per day", () => {
    rememberLocalPrint(READER, { day: "2026-11-12", headline: "a", recipe: null });
    rememberLocalPrint(READER, { day: "2026-11-12", headline: "b", recipe: "r" });
    rememberLocalPrint(READER, { day: "2026-11-13", headline: "c", recipe: null });
    expect(readLocalPrints(READER).map((p) => p.headline)).toEqual(["c", "b"]);
    expect(readLocalPrints("bb".repeat(32))).toEqual([]);
  });
});
