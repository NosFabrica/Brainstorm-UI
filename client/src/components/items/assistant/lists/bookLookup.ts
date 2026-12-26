/**
 * What the assistant knows of Books: a book is the one Open Library has, so it
 * is found there before it is drafted and written as Open Library has it. The
 * list's own items came from Open Library, one per work (the book, whatever
 * its printings), addressed by the work's id. One drafted here is the same.
 *
 * Open Library's search answers a title with everything near it: the book, its
 * sequels, its boxed sets, and now and then a second record of the same book.
 * Which of them was meant is decided here.
 */
import type { Resolved } from "@/lib/assistant";
import { BOOK_FIELDS as FIELDS, isbn13Of } from "@/lib/books";
import type { ItemValues } from "@/lib/listItem";
import { loadItemsAt, searchListItems, type DictionaryItem } from "@/services/dictionary";
import { lookupBook, searchBooks, workNow, workOfEdition, type OpenLibraryBook } from "@/services/openLibrary";

/** Open Library's id for the work: the field two items are the same book by. */
export const WORK_ID = FIELDS.workId;
/** A record that points at a book and carries none of it, as the list's own items say of themselves. */
const FORMAT = "format";
const SOURCE = "source";

/** The book as the list writes one: a value per field Open Library had something for. */
function bookValues(book: OpenLibraryBook): ItemValues {
  const written: Record<string, string | null> = {
    [FIELDS.title]: book.title,
    [FIELDS.author]: book.author,
    [FIELDS.cover]: book.cover,
    [FIELDS.isbn]: book.isbn,
    [FIELDS.isbn10]: book.isbn10,
    [WORK_ID]: book.workId,
    [FIELDS.year]: book.year,
    [FIELDS.pages]: book.pages,
    [FIELDS.lang]: book.lang,
    [FORMAT]: "reference",
    [SOURCE]: "openlibrary",
  };
  return Object.fromEntries(Object.entries(written).filter((entry): entry is [string, string] => !!entry[1]));
}

/** A title or a name as it is compared: its letters and digits, whatever the case, accents or punctuation. */
const plain = (said: string | null | undefined): string =>
  (said ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Of what the search gave for a title, the books that may be the one meant: those of exactly that
 * title where there are any, else all of them. A second record of the same title with the same
 * first author is the same book entered twice (often with a co-author or a narrator added): the
 * search's first, which is its best, stands for both.
 */
function meant(found: OpenLibraryBook[], title: string | null): OpenLibraryBook[] {
  const exact = found.filter((book) => plain(book.title) === plain(title));
  const seen = new Set<string>();
  return (exact.length ? exact : found).filter((book) => {
    const one = `${plain(book.title)}|${plain(book.author?.split(" & ")[0])}`;
    return seen.has(one) ? false : !!seen.add(one);
  });
}

/** Enough of a book to tell it from its namesakes. */
const CHOICE = [FIELDS.title, FIELDS.author, FIELDS.year, WORK_ID];

/** A link to a book's page on Open Library: the work's, one printing's, or an ISBN's. */
const PAGE = /openlibrary\.org\/(works|books|isbn)\/([0-9A-Za-z-]+)/i;

/**
 * Which book a draft means: the one its work id names, else the one Open Library finds for its
 * ISBN, else for its title and whoever wrote it. A link to the book's page there, in whichever
 * field it came, says which as the id or the ISBN in it would, and is no part of what is written.
 * What Open Library says of the book stands over how it was typed; what the person said that the
 * search doesn't record (a subject) stays.
 */
export async function resolveBook(given: ItemValues): Promise<Resolved> {
  const page = Object.values(given)
    .map((value) => value?.match(PAGE))
    .find(Boolean);
  const values = page ? Object.fromEntries(Object.entries(given).filter(([, value]) => !PAGE.test(value))) : given;
  const linked = (kind: string) => (page?.[1].toLowerCase() === kind ? page[2] : null);
  const said = (name: string) => values[name]?.trim() || null;
  const [title, author] = [said(FIELDS.title), said(FIELDS.author)];
  const typed = said(FIELDS.isbn) ?? linked("isbn");
  // As Open Library is asked for one. What isn't an ISBN's worth of digits is none: the search would
  // go by the title, so the title's rule is the one to hold.
  const isbn = isbn13Of(typed);
  let id = said(WORK_ID) ?? linked("works")?.toUpperCase() ?? null;
  const printing = id ? null : linked("books");
  if (printing) {
    id = await workOfEdition(printing);
    if (!id)
      return {
        found: "none",
        why: "Open Library couldn't say which book that page is of just now. Its title and author may find it.",
      };
  }
  if (!id && !isbn && !title)
    return {
      found: "none",
      why: typed
        ? `${typed} isn't an ISBN: one has 10 or 13 digits. The book's title and author may find it.`
        : "Say the book's title, and who wrote it.",
    };

  const found = id ? await lookupBook(id) : await searchBooks({ title, author, isbn });
  if (!found)
    return {
      found: "none",
      why: "Open Library couldn't be reached just now, so the book can't be checked. Try again in a moment.",
    };
  const books = id || isbn ? found : meant(found, title);
  if (!books.length)
    return {
      found: "none",
      why: id
        ? `Open Library has no book at ${id}. Its title and author may find it.`
        : isbn
          ? `Open Library has no book with the ISBN ${typed}. Its title and author may find it.`
          : `Open Library has no book called ${title}${author ? ` by ${author}` : ""}. Its ISBN may find it, or the title written another way.`,
    };
  if (books.length > 1)
    return {
      found: "several",
      choices: books.map((book) => {
        const all = bookValues(book);
        return Object.fromEntries(CHOICE.flatMap((field) => (all[field] ? [[field, all[field]]] : [])));
      }),
    };
  return { found: "one", values: { ...values, ...bookValues(books[0]) } };
}

/**
 * Where a book's item sits: Open Library's id for the work, as the list's own items are addressed
 * ("ol-ol893414w"). Everyone who adds the book puts it there, so asking the list for that address
 * finds it whoever added it.
 */
export function bookAddress(values: ItemValues): string | null {
  const id = values[WORK_ID]?.trim();
  return id && /^OL\d+W$/i.test(id) ? `ol-${id.toLowerCase()}` : null;
}

/**
 * The ids Open Library has merged away, each with the id it now leads to. It merges two records of
 * one book, and an item listed before the merge still sits at the id left behind. Learned as the
 * list is asked (findBook), read as its items are compared (sameBook); a merge is not undone.
 */
const mergedInto = new Map<string, string>();
const now = (id: string): string => mergedInto.get(id.toLowerCase()) ?? id.toLowerCase();
/**
 * The ids Open Library couldn't be asked about when the list was last asked: whether one was merged
 * isn't known. Until it answers, a book of the same title by the same author at such an id is taken
 * for the book: pointing at the one that's there costs a second ask, a second copy of it stays listed.
 */
const unanswered = new Set<string>();
/** Who is named first of a book's authors, as plain words. */
const first = (author: string | null | undefined) => plain(author?.split(" & ")[0]);

/**
 * Whether an item of the list is the book a draft means. By the work's id when both have one,
 * read through any merge Open Library has made of them; else by ISBN, ten digits or thirteen.
 * Never by title alone: two books of one name are two books. By title and author only for as long
 * as Open Library can't say whether the two ids are one record (`unanswered`).
 */
export function sameBook(values: ItemValues, item: { tags: string[][] }): boolean {
  const theirs = (name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;
  const [id, theirId] = [values[WORK_ID]?.trim() || null, theirs(WORK_ID)];
  if (id && theirId) {
    return (
      now(id) === now(theirId) ||
      (unanswered.has(theirId.toLowerCase()) &&
        plain(theirs(FIELDS.title)) === plain(values[FIELDS.title]) &&
        first(theirs(FIELDS.author)) === first(values[FIELDS.author]))
    );
  }
  const isbns = [values[FIELDS.isbn], values[FIELDS.isbn10]].flatMap((one) => isbn13Of(one) ?? []);
  return [theirs(FIELDS.isbn), theirs(FIELDS.isbn10)].some((one) => isbns.includes(isbn13Of(one) ?? ""));
}

/** A book among its namesakes, said the way someone would point at it: its title, who wrote it, when. */
export function bookChoice(values: ItemValues): string {
  return [values[FIELDS.title], values[FIELDS.author], values[FIELDS.year]]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
}

/** What a person changes by hand on a book's draft, and what is said of the rest. */
export function bookEditing(_values: ItemValues): { fields: readonly string[]; note: string } {
  return {
    // Which printing, and what Open Library's search may have had wrong or missing of it.
    fields: [FIELDS.isbn, FIELDS.isbn10, FIELDS.cover, FIELDS.year, FIELDS.pages, FIELDS.lang],
    note: "The title and author come from Open Library. If one is wrong, it has to be fixed there.",
  };
}

/**
 * What a book's card draws (components/items/BookDraft), with what only says where the record
 * came from: the work's id, the record's format and its source, which the lookup writes.
 */
export const BOOK_DRAWN: readonly string[] = [
  FIELDS.title,
  FIELDS.author,
  FIELDS.cover,
  FIELDS.year,
  FIELDS.pages,
  FIELDS.lang,
  FIELDS.isbn,
  FIELDS.isbn10,
  FIELDS.subject,
  WORK_ID,
  FORMAT,
  SOURCE,
];

/** Open Library is asked about no more namesakes than this for one draft. */
const NAMESAKES = 3;

/**
 * The list's items that may be this book. The list is thousands long, so it is asked, not read:
 * for the address a book's items sit at (its work id), and for the book's title, which finds one
 * somebody added elsewhere at an address of their own.
 *
 * One of those may be this book under an id Open Library has since merged into this one. So an
 * item of the same title and first author at another id is asked about there, and what it says
 * is kept for sameBook.
 */
export async function findBook(headers: string[], values: ItemValues): Promise<DictionaryItem[]> {
  const address = bookAddress(values);
  const words = (values[FIELDS.title] ?? "").split(/\s+/).filter(Boolean);
  const [at, named] = await Promise.all([
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    address ? loadItemsAt(headers, [address]) : Promise.resolve([]),
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is it on the list now, asked before a draft the person signs
    searchListItems(headers, words),
  ]);
  const found = [...at, ...named.filter((item) => !at.some((one) => one.id === item.id))];

  const id = values[WORK_ID]?.trim().toLowerCase();
  const namesakes = found.flatMap((item) => {
    const theirs = (name: string) => item.tags.find((t) => t[0] === name)?.[1]?.trim() || null;
    const theirId = theirs(WORK_ID);
    const mayBeIt =
      !!id &&
      !!theirId &&
      theirId.toLowerCase() !== id &&
      !mergedInto.has(theirId.toLowerCase()) &&
      plain(theirs(FIELDS.title)) === plain(values[FIELDS.title]) &&
      first(theirs(FIELDS.author)) === first(values[FIELDS.author]);
    return mayBeIt ? [theirId] : [];
  });
  await Promise.all(
    [...new Set(namesakes)].slice(0, NAMESAKES).map(async (theirId) => {
      const leadsTo = await workNow(theirId);
      if (!leadsTo) unanswered.add(theirId.toLowerCase());
      else {
        unanswered.delete(theirId.toLowerCase());
        if (leadsTo.toLowerCase() !== theirId.toLowerCase())
          mergedInto.set(theirId.toLowerCase(), leadsTo.toLowerCase());
      }
    }),
  );
  return found;
}
