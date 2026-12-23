/** Who answered a post, for its card: the comments its own page would list. Null asks nothing. */
import { useMemo } from "react";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { addressCoordOf, type MinimalEvent } from "@/lib/noteRefs";
import { askAnswersTo } from "@/services/replyCounts";
import { replyFilters } from "@/services/threadReplies";

/** A feed scrolled up and down asks once in a while; one's own answer shows at once, from the store. */
const WINDOW = { minMs: 2 * 60_000 };

export function useAnswers(event: MinimalEvent | null): MinimalEvent[] {
  const id = event?.id;
  const address = event ? addressCoordOf(event) : undefined;
  const filters = useMemo(() => (id ? replyFilters(id, address) : null), [id, address]);
  const { events } = useStoreEvents(
    id ? `answer-count:${id}:${address ?? ""}` : null,
    filters,
    () => askAnswersTo(id!, address),
    WINDOW,
  );
  return useMemo(() => events.filter((e) => e.id !== id), [events, id]);
}

export const useAnswerCount = (event: MinimalEvent | null): number => useAnswers(event).length;
