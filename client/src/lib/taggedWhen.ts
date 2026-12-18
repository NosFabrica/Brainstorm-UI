/**
 * When a thing was tagged, as a tag's page narrows by it: within the past
 * day, week, month or year, counted from the newest tagging that applies the
 * tag to it (services/tags `fetchTagNotes`, `addedAt`). Every tagging has a
 * date, so every tag's page offers this, unlike the fields a tagging header
 * declares (lib/taggingExtras).
 */

const DAY = 24 * 60 * 60;

export const TAGGED_WINDOWS = [
  { key: "day", label: "Past day", seconds: DAY },
  { key: "week", label: "Past week", seconds: 7 * DAY },
  { key: "month", label: "Past month", seconds: 30 * DAY },
  { key: "year", label: "Past year", seconds: 365 * DAY },
] as const;

export type TaggedWindow = (typeof TAGGED_WINDOWS)[number]["key"];

/** Whether a thing was tagged within `window` of `now` (seconds). */
export function taggedWithin(thing: { addedAt: number }, window: TaggedWindow, now: number): boolean {
  const w = TAGGED_WINDOWS.find((x) => x.key === window);
  return !!w && thing.addedAt > 0 && now - thing.addedAt <= w.seconds;
}

/**
 * The windows worth offering for these things, each with how many it keeps:
 * those that keep any, and not the same ones as the narrower window before
 * them. A window that keeps them all still says something ("all this past
 * week"), so it stays; things all tagged over a year ago offer none.
 */
export function taggedWindows(
  things: ReadonlyArray<{ addedAt: number }>,
  now: number,
): { key: TaggedWindow; label: string; count: number }[] {
  const out: { key: TaggedWindow; label: string; count: number }[] = [];
  let previous = 0;
  for (const w of TAGGED_WINDOWS) {
    const count = things.filter((t) => taggedWithin(t, w.key, now)).length;
    if (count > 0 && count !== previous) out.push({ key: w.key, label: w.label, count });
    previous = count;
  }
  return out;
}
