/**
 * A book before it is listed, as the card the assistant hands over in its
 * conversation (ADR 0007, tier three): the book's page in small, the shape a
 * reader knows from a bookshop's shelf. The cover; the title and who wrote it;
 * when, how long and in what language; its ISBN.
 *
 * Only what the item itself says. Its page has more once it is published, and
 * some of that is asked of Open Library there (a description, how readers
 * rated it): none of it is the item's, so none of it is here. Nothing here
 * acts on the item: the link opens the book at Open Library, to look before
 * publishing.
 *
 * What it asks of anyone else: the cover, through our own image origin.
 */
import { useState } from "react";
import { BookOpen, ExternalLink } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { EmojiText } from "@/components/ui/custom-emoji";
import { useSettled } from "@/hooks/useSettled";
import { bookOf } from "@/lib/books";
import type { ResolvedConcept } from "@/lib/conceptResolution";
import { httpUrl } from "@/lib/dlistFields";
import { proxiedSrc } from "@/lib/imageProxy";

/** As many subjects as say what kind of book it is. */
const SUBJECTS_SHOWN = 3;

export default function BookDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const book = bookOf(event, resolved.governing);
  // Asked for once its address has stopped changing: typed by hand, each letter is another address.
  const cover = useSettled(httpUrl(book?.cover ?? null));
  const [broken, setBroken] = useState<string | null>(null);
  if (!book) return null;

  const facts = [book.year, book.pages ? `${book.pages} pages` : null, book.language].filter(Boolean).join(" · ");
  const isbn = book.isbn ?? book.isbn10;
  const at = book.workId && /^OL\d+W$/i.test(book.workId) ? `https://openlibrary.org/works/${book.workId}` : null;
  const subjects = book.subjects.slice(0, SUBJECTS_SHOWN);

  return (
    <div className="space-y-3" data-testid="book-draft">
      <div className="flex items-start gap-4">
        <div className="w-20 shrink-0">
          {cover && broken !== cover ? (
            <img
              src={proxiedSrc(cover, "media_320")}
              referrerPolicy="no-referrer"
              alt={`Cover of ${book.title}`}
              onError={() => setBroken(cover)}
              className="aspect-[2/3] w-full rounded-md object-cover shadow-md ring-1 ring-black/10 dark:ring-white/10"
            />
          ) : (
            <div
              className="flex aspect-[2/3] w-full items-center justify-center rounded-md bg-slate-200 text-slate-400 ring-1 ring-black/10 dark:bg-slate-800 dark:text-slate-500"
              data-testid="book-draft-cover-missing"
            >
              <BookOpen className="h-7 w-7" aria-hidden />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <h3
            className="break-words text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
            style={{ fontFamily: "var(--font-display)" }}
            data-testid="book-draft-title"
          >
            <EmojiText text={book.title} tags={event} />
          </h3>
          {book.author && (
            <p className="text-sm text-slate-800 dark:text-slate-200" data-testid="book-draft-author">
              <span className="text-slate-500 dark:text-slate-400">by </span>
              <span className="font-semibold">{book.author}</span>
            </p>
          )}
          {facts && (
            <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="book-draft-facts">
              {facts}
            </p>
          )}
          {isbn && (
            <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400" data-testid="book-draft-isbn">
              ISBN {isbn}
            </p>
          )}
          {subjects.length > 0 && (
            <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="book-draft-subjects">
              {subjects.join(" · ")}
            </p>
          )}
        </div>
      </div>

      <p className="text-[11px] text-slate-400 dark:text-slate-500" data-testid="book-draft-attribution">
        From Open Library. Cover and details © their publishers.
        {at && (
          <>
            {" "}
            <a
              href={at}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1 text-brand-link hover:underline"
            >
              See it at Open Library <ExternalLink className="h-3 w-3 opacity-60" aria-hidden />
            </a>
          </>
        )}
      </p>
    </div>
  );
}
