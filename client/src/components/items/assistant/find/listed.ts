/**
 * How an item of a list reads on a card of what was found (services/assistant/find), as its own page
 * reads it: through the reader's definition of the list (ADR 0004), the way its concept is drawn (ADR 0007).
 */
import { tierThreePresentation } from "@/components/items/itemViews";
import { placeOf } from "@/components/items/place";
import { bookOf } from "@/lib/books";
import type { ResolvedConcept } from "@/lib/conceptResolution";
import { presentItem } from "@/lib/itemPresentation";
import type { Listed } from "@/services/assistant/find";
import { listHeaders } from "@/services/dictionary";

export function listedOf(at: string, resolved: ResolvedConcept | null): Listed | null {
  if (!resolved) return null;
  const definition = resolved.governing;
  return {
    headers: listHeaders(at, resolved),
    read: (item) => {
      const shown = tierThreePresentation(item, resolved, presentItem(item, definition));
      if (!shown.title) return null;
      const place = placeOf(item, definition);
      const book = place ? null : bookOf(item, definition);
      return {
        title: shown.title,
        // A book is its author's; a place says what it is and where.
        ...(book ? { by: shown.summary ?? "", line: book.year ?? undefined } : { line: shown.summary ?? undefined }),
        picture: shown.image ?? undefined,
        text: [place?.description, place?.address, place?.region, place?.country, ...(book?.subjects ?? [])]
          .filter(Boolean)
          .join(" "),
      };
    },
  };
}
