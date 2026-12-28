/**
 * The … on a search result: asking the chat about it, answering it or quoting it from the row, which
 * has no room for a card's icons. The box opens under the row (`RowPlace`, given the same `at`).
 * Nothing where there is nothing to choose.
 */
import { useMemo } from "react";
import { MessageCircle, MoreHorizontal } from "lucide-react";
import { AnswerPlace } from "@/components/share/answer/Answer";
import { AnswerMenuItems } from "@/components/share/answer/AnswerMenuItems";
import { CopyMenuItem } from "@/components/share/EntityMenu";
import { AskMenuItem } from "@/components/share/eventPage/AskMenuItem";
import { SaveMenuItem } from "@/components/share/SaveButton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAnswerCount } from "@/hooks/useAnswers";
import { useAssistant } from "@/hooks/useAssistant";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useOpenAnswer, useSaid } from "@/lib/answerBox";
import { canAsk, saidCount, shortCount, underWays } from "@/lib/answerWays";
import { nameIn, shortNpub } from "@/lib/displayName";
import type { MinimalEvent } from "@/lib/noteRefs";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";

/** What to call the author of what a row shows: as the row does, else as their profile says. */
export function useRowAuthor(event: MinimalEvent | null, said?: string): string {
  const unnamed = useMemo(() => (event && !said ? [event.pubkey] : []), [event, said]);
  const found = useLiveProfiles(unnamed).get(event?.pubkey ?? "");
  return said || nameIn(found) || (event ? shortNpub(event.pubkey) : "");
}

/** How many answered what a row shows, said quietly: a press on it opens the post, as anywhere in the row. */
export function RowAnswers({ event, className }: { event: MinimalEvent; className?: string }) {
  const count = useAnswerCount(underWays(event).length ? event : null);
  if (!count) return null;
  const said = saidCount(event, count);
  return (
    <span
      role="img"
      aria-label={said}
      title={said}
      className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-brand-link", className)}
      data-testid="row-answers"
    >
      <MessageCircle className="h-3.5 w-3.5" aria-hidden />
      <span className="tabular-nums">{shortCount(count)}</span>
    </span>
  );
}

/** Whether there is anything to choose for it: the row keeps room for its … where there is. */
export function useRowOffers(event: MinimalEvent | null): boolean {
  const assistant = useAssistant();
  return !!event && ((!!assistant && canAsk(event)) || underWays(event).length > 0);
}

export function RowMenu({
  event,
  author,
  at,
  link,
  className,
}: {
  event: MinimalEvent;
  author: string;
  at: string;
  /** Its public link, to copy from here; left out where the row itself is one. */
  link?: string;
  className?: string;
}) {
  const offers = useRowOffers(event);
  if (!offers && !link) return null;
  return (
    // The row opens the post on a click anywhere in it, and hears the menu's own too.
    <span className={cn("flex shrink-0", className)} data-noopen="" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="More actions"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-brand-primary/10 hover:text-brand-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 data-[state=open]:bg-brand-primary/10 dark:text-slate-400"
            data-testid="row-menu"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>
        </DropdownMenuTrigger>
        {/* Copying can focus a hidden box, which would close the menu before it says "Copied". */}
        <DropdownMenuContent align="end" className="w-48" onFocusOutside={(e) => e.preventDefault()}>
          {canAsk(event) && <AskMenuItem event={event} author={author} />}
          {/* Signed in from here, a reader comes back to the post's own page: the results have moved on by then. */}
          <AnswerMenuItems event={event} at={at} back={eventPath(event)} />
          <SaveMenuItem event={event} />
          {link && <CopyMenuItem item={{ id: "link", label: "Copy link", value: link }} />}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

/** Under the row: the box, and what was published from it. Nothing is kept ready there: a page has hundreds of rows. */
export function RowPlace({ event, author, at }: { event: MinimalEvent; author: string; at: string }) {
  const open = useOpenAnswer();
  const said = useSaid();
  if (open?.on !== event.id && !said.some((s) => s.on === event.id)) return null;
  return <AnswerPlace event={event} author={author} at={at} onCard />;
}
