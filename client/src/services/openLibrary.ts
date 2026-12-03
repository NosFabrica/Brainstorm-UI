/**
 * What Open Library says about a book, for the book's own page (ADR 0007,
 * tier three): its subtitle, a description, the publisher and date, the
 * page count, and how readers there rated it.
 *
 * Asked of our own origin — `GET /openlibrary/isbn/<isbn>.json`,
 * `/openlibrary/works/<id>.json`, `/openlibrary/works/<id>/ratings.json`,
 * and the Read API, `/openlibrary/api/books?…&jscmd=viewapi`, which says
 * whether a scan can be read in full, borrowed, or neither — which nginx proxies to openlibrary.org and caches, never of Open
 * Library from the reader's browser: the link-preview rule
 * (services/unfurl). One upstream call per book, readers never contact the
 * site. In development Vite proxies the same path. Only on the book's
 * page: a search draws from the item alone (lib/books).
 *
 * Memoised for the session, failures included; a page is asked once.
 */
import { isbn13Of } from "@/lib/books";

import { safeHref } from "@/lib/safeHref";

export interface BookFacts {
  subtitle: string | null;
  description: string | null;
  publisher: string | null;
  /** As Open Library writes it: "2017", "Nov 07, 2017". */
  publishDate: string | null;
  pages: number | null;
  /** Readers' average out of five, and how many rated — null when none have. */
  rating: { average: number; count: number } | null;
  /**
   * A scan of the book on the Internet Archive: readable in full (a public-
   * domain scan, embeddable by its `ocaid`), or only borrowable there with an
   * account (`restricted`). Null when there is none to read.
   */
  read: { kind: "full" | "restricted"; url: string; ocaid: string | null } | null;
}

const TIMEOUT_MS = 8000;
const cache = new Map<string, Promise<BookFacts | null>>();

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
/** Open Library writes a text as a string or as `{ type: "/type/text", value }`. */
const text = (v: unknown): string | null =>
  str(v) ?? (v && typeof v === "object" ? str((v as { value?: unknown }).value) : null);

/**
 * Open Library allows a caller a request a second and, busy, answers some with an error it would
 * not give a moment later. Such an answer is asked for once more, after the second is up. Not one
 * that never came: that was waited for long enough already.
 */
const ASK_AGAIN_AFTER_MS = 1100;
const faltered = (status: number) => status === 429 || status >= 500;

async function getJson<T>(path: string, again = true): Promise<T | null> {
  try {
    const res = await fetch(path, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.ok) return (await res.json()) as T;
    if (!again || !faltered(res.status)) return null;
  } catch {
    return null;
  }
  await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_AFTER_MS));
  return getJson<T>(path, false);
}

type Json = Record<string, unknown>;
const workIdOf = (key: unknown): string | null => str(key)?.replace(/^\/works\//, "") ?? null;

/** What the Read API says of the ISBN: readable, borrowable, or nothing. */
async function readable(isbn: string | null): Promise<BookFacts["read"]> {
  if (!isbn) return null;
  const key = `ISBN:${isbn}`;
  const answer = await getJson<Record<string, Json>>(
    `/openlibrary/api/books?bibkeys=${encodeURIComponent(key)}&format=json&jscmd=viewapi`,
  );
  const hit = answer?.[key];
  const preview = str(hit?.preview);
  // The page links it: a web address only, whatever the upstream answered.
  const url = safeHref(str(hit?.preview_url));
  if (!url || (preview !== "full" && preview !== "restricted")) return null;
  const ocaid = url.match(/archive\.org\/(?:details|stream)\/([^/?#]+)/)?.[1] ?? null;
  return { kind: preview, url, ocaid };
}

const askWork = (id: string) =>
  Promise.all([
    getJson<Json>(`/openlibrary/works/${encodeURIComponent(id)}.json`),
    getJson<Json>(`/openlibrary/works/${encodeURIComponent(id)}/ratings.json`),
  ]);

async function ask(isbn: string | null, workId: string | null): Promise<BookFacts | null> {
  // With the work already known (the item names it), all four go at once;
  // only an ISBN alone has to wait for its edition to say which work it is.
  const knownWork = workId ? askWork(workId) : null;
  const [edition, read] = await Promise.all([
    isbn ? getJson<Json>(`/openlibrary/isbn/${encodeURIComponent(isbn)}.json`) : null,
    readable(isbn),
  ]);
  const works = Array.isArray(edition?.works) ? (edition.works as Json[]) : [];
  const id = workId ?? workIdOf(works[0]?.key);
  const [work, ratings] = knownWork ? await knownWork : id ? await askWork(id) : [null, null];
  if (!edition && !work) return null;
  const summary = ratings?.summary as Json | undefined;
  const average = typeof summary?.average === "number" ? summary.average : null;
  const count = typeof summary?.count === "number" ? summary.count : 0;
  const pages = typeof edition?.number_of_pages === "number" ? edition.number_of_pages : null;
  return {
    subtitle: str(edition?.subtitle),
    description: text(work?.description) ?? text(edition?.description),
    publisher: Array.isArray(edition?.publishers) ? str(edition.publishers[0]) : null,
    publishDate: str(edition?.publish_date),
    pages: pages && pages > 0 ? pages : null,
    rating: average != null && count > 0 ? { average, count } : null,
    read,
  };
}

export function fetchBookFacts(book: { isbn: string | null; workId: string | null }): Promise<BookFacts | null> {
  const key = `${book.isbn ?? ""}|${book.workId ?? ""}`;
  let p = cache.get(key);
  if (!p) {
    p = ask(book.isbn, book.workId);
    cache.set(key, p);
  }
  return p;
}

/**
 * A book as Open Library's search has it, in the words the Books list uses: one work (the book,
 * whatever its printings), with the ISBN of one edition of it.
 */
export interface OpenLibraryBook {
  /** The work's id, as the list writes it: "OL893414W". */
  workId: string;
  title: string;
  /** As on the cover; several joined with " & ". */
  author: string | null;
  /** The year it was first published. */
  year: string | null;
  cover: string | null;
  /** ISBN-13 of the edition the search matched, and its ten-digit form where that edition has it. */
  isbn: string | null;
  isbn10: string | null;
  pages: string | null;
  /** ISO 639-2, as Open Library writes languages: "eng". */
  lang: string | null;
}

/** A search's answers are for choosing among: a handful, not a page. */
const SEARCH_LIMIT = 8;
/** What is read of each answer. nginx fixes the same list, so a caller can ask for no more. */
const SEARCH_FIELDS =
  "key,title,author_name,first_publish_year,cover_i,number_of_pages_median,editions,editions.key,editions.isbn,editions.language,editions.cover_i";

const WORK_ID = /^OL\d+W$/;
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((one) => str(one) ?? []) : []);
const whole = (v: unknown): string | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? String(v) : null);
/** Only the words of what was said: the rest is how the search is steered (`field:`, brackets, wildcards). */
const words = (said: string | null | undefined): string =>
  (said ?? "")
    .replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** A name with what the person did for the book after it: "James Fouhey (narrator)". */
const ROLE = /\s*\([^)]*\)\s*$/;
/**
 * Who wrote the book: the names given without a role. Open Library lists a narrator, a translator
 * or an editor among the authors and says which in brackets. Where everyone has a role, they are
 * who there is, without the brackets.
 */
function authorsOf(names: string[]): string[] {
  const wrote = names.filter((name) => !ROLE.test(name));
  return wrote.length ? wrote : names.map((name) => name.replace(ROLE, "")).filter(Boolean);
}

function bookFrom(doc: Json, askedIsbn: string | null): OpenLibraryBook | null {
  const workId = workIdOf(doc.key);
  const title = str(doc.title);
  if (!workId || !WORK_ID.test(workId) || !title) return null;
  const editions = (doc.editions as Json | undefined)?.docs;
  const edition = (Array.isArray(editions) ? (editions[0] as Json) : null) ?? {};
  const isbns = strings(edition.isbn);
  const thirteens = isbns.flatMap((one) => isbn13Of(one) ?? []);
  // The ISBN that was asked by, where the edition has it; else the first one it gives.
  const isbn = (askedIsbn && thirteens.includes(askedIsbn) ? askedIsbn : thirteens[0]) ?? null;
  const cover = whole(doc.cover_i) ?? whole(edition.cover_i);
  return {
    workId,
    title,
    author: authorsOf(strings(doc.author_name)).join(" & ") || null,
    year: whole(doc.first_publish_year),
    cover: cover ? `https://covers.openlibrary.org/b/id/${cover}-L.jpg` : null,
    isbn,
    isbn10: isbns.find((one) => one.length === 10 && isbn13Of(one) === isbn) ?? null,
    pages: whole(doc.number_of_pages_median),
    lang: strings(edition.language)[0] ?? null,
  };
}

/** The search's answer to one question; null when it couldn't be asked. */
async function search(q: string, askedIsbn: string | null = null): Promise<OpenLibraryBook[] | null> {
  const query = new URLSearchParams({ q, fields: SEARCH_FIELDS, limit: String(SEARCH_LIMIT) });
  const answer = await getJson<{ docs?: unknown }>(`/openlibrary/search.json?${query}`);
  if (!answer || !Array.isArray(answer.docs)) return null;
  return answer.docs.flatMap((doc) => bookFrom(doc as Json, askedIsbn) ?? []);
}

/**
 * The books Open Library has for what was said of one, best match first: by its ISBN when one was
 * given, else by its title and whoever wrote it. Empty when it has none; null when it couldn't be
 * asked, which is not the same. Asked once for a thing someone said, never as they type.
 */
export async function searchBooks(said: {
  title?: string | null;
  author?: string | null;
  isbn?: string | null;
}): Promise<OpenLibraryBook[] | null> {
  const isbn = isbn13Of(said.isbn);
  if (isbn) return search(`isbn:${isbn}`, isbn);
  const title = words(said.title);
  if (!title) return [];
  const author = words(said.author);
  return search(`title:(${title})${author ? ` author:(${author})` : ""}`);
}

/** The book a work id names ("OL893414W"): one, or none when Open Library has no such work. */
export async function lookupBook(workId: string): Promise<OpenLibraryBook[] | null> {
  const id = workId.trim().toUpperCase();
  return WORK_ID.test(id) ? search(`key:/works/${id}`) : [];
}

const EDITION_ID = /^OL\d+M$/;

/**
 * The work one printing is of ("OL26935291M" is a printing of "OL19722168W"): what a link to a
 * printing's page says of which book. Null when it couldn't be asked or names no printing.
 */
export async function workOfEdition(editionId: string): Promise<string | null> {
  const id = editionId.trim().toUpperCase();
  if (!EDITION_ID.test(id)) return null;
  const edition = await getJson<Json>(`/openlibrary/books/${id}.json`);
  const works = Array.isArray(edition?.works) ? (edition.works as Json[]) : [];
  const work = workIdOf(works[0]?.key);
  return work && WORK_ID.test(work) ? work : null;
}

/**
 * The work an id stands for now ("OL893414W"). Open Library merges two records of one book, and the
 * id left behind answers with where it went; an id that was never merged is itself. Null when it
 * couldn't be asked or names no work.
 */
export async function workNow(workId: string): Promise<string | null> {
  const id = workId.trim().toUpperCase();
  if (!WORK_ID.test(id)) return null;
  const work = await getJson<Json>(`/openlibrary/works/${id}.json`);
  if (!work) return null;
  const moved = (work.type as Json | undefined)?.key === "/type/redirect" ? workIdOf(work.location) : null;
  return moved && WORK_ID.test(moved) ? moved : id;
}

/** Test seam. */
export function __resetOpenLibrary(): void {
  cache.clear();
}
