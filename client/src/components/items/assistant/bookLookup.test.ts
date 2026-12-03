/**
 * What the assistant knows of Books: a book is the one Open Library has (a
 * work, whatever its printings), so it is found there before it is drafted and
 * written as Open Library has it. Which of the search's answers is meant is
 * decided here.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenLibraryBook } from "@/services/openLibrary";

const { searchBooks, lookupBook, workNow, workOfEdition } = vi.hoisted(() => ({
  workOfEdition: vi.fn<(id: string) => Promise<string | null>>(),
  searchBooks: vi.fn<(said: object) => Promise<OpenLibraryBook[] | null>>(),
  lookupBook: vi.fn<(id: string) => Promise<OpenLibraryBook[] | null>>(),
  workNow: vi.fn<(id: string) => Promise<string | null>>(),
}));
// Open Library is asked over the network (services/openLibrary, tested there).
vi.mock("@/services/openLibrary", () => ({ searchBooks, lookupBook, workNow, workOfEdition }));

const { loadItemsAt, searchListItems } = vi.hoisted(() => ({
  loadItemsAt: vi.fn<(headers: string[], ds: string[]) => Promise<{ id: string; tags: string[][] }[]>>(),
  searchListItems: vi.fn<(headers: string[], words: string[]) => Promise<{ id: string; tags: string[][] }[]>>(),
}));
// The list is asked of the relay (services/dictionary).
vi.mock("@/services/dictionary", () => ({ loadItemsAt, searchListItems }));

import { bookAddress, bookChoice, bookEditing, findBook, resolveBook, sameBook } from "./bookLookup";

const book = (over: Partial<OpenLibraryBook>): OpenLibraryBook => ({
  workId: "OL893414W",
  title: "Dune",
  author: "Frank Herbert",
  year: "1965",
  cover: "https://covers.openlibrary.org/b/id/11481354-L.jpg",
  isbn: "9780441172665",
  isbn10: "0441172660",
  pages: "605",
  lang: "eng",
  ...over,
});
const dune = book({});
const messiah = book({ workId: "OL893461W", title: "Dune Messiah", year: "1969", isbn: null, isbn10: null });

beforeEach(() => {
  searchBooks.mockReset();
  lookupBook.mockReset();
  workNow.mockReset();
  workNow.mockImplementation(async (id) => id);
  workOfEdition.mockReset();
});

describe("resolveBook", () => {
  it("drafts the book of that title as Open Library has it, among the others the search gave", async () => {
    searchBooks.mockResolvedValue([dune, messiah]);
    const found = await resolveBook({ title: "dune", author: "frank herbert", subject: "Science fiction" });

    expect(searchBooks).toHaveBeenCalledWith({ title: "dune", author: "frank herbert", isbn: null });
    expect(found).toEqual({
      found: "one",
      values: {
        title: "Dune",
        author: "Frank Herbert",
        cover: "https://covers.openlibrary.org/b/id/11481354-L.jpg",
        isbn: "9780441172665",
        isbn10: "0441172660",
        "open-library-id": "OL893414W",
        year: "1965",
        pages: "605",
        lang: "eng",
        format: "reference",
        source: "openlibrary",
        // What the person said that Open Library's search doesn't record stays.
        subject: "Science fiction",
      },
    });
  });

  it("reads which book from a link to its page on Open Library, in whichever field the link came", async () => {
    lookupBook.mockResolvedValue([dune]);
    const found = await resolveBook({
      title: "https://openlibrary.org/works/OL893414W/Dune?edition=key%3A/books/OL1M",
      subject: "Science fiction",
    });

    expect(lookupBook).toHaveBeenCalledWith("OL893414W");
    expect(searchBooks).not.toHaveBeenCalled();
    expect(found).toMatchObject({
      found: "one",
      values: { title: "Dune", "open-library-id": "OL893414W", subject: "Science fiction" },
    });
  });

  it("reads the ISBN from a link to one, and asks which work a link to one printing is of", async () => {
    searchBooks.mockResolvedValue([dune]);
    await resolveBook({ "open-library-id": "openlibrary.org/isbn/9780441172665" });
    expect(searchBooks).toHaveBeenCalledWith({ title: null, author: null, isbn: "9780441172665" });

    lookupBook.mockResolvedValue([dune]);
    workOfEdition.mockResolvedValue("OL893414W");
    const found = await resolveBook({ title: "https://openlibrary.org/books/OL26242482M/Dune" });
    expect(workOfEdition).toHaveBeenCalledWith("OL26242482M");
    expect(lookupBook).toHaveBeenCalledWith("OL893414W");
    expect(found).toMatchObject({ found: "one", values: { title: "Dune" } });
  });

  it("says so when a link to a printing doesn't say which book, and takes the link for no title", async () => {
    workOfEdition.mockResolvedValue(null);
    const found = await resolveBook({ title: "https://openlibrary.org/books/OL26242482M/Dune" });
    expect(found).toEqual({
      found: "none",
      why: "Open Library couldn't say which book that page is of just now. Its title and author may find it.",
    });
    expect(searchBooks).not.toHaveBeenCalled();
  });

  it("takes a second record of the same title and author for the same book, entered twice", async () => {
    searchBooks.mockResolvedValue([dune, book({ workId: "OL99W", cover: null, isbn: null, isbn10: null })]);
    expect(await resolveBook({ title: "Dune" })).toMatchObject({
      found: "one",
      values: { "open-library-id": "OL893414W" },
    });
  });

  it("takes a record that adds a second name to the same first author for the same book too", async () => {
    const again = book({ workId: "OL99W", author: "Frank Herbert & Brian Herbert" });
    searchBooks.mockResolvedValue([dune, again]);
    expect(await resolveBook({ title: "Dune" })).toMatchObject({
      found: "one",
      values: { "open-library-id": "OL893414W" },
    });
  });

  it("asks which when one title is two authors' books, with enough of each to tell them apart", async () => {
    const other = book({ workId: "OL7W", author: "Someone Else", year: "2001" });
    searchBooks.mockResolvedValue([dune, other, messiah]);
    expect(await resolveBook({ title: "Dune" })).toEqual({
      found: "several",
      choices: [
        { title: "Dune", author: "Frank Herbert", year: "1965", "open-library-id": "OL893414W" },
        { title: "Dune", author: "Someone Else", year: "2001", "open-library-id": "OL7W" },
      ],
    });
  });

  it("offers what the search gave when nothing has exactly that title", async () => {
    searchBooks.mockResolvedValue([dune, messiah]);
    const found = await resolveBook({ title: "the dune books" });
    expect(found).toMatchObject({ found: "several" });
    expect((found as { choices: object[] }).choices).toHaveLength(2);
  });

  it("asks by the work id when the draft has one, and by ISBN before a title", async () => {
    lookupBook.mockResolvedValue([messiah]);
    expect(await resolveBook({ title: "Dune", "open-library-id": "OL893461W" })).toMatchObject({
      found: "one",
      values: { title: "Dune Messiah" },
    });
    expect(lookupBook).toHaveBeenCalledWith("OL893461W");
    expect(searchBooks).not.toHaveBeenCalled();

    // An ISBN names its book whatever title came with it.
    searchBooks.mockResolvedValue([messiah]);
    expect(await resolveBook({ title: "Dune", isbn: "9780441172719" })).toMatchObject({
      found: "one",
      values: { title: "Dune Messiah" },
    });
  });

  it("takes what isn't an ISBN for none: the title is searched as a title is, and says so when there is no title", async () => {
    // Too few digits. The search goes by the title then, so the title's rule holds: of what it gave,
    // the book of that title, and not whichever came with it.
    searchBooks.mockResolvedValue([dune, messiah]);
    expect(await resolveBook({ title: "Dune", isbn: "97804411726" })).toMatchObject({
      found: "one",
      values: { title: "Dune", "open-library-id": "OL893414W" },
    });

    searchBooks.mockClear();
    expect(await resolveBook({ isbn: "97804411726" })).toMatchObject({
      found: "none",
      why: expect.stringContaining("97804411726 isn't an ISBN"),
    });
    expect(searchBooks).not.toHaveBeenCalled();
  });

  it("drafts nothing for a book Open Library doesn't have, and says a failed ask is not that", async () => {
    searchBooks.mockResolvedValue([]);
    expect(await resolveBook({ title: "No Such Book", author: "Nobody" })).toMatchObject({
      found: "none",
      why: expect.stringContaining("Open Library has no book called No Such Book by Nobody"),
    });
    searchBooks.mockResolvedValue(null);
    expect(await resolveBook({ title: "Dune" })).toMatchObject({
      found: "none",
      why: expect.stringContaining("couldn't be reached"),
    });
    expect(await resolveBook({ author: "Frank Herbert" })).toMatchObject({ found: "none" });
  });
});

const item = (tags: string[][]) => ({ tags });

describe("sameBook", () => {
  it("is the same book by Open Library's work id, however it is cased", () => {
    expect(sameBook({ "open-library-id": "OL893414W" }, item([["open-library-id", "ol893414w"]]))).toBe(true);
    expect(sameBook({ "open-library-id": "OL893414W" }, item([["open-library-id", "OL893461W"]]))).toBe(false);
  });

  it("is the same book by ISBN, ten digits or thirteen, when one of them has no work id", () => {
    expect(sameBook({ isbn: "9780441172719" }, item([["isbn10", "0-441-17271-7"]]))).toBe(true);
    expect(sameBook({ isbn: "9780441172719" }, item([["isbn", "9780441172665"]]))).toBe(false);
  });

  it("is not the same book for sharing a title: two books of one name are two books", () => {
    expect(sameBook({ title: "Dune" }, item([["title", "Dune"]]))).toBe(false);
  });
});

describe("where a book's item is, and how it is said", () => {
  it("addresses a book by its work id, as the list's own items are", () => {
    expect(bookAddress({ "open-library-id": "OL893414W" })).toBe("ol-ol893414w");
    expect(bookAddress({ "open-library-id": "Dune" })).toBeNull();
    expect(bookAddress({ title: "Dune" })).toBeNull();
  });

  it("asks the list for that address and for the title, each item once", async () => {
    loadItemsAt.mockResolvedValue([{ id: "a", tags: [] }]);
    searchListItems.mockResolvedValue([
      { id: "a", tags: [] },
      { id: "b", tags: [] },
    ]);
    const found = await findBook(["h"], { title: "Dune Messiah", "open-library-id": "OL893461W" });
    expect(found.map((one) => one.id)).toEqual(["a", "b"]);
    expect(loadItemsAt).toHaveBeenCalledWith(["h"], ["ol-ol893461w"]);
    expect(searchListItems).toHaveBeenCalledWith(["h"], ["Dune", "Messiah"]);
  });

  it("finds a book the list has under an id Open Library has since merged into the draft's", async () => {
    // As the list has Dune: at the id of a record Open Library later merged, with another printing's ISBN.
    const listed = {
      id: "old",
      tags: [
        ["title", "Dune"],
        ["author", "Frank Herbert"],
        ["open-library-id", "OL893415W"],
        ["isbn", "9785237030778"],
      ],
    };
    const anothers = {
      id: "other",
      tags: [
        ["title", "Dune"],
        ["author", "Brian Herbert"],
        ["open-library-id", "OL8383298W"],
      ],
    };
    loadItemsAt.mockResolvedValue([]);
    searchListItems.mockResolvedValue([listed, anothers]);
    workNow.mockImplementation(async (id) => (id === "OL893415W" ? "OL893414W" : id));

    const draft = { title: "Dune", author: "Frank Herbert", "open-library-id": "OL893414W", isbn: "9780425038918" };
    const found = await findBook(["h"], draft);

    expect(found.filter((one) => sameBook(draft, one))).toEqual([listed]);
    // Only the namesake by the same author is asked about: another author's Dune is another book.
    expect(workNow.mock.calls).toEqual([["OL893415W"]]);
  });

  it("takes two records for two books when Open Library says neither was merged", async () => {
    const listed = {
      id: "old",
      tags: [
        ["title", "Emma"],
        ["author", "Jane Austen"],
        ["open-library-id", "OL1W"],
      ],
    };
    loadItemsAt.mockResolvedValue([]);
    searchListItems.mockResolvedValue([listed]);

    const draft = { title: "Emma", author: "Jane Austen", "open-library-id": "OL2W" };
    expect((await findBook(["h"], draft)).filter((one) => sameBook(draft, one))).toEqual([]);
  });

  it("points at the namesake by the same author while Open Library can't say whether they were merged, not at a second copy", async () => {
    const listed = {
      id: "old",
      tags: [
        ["title", "Persuasion"],
        ["author", "Jane Austen"],
        ["open-library-id", "OL3W"],
      ],
    };
    const anothers = {
      id: "other",
      tags: [
        ["title", "Persuasion"],
        ["author", "Robert Cialdini"],
        ["open-library-id", "OL5W"],
      ],
    };
    loadItemsAt.mockResolvedValue([]);
    searchListItems.mockResolvedValue([listed, anothers]);
    workNow.mockResolvedValue(null);

    const draft = { title: "Persuasion", author: "Jane Austen", "open-library-id": "OL4W" };
    expect((await findBook(["h"], draft)).filter((one) => sameBook(draft, one))).toEqual([listed]);

    // Asked again once Open Library answers: two records it never merged are two books.
    workNow.mockImplementation(async (id) => id);
    expect((await findBook(["h"], draft)).filter((one) => sameBook(draft, one))).toEqual([]);
  });

  it("says a book among its namesakes by its title, its author and its year", () => {
    expect(bookChoice({ title: "Dune", author: "Frank Herbert", year: "1965" })).toBe("Dune · Frank Herbert · 1965");
    expect(bookChoice({ title: "Dune" })).toBe("Dune");
  });

  it("leaves the title and author to Open Library when the draft is edited by hand", () => {
    const { fields, note } = bookEditing({ title: "Dune" });
    expect(fields).toEqual(["isbn", "isbn10", "cover", "year", "pages", "lang"]);
    expect(note).toContain("Open Library");
  });
});
