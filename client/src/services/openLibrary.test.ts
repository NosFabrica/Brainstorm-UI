// @vitest-environment jsdom
/**
 * What Open Library says about a book, asked of our own origin
 * (`/openlibrary/…`, which nginx proxies and caches), never of
 * openlibrary.org from the reader's browser — the link-preview rule. Only
 * for the one book on its page; a search never asks.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchMock = vi.fn<(input: string, init?: RequestInit) => Promise<Response>>();
vi.stubGlobal("fetch", (input: string, init?: RequestInit) => fetchMock(input, init));

import { fetchBookFacts, lookupBook, searchBooks, workNow, workOfEdition, __resetOpenLibrary } from "./openLibrary";

const ok = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
const status = (code: number) => Promise.resolve(new Response("", { status: code }));

// Recorded from openlibrary.org on 2026-10-12, trimmed to what the page reads.
const edition = {
  key: "/books/OL26935291M",
  title: "The storm before the storm",
  subtitle: "the beginning of the end of the Roman Republic",
  publishers: ["PublicAffairs"],
  publish_date: "2017",
  number_of_pages: 327,
  works: [{ key: "/works/OL19722168W" }],
  description: { type: "/type/text", value: "The creator of the award-winning podcast…" },
};
const work = {
  key: "/works/OL19722168W",
  title: "The storm before the storm",
  subjects: ["History", "Rome, history, republic, 510-30 b.c.", "nyt:combined-print-and-e-book-nonfiction=2017-11-12"],
  covers: [10092515],
  description: { type: "/type/text", value: "The creator of the award-winning podcast series The History of Rome…" },
};
const ratings = { summary: { average: 4.714285714285714, count: 7, sortable: 3.41 }, counts: { 4: 2, 5: 5 } };

// The Read API: whether a scan of the book can be read, borrowed, or neither.
const viewapi = (preview: "full" | "restricted" | "noview", previewUrl: string) => ({
  "ISBN:9781610397216": { bib_key: "ISBN:9781610397216", preview, preview_url: previewUrl },
});
let readable = viewapi("noview", "http://openlibrary.org/books/OL26935291M/The_storm_before_the_storm");

const route = (url: string) => {
  if (url === "/openlibrary/api/books?bibkeys=ISBN%3A9781610397216&format=json&jscmd=viewapi") return ok(readable);
  if (url === "/openlibrary/isbn/9781610397216.json") return ok(edition);
  if (url === "/openlibrary/works/OL19722168W.json") return ok(work);
  if (url === "/openlibrary/works/OL19722168W/ratings.json") return ok(ratings);
  return status(404);
};

/** An answer that may come after the pause before a second ask. */
const after = async <T>(asked: Promise<T>): Promise<T> => {
  await vi.runAllTimersAsync();
  return asked;
};

afterEach(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  __resetOpenLibrary();
  readable = viewapi("noview", "http://openlibrary.org/books/OL26935291M/The_storm_before_the_storm");
});

describe("fetchBookFacts", () => {
  it("asks our origin for the edition, the work and its ratings, and reads the page's facts from them", async () => {
    fetchMock.mockImplementation((url) => route(url));
    const facts = await fetchBookFacts({ isbn: "9781610397216", workId: "OL19722168W" });
    expect(facts).toEqual({
      subtitle: "the beginning of the end of the Roman Republic",
      description: "The creator of the award-winning podcast series The History of Rome…",
      publisher: "PublicAffairs",
      publishDate: "2017",
      pages: 327,
      rating: { average: 4.714285714285714, count: 7 },
      read: null,
    });
    const asked = fetchMock.mock.calls.map((c) => c[0]);
    expect(asked.every((u) => u.startsWith("/openlibrary/"))).toBe(true);
    expect(asked).not.toContainEqual(expect.stringContaining("openlibrary.org"));
  });

  it("without an ISBN, finds the work by its id alone; without ratings, says none", async () => {
    fetchMock.mockImplementation((url) =>
      url === "/openlibrary/works/OL19722168W.json" ? ok({ ...work, description: "Plain words." }) : status(404),
    );
    const facts = await fetchBookFacts({ isbn: null, workId: "OL19722168W" });
    expect(facts).toMatchObject({ description: "Plain words.", publisher: null, rating: null });
  });

  it("finds the work through the edition when the item names only an ISBN", async () => {
    fetchMock.mockImplementation((url) => route(url));
    const facts = await fetchBookFacts({ isbn: "9781610397216", workId: null });
    expect(facts?.rating).toEqual({ average: 4.714285714285714, count: 7 });
  });

  it("says when a scan can be read in full, with the Internet Archive id the reader embeds", async () => {
    readable = viewapi("full", "https://archive.org/details/stormbeforestorm00dunc");
    fetchMock.mockImplementation((url) => route(url));
    const facts = await fetchBookFacts({ isbn: "9781610397216", workId: "OL19722168W" });
    expect(facts?.read).toEqual({
      kind: "full",
      url: "https://archive.org/details/stormbeforestorm00dunc",
      ocaid: "stormbeforestorm00dunc",
    });
  });

  it("offers no scan whose address isn't a web address: the page links it", async () => {
    readable = viewapi("full", "javascript:alert(document.domain)");
    fetchMock.mockImplementation((url) => route(url));
    const facts = await fetchBookFacts({ isbn: "9781610397216", workId: "OL19722168W" });
    expect(facts?.read).toBeNull();
  });

  it("says when a scan can only be borrowed there", async () => {
    readable = viewapi("restricted", "https://archive.org/details/stormbeforestorm00dunc");
    fetchMock.mockImplementation((url) => route(url));
    const facts = await fetchBookFacts({ isbn: "9781610397216", workId: "OL19722168W" });
    expect(facts?.read).toMatchObject({
      kind: "restricted",
      url: "https://archive.org/details/stormbeforestorm00dunc",
    });
  });

  it("is null when Open Library knows nothing, and asks once per book", async () => {
    fetchMock.mockImplementation(() => status(404));
    expect(await fetchBookFacts({ isbn: "0000000000000", workId: null })).toBeNull();
    const asked = fetchMock.mock.calls.length;
    expect(await fetchBookFacts({ isbn: "0000000000000", workId: null })).toBeNull();
    // The edition and the Read API, once; the second ask is answered from memory.
    expect(asked).toBe(2);
    expect(fetchMock).toHaveBeenCalledTimes(asked);
  });
});

// Open Library's search, as it answered on 2026-12-01, trimmed to two of the works it gave.
const dune = {
  key: "/works/OL893414W",
  title: "Dune",
  author_name: ["Frank Herbert"],
  first_publish_year: 1965,
  cover_i: 11481354,
  number_of_pages_median: 605,
  editions: {
    numFound: 155,
    docs: [
      {
        key: "/books/OL24981555M",
        title: "Dune",
        cover_i: 7885536,
        language: ["eng"],
        isbn: ["0441172660", "0441172717", "9780441172665", "9780441172719"],
      },
    ],
  },
};
const trilogy = {
  key: "/works/OL893444W",
  title: "Dune, Dune Messiah, Children of Dune",
  author_name: ["Frank Herbert"],
  first_publish_year: 1969,
  editions: { numFound: 15, docs: [{ key: "/books/OL58640606M", title: "THE GREAT DUNE TRILOGY", isbn: [] }] },
};
const asked = () => new URL(fetchMock.mock.calls.at(-1)![0], "http://localhost");

describe("searchBooks", () => {
  it("finds a book by its title and author, and reads it as the Books list words it", async () => {
    fetchMock.mockImplementation(() => ok({ numFound: 2, docs: [dune, trilogy] }));
    const found = await searchBooks({ title: "Dune", author: "Frank Herbert" });

    expect(asked().pathname).toBe("/openlibrary/search.json");
    expect(asked().searchParams.get("q")).toBe("title:(Dune) author:(Frank Herbert)");
    expect(found).toEqual([
      {
        workId: "OL893414W",
        title: "Dune",
        author: "Frank Herbert",
        year: "1965",
        cover: "https://covers.openlibrary.org/b/id/11481354-L.jpg",
        isbn: "9780441172665",
        isbn10: "0441172660",
        pages: "605",
        lang: "eng",
      },
      {
        workId: "OL893444W",
        title: "Dune, Dune Messiah, Children of Dune",
        author: "Frank Herbert",
        year: "1969",
        cover: null,
        isbn: null,
        isbn10: null,
        pages: null,
        lang: null,
      },
    ]);
  });

  it("asks by ISBN when one is given, and keeps that ISBN of the edition's", async () => {
    fetchMock.mockImplementation(() => ok({ numFound: 1, docs: [dune] }));
    const found = await searchBooks({ title: "Dune", isbn: "978-0-441-17271-9" });
    expect(asked().searchParams.get("q")).toBe("isbn:9780441172719");
    expect(found![0]).toMatchObject({ workId: "OL893414W", isbn: "9780441172719", isbn10: "0441172717" });
  });

  it("names who wrote the book, not who read it aloud or put it into another language", async () => {
    // As Open Library answered for "The Bitcoin Standard" (2026-12-01).
    const narrated = { ...dune, author_name: ["Saifedean Ammous", "James Fouhey (narrator)"] };
    fetchMock.mockImplementation(() => ok({ numFound: 1, docs: [narrated] }));
    expect((await searchBooks({ title: "The Bitcoin Standard" }))![0].author).toBe("Saifedean Ammous");
    // With no one else named, the one named is who there is.
    fetchMock.mockImplementation(() => ok({ numFound: 1, docs: [{ ...dune, author_name: ["A. Reader (editor)"] }] }));
    expect((await searchBooks({ title: "An Anthology" }))![0].author).toBe("A. Reader");
  });

  it("asks in words only: what would steer the search is taken out of a title", async () => {
    fetchMock.mockImplementation(() => ok({ numFound: 0, docs: [] }));
    expect(await searchBooks({ title: 'Dune) OR key:(* "x"', author: "Herbert: Frank" })).toEqual([]);
    expect(asked().searchParams.get("q")).toBe("title:(Dune OR key x) author:(Herbert Frank)");
  });

  it("is null when Open Library couldn't be asked: that is not it saying there's no such book", async () => {
    fetchMock.mockImplementation(() => status(503));
    expect(await after(searchBooks({ title: "Dune" }))).toBeNull();
    fetchMock.mockImplementation(() => Promise.reject(new Error("offline")));
    expect(await searchBooks({ title: "Dune" })).toBeNull();
  });

  it("asks once more, after a pause, when Open Library falters: a busy moment isn't it having no answer", async () => {
    fetchMock.mockImplementationOnce(() => status(500)).mockImplementation(() => ok({ docs: [] }));
    const asked = searchBooks({ title: "Dune" });
    await vi.advanceTimersByTimeAsync(900);
    // Open Library allows a request a second: the second ask waits for the next one.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await after(asked)).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Once more, and no more: faltering twice is not being there.
    fetchMock.mockClear();
    fetchMock.mockImplementation(() => status(429));
    expect(await after(searchBooks({ title: "Emma" }))).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // And not for an answer that is one: no such page is no such page.
    fetchMock.mockClear();
    fetchMock.mockImplementation(() => status(404));
    expect(await searchBooks({ title: "Persuasion" })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("asks nothing for nothing", async () => {
    expect(await searchBooks({ title: "  ", author: "Frank Herbert" })).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("lookupBook", () => {
  it("asks for the one book a work id names", async () => {
    fetchMock.mockImplementation(() => ok({ numFound: 1, docs: [dune] }));
    const found = await lookupBook("ol893414w");
    expect(asked().searchParams.get("q")).toBe("key:/works/OL893414W");
    expect(found!.map((b) => b.title)).toEqual(["Dune"]);
  });

  it("asks nothing for what isn't a work id", async () => {
    expect(await lookupBook("dune")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("workNow", () => {
  // Open Library merges two records of one book: the id left behind answers with where it went.
  const merged = { key: "/works/OL893415W", type: { key: "/type/redirect" }, location: "/works/OL893414W" };

  it("says where a merged work's id now leads", async () => {
    fetchMock.mockImplementation(() => ok(merged));
    expect(await workNow("ol893415w")).toBe("OL893414W");
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/openlibrary/works/OL893415W.json");
  });

  it("says a work that was never merged is itself", async () => {
    fetchMock.mockImplementation(() => ok({ key: "/works/OL893414W", type: { key: "/type/work" }, title: "Dune" }));
    expect(await workNow("OL893414W")).toBe("OL893414W");
  });

  it("says nothing when Open Library can't be asked, or for what isn't a work id", async () => {
    fetchMock.mockImplementation(() => status(503));
    expect(await after(workNow("OL893415W"))).toBeNull();
    fetchMock.mockClear();
    expect(await workNow("dune")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("workOfEdition", () => {
  it("says which work a printing is of, by the printing's own id", async () => {
    fetchMock.mockImplementation(() => ok(edition));
    expect(await workOfEdition("ol26935291m")).toBe("OL19722168W");
    expect(fetchMock.mock.calls.at(-1)![0]).toBe("/openlibrary/books/OL26935291M.json");
  });

  it("says nothing for a printing Open Library doesn't have, or for what isn't a printing's id", async () => {
    fetchMock.mockImplementation(() => status(404));
    expect(await workOfEdition("OL1M")).toBeNull();
    fetchMock.mockClear();
    expect(await workOfEdition("OL893414W")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
