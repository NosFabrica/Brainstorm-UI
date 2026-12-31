/**
 * A team added to the reader's Observer from its own page: the same list "Make it yours" edits
 * (./readerSettings), one team at a time. It is saved as plain text, never as the item's
 * address, as a pick in that field is.
 */
import type { TaskTags } from "@/lib/scheduledTasks";
import { ITEM_MAX, LIST_MOST, TEAMS_TAG, observerList, oneLine, withObserverList } from "./readerSettings";

/** `added`: the reader follows it already. `full`: they follow as many as a paper holds. */
export type Standing = "open" | "added" | "full";

export function standing(tags: TaskTags, team: string): Standing {
  const held = observerList(tags, TEAMS_TAG);
  // As the list keeps it: one line, cut to length, the same whatever its case.
  const name = oneLine(team, ITEM_MAX).toLowerCase();
  if (held.some((t) => t.toLowerCase() === name)) return "added";
  return held.length < LIST_MOST ? "open" : "full";
}

/** The schedule with it added, last; the same tags come back when it is there already or there is no room. */
export function withTeam(tags: TaskTags, team: string): TaskTags {
  if (standing(tags, team) !== "open") return tags;
  return withObserverList(tags, TEAMS_TAG, [...observerList(tags, TEAMS_TAG), team]);
}
