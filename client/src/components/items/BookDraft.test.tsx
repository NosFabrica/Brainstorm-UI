/**
 * A book before it is listed, as its card in the assistant's conversation
 * (ADR 0007, tier three): what the item itself says of the book, and whose
 * record it is.
 */
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";
import BookDraft from "./BookDraft";

const LIBRARIAN = "6aca05b812da97601151776d13de04ae71afc9d86da1408f0e72cffef72ece4b";
const BOOKS = `39998:${LIBRARIAN}:books`;
// The Books list's header, as it stood on 2026-12-01.
const header: HeaderEvent = {
  id: "d".repeat(64),
  pubkey: LIBRARIAN,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "books"],
    ["names", "Book", "Books"],
    ["required", "title", "Title"],
    ...["author", "cover", "isbn"].map((f) => ["recommended", f]),
    ...["isbn10", "open-library-id", "year", "pages", "lang", "subject", "format", "source"].map((f) => [
      "optional",
      f,
    ]),
    ["b", BOOKS, "pointer"],
  ],
};
const resolved = resolveConcept({ community: header, communityCoordinate: BOOKS })!;
const draft = (tags: string[][]): NostrEvent => ({
  id: "1".repeat(64),
  pubkey: "2".repeat(64),
  kind: 39999,
  created_at: 1,
  content: "",
  sig: "",
  tags: [["d", "x"], ["z", BOOKS], ...tags],
});

const dune = [
  ["title", "Dune"],
  ["author", "Frank Herbert"],
  ["cover", "https://covers.openlibrary.org/b/id/11481354-L.jpg"],
  ["isbn", "9780441172665"],
  ["isbn10", "0441172660"],
  ["open-library-id", "OL893414W"],
  ["year", "1965"],
  ["pages", "605"],
  ["lang", "eng"],
  ["subject", "Science fiction"],
  ["format", "reference"],
  ["source", "openlibrary"],
];

describe("BookDraft", () => {
  it("draws the book the item describes: its cover, what it is called, who wrote it, and whose record it is", () => {
    renderWithProviders(<BookDraft event={draft(dune)} resolved={resolved} />);

    expect(screen.getByTestId("book-draft-title")).toHaveTextContent("Dune");
    expect(screen.getByTestId("book-draft-author")).toHaveTextContent("by Frank Herbert");
    expect(screen.getByTestId("book-draft-facts")).toHaveTextContent("1965 · 605 pages · English");
    expect(screen.getByTestId("book-draft-isbn")).toHaveTextContent("ISBN 9780441172665");
    expect(screen.getByTestId("book-draft-subjects")).toHaveTextContent("Science fiction");
    expect(screen.getByRole("img", { name: "Cover of Dune" })).toHaveAttribute(
      "src",
      "https://covers.openlibrary.org/b/id/11481354-L.jpg",
    );
    // To look before publishing: the book's own page at Open Library.
    expect(screen.getByRole("link", { name: /Open Library/ })).toHaveAttribute(
      "href",
      "https://openlibrary.org/works/OL893414W",
    );
    expect(screen.getByTestId("book-draft-attribution")).toHaveTextContent("From Open Library");
  });

  it("shows only what the item has: no cover picture, no facts, no link without a work id", () => {
    renderWithProviders(<BookDraft event={draft([["title", "Untitled Notes"]])} resolved={resolved} />);
    expect(screen.getByTestId("book-draft-title")).toHaveTextContent("Untitled Notes");
    expect(screen.getByTestId("book-draft-cover-missing")).toBeInTheDocument();
    for (const absent of ["book-draft-author", "book-draft-facts", "book-draft-isbn", "book-draft-subjects"])
      expect(screen.queryByTestId(absent)).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("draws nothing for an item that names no book", () => {
    renderWithProviders(<BookDraft event={draft([["author", "Frank Herbert"]])} resolved={resolved} />);
    expect(screen.queryByTestId("book-draft")).toBeNull();
  });
});
