/** The person's notifications in the chat: the Notifications page's own rows, answered in place as there. */
import { useMemo, type MouseEvent } from "react";
import { Link } from "wouter";
import { steppingAside } from "@/components/items/assistant/stepAside";
import { NoticeItem } from "@/components/notices/NoticeItem";
import { Card } from "@/components/ui/card";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import type { NoticesEntry } from "./entries";

export function NoticesCard({ entry, onOpen }: { entry: NoticesEntry; onOpen: (e: MouseEvent) => void }) {
  const people = useMemo(() => [...new Set(entry.shown.flatMap((s) => s.row.people))], [entry.shown]);
  const profiles = useLiveProfiles(people);
  if (!entry.shown.length)
    return entry.were ? (
      <p className="pl-8 text-xs text-slate-500 dark:text-slate-400" data-testid="assistant-notices-earlier">
        {entry.were === 1 ? "A notification was" : `${entry.were} notifications were`} shown here.
      </p>
    ) : null;
  return (
    <Card className="overflow-hidden" onClickCapture={steppingAside(onOpen)} data-testid="assistant-notices">
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {entry.shown.map(({ row, about, fresh }) => (
          <NoticeItem key={row.key} row={row} about={about} fresh={fresh} profiles={profiles} />
        ))}
      </ul>
      <Link
        href="/notifications"
        className="block border-t border-slate-100 px-4 py-3 text-sm font-semibold text-brand-link hover:underline dark:border-slate-800"
      >
        All notifications
      </Link>
    </Card>
  );
}
