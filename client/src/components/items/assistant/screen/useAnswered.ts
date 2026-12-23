import { use$ } from "applesauce-react/hooks";
import type { OnScreen } from "@/lib/assistant/screen/screen";
import { coordinateOf } from "@/lib/dlistFields";
import { eventStore } from "@/lib/eventStore";
import { replyFilters } from "@/services/threadReplies";

/** Whether a post on screen has replies, as far as its own page has read them: nothing is asked for here. */
export function useAnswered(on: OnScreen | null): boolean {
  const post = on?.kind === "post" ? on.on.event : null;
  const replies = use$(
    () =>
      post
        ? eventStore.timeline(
            replyFilters(
              post.id,
              post.kind >= 30_000 && post.kind < 40_000 ? (coordinateOf(post) ?? undefined) : undefined,
            ),
          )
        : undefined,
    [post?.id],
  );
  return !!replies?.some((e) => e.id !== post?.id);
}
