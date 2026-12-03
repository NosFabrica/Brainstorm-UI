/**
 * The tile, the title and one grey line — what a list item looks like where
 * it's one line among others: a row of the search popup (DListSuggestionRow)
 * and a row of its list (DListItemRow). One piece so the two can't drift;
 * each says what goes on the grey line. The popup's starts with what the
 * item is, because the popup mixes kinds; a list's is the summary, because
 * every row of it is the same kind.
 */
import { useState, type ReactNode } from "react";
import { BookOpen } from "lucide-react";
import { avatarSrc } from "@/lib/avatarSrc";
import { proxiedSrc } from "@/lib/imageProxy";
import type { ItemPresentation } from "@/lib/itemPresentation";

export function ItemLine({
  shown,
  singular,
  line,
  testId,
}: {
  shown: ItemPresentation;
  /** The concept's singular name, for an item with no title. */
  singular: string;
  line: ReactNode;
  testId: string;
}) {
  // A picture that didn't load: the item is drawn as one without it.
  const [broken, setBroken] = useState<string | null>(null);
  const image = shown.image && shown.image !== broken ? shown.image : null;
  const picture = image ?? shown.listImage;
  // A cover is a portrait tile, as on a shelf; a lead picture runs wide; a face or a logo is round.
  const portrait = !!image && shown.imageShape === "portrait";
  const wide = !!image && shown.imageShape === "wide";
  // A list's logo sits on white in both themes: logos are drawn for a white ground, and many carry one.
  return (
    <>
      <span
        className={`flex shrink-0 items-center justify-center overflow-hidden text-slate-400 dark:text-slate-500 ${
          portrait
            ? "h-10 w-7 rounded-sm shadow-sm ring-1 ring-black/10 dark:ring-white/10"
            : wide
              ? "h-9 w-16 rounded-md ring-1 ring-black/5 dark:ring-white/10"
              : `h-8 w-8 ${image ? "rounded-full" : "rounded-lg"}`
        } ${!image && shown.listImage ? "bg-white" : "bg-slate-100 dark:bg-slate-800"}`}
        data-shape={portrait ? "portrait" : wide ? "wide" : undefined}
        data-testid={`${testId}-tile`}
      >
        {picture ? (
          <img
            // A wide tile is cut from the picture as it is; the avatar size is a square crop.
            src={wide ? proxiedSrc(picture, "media_320") : avatarSrc(picture, "sm")}
            alt=""
            className={image ? "h-full w-full object-cover" : "h-5 w-5 object-contain"}
            onError={image ? () => setBroken(image) : undefined}
          />
        ) : (
          <BookOpen className="h-4 w-4" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p
          className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
          data-testid={`${testId}-title`}
        >
          {shown.title ?? <span className="font-normal text-slate-400">Untitled {singular.toLowerCase()}</span>}
        </p>
        {line && (
          <p className="truncate text-xs text-slate-500 dark:text-slate-400" data-testid={`${testId}-line`}>
            {line}
          </p>
        )}
      </div>
    </>
  );
}
