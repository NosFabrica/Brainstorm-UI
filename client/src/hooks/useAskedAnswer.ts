import type { AskWindow } from "@/lib/askOnce";
import { useStoreEvents } from "@/hooks/useStoreEvents";

/** Nothing came: no answer, or an empty one, which is also what a dead relay looks like. */
const isNothing = (answer: unknown): boolean =>
  answer === null ||
  answer === undefined ||
  (answer instanceof Map && !answer.size) ||
  (Array.isArray(answer) && !answer.length);

/**
 * What a one-shot relay read answered, kept for its window (lib/askOnce): coming
 * back to the page shows it at once and asks nothing. Undefined until there is
 * something. An empty answer is asked for again on the next visit after half a
 * minute, not five.
 *
 * For an answer DERIVED from the events (a tally, a ranking the relay made). A
 * list of events a filter can name is `useStoreEvents`' to give.
 */
export function useAskedAnswer<T>(
  key: string | null,
  ask: () => Promise<T | null>,
  window?: AskWindow,
): NonNullable<T> | undefined {
  const { answer } = useStoreEvents(
    key,
    null,
    async () => {
      const found = await ask();
      return isNothing(found) ? [] : found;
    },
    window,
  );
  return isNothing(answer) ? undefined : (answer as NonNullable<T>);
}
