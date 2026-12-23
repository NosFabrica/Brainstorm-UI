/** What the conversation holds of the screens a turn built (lib/assistant/screens), and how much is kept. */
import type { ScreenMade, ScreenSource } from "@/lib/assistant/screens/screens";
import type { ScreenRun } from "@/lib/assistant/screens/view";
import { unsigned } from "@/components/items/assistant/kept";

/** A screen, and what it last showed: none once it is an earlier one, which is run again to see. */
export type ScreenEntry = { kind: "screen"; screen: ScreenSource; run: ScreenRun | null };

/** This many screens keep what they showed. Each can be a hundred posts, and the browser's room is small. */
const RUNS_KEPT = 2;

export const screenEntries = (made: ScreenMade[]): ScreenEntry[] =>
  made.map(({ run, ...screen }) => ({ kind: "screen", screen, run }));

export function keepScreens<E extends { kind: string }>(entries: E[]): E[] {
  let seen = 0;
  return entries
    .slice()
    .reverse()
    .map((entry): E => {
      const { run } = entry as unknown as ScreenEntry;
      if (entry.kind !== "screen" || !run) return entry;
      seen++;
      return { ...entry, run: seen > RUNS_KEPT ? null : { ...run, logs: [], posts: unsigned(run.posts) } };
    })
    .reverse();
}
