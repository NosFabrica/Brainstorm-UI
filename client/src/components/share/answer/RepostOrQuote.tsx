/** Sharing a post from under it: one button, which asks which way, with words of the reader's own or without. */
import type { ReactElement } from "react";
import { AnswerMenuItems } from "@/components/share/answer/AnswerMenuItems";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { MinimalEvent } from "@/lib/noteRefs";

export function RepostOrQuote({
  event,
  at,
  back,
  children,
}: {
  event: MinimalEvent;
  at?: string;
  back?: string;
  /** The button. */
  children: ReactElement;
}) {
  return (
    // A card opens the post on a click anywhere in it, and hears the menu's own too.
    <span className="flex shrink-0" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <AnswerMenuItems event={event} at={at} back={back} only={["repost", "quote"]} />
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
