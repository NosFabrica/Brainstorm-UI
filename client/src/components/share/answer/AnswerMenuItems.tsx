/** Reply (or Comment), Repost and Quote, as rows of a post's ⋯ menu: each opens the box under the post (`AnswerPlace`). */
import { useEffect, useRef } from "react";
import { MessageCircle, Quote, Repeat2 } from "lucide-react";
import { useStartAnswer } from "@/components/share/answer/Answer";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { isReplyTo, underWays, type UnderAs } from "@/lib/answerWays";
import type { MinimalEvent } from "@/lib/noteRefs";

export function AnswerMenuItems({
  event,
  at,
  back,
  only,
}: {
  event: MinimalEvent;
  /** The place under it that they open, and where a reader who has to sign in comes back to. */
  at?: string;
  back?: string;
  /** These of them, where the others are beside it. */
  only?: UnderAs[];
}) {
  const start = useStartAnswer(event.id, at, back);
  // Once the menu has faded out and given the focus back, which it does last: the box then takes it.
  const chosen = useRef<UnderAs | null>(null);
  const begin = useRef(start);
  useEffect(() => void (begin.current = start));
  useEffect(
    () => () => {
      const as = chosen.current;
      if (as) setTimeout(() => begin.current(as), 0);
    },
    [],
  );
  const ways = underWays(event);
  return (only ? ways.filter((as) => only.includes(as)) : ways).map((as) => {
    const Icon = as === "repost" ? Repeat2 : as === "quote" ? Quote : MessageCircle;
    return (
      <DropdownMenuItem
        key={as}
        className="gap-2"
        onSelect={() => void (chosen.current = as)}
        data-testid={`menu-${as}`}
      >
        <Icon className="h-4 w-4" />
        {as === "repost" ? "Repost" : as === "quote" ? "Quote" : isReplyTo(event) ? "Reply" : "Comment"}
      </DropdownMenuItem>
    );
  });
}
