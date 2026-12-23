/** What the conversation holds of the person's notifications (lib/assistant/notices), and how much of it is kept. */
import type { NoticeShown, NoticesRead } from "@/lib/assistant/notices/notices";
import { unsigned } from "@/components/items/assistant/kept";

/** As a turn read them. Only the latest read of a conversation keeps its rows; an earlier one, how many there were. */
export type NoticesEntry = { kind: "notices"; shown: NoticeShown[]; were?: number };

export const noticesEntries = (read: NoticesRead | null): NoticesEntry[] =>
  read?.shown.length ? [{ kind: "notices", shown: read.shown }] : [];

const bare = (s: NoticeShown): NoticeShown => ({
  ...s,
  row: { ...s.row, event: unsigned([s.row.event])[0] },
  ...(s.about && { about: unsigned([s.about])[0] }),
});

export function keepNotices<E extends { kind: string }>(entries: E[]): E[] {
  const last = entries.findLastIndex((e) => e.kind === "notices");
  return entries.map((entry, i): E => {
    if (entry.kind !== "notices") return entry;
    const read = entry as unknown as NoticesEntry;
    const kept: NoticesEntry =
      i === last
        ? { kind: "notices", shown: read.shown.map(bare), ...(read.were && { were: read.were }) }
        : { kind: "notices", shown: [], were: read.were ?? read.shown.length };
    return kept as unknown as E;
  });
}
