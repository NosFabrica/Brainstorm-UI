/** What the chat shows of a screen it built (lib/assistant/screens): the screen itself, in a card, to use there. */
import type { MouseEvent } from "react";
import { Link } from "wouter";
import { Card } from "@/components/ui/card";
import { ScreenPane } from "@/components/screens/ScreenPane";
import { useKeptScreens } from "@/lib/assistant/screens/kept";
import type { ScreenActs } from "@/components/acts/ScreenActs";
import type { ScreenEntry } from "./entries";

export function ScreenCard({
  me,
  entry,
  onEntry,
  acts,
  last,
  onOpen,
}: {
  me: string;
  entry: ScreenEntry;
  /** Run again from its card: what it shows and is set to now. */
  onEntry: (entry: ScreenEntry) => void;
  /** What was done from its buttons, and how one is pressed. */
  acts: ScreenActs;
  /** Whether no later turn shows the same screen: what was done from it is drawn there. */
  last: boolean;
  onOpen: (e: MouseEvent) => void;
}) {
  const kept = useKeptScreens(me).some((s) => s.id === entry.screen.id);
  return (
    <Card className="space-y-3 p-3" data-testid="assistant-screen">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 text-base font-semibold text-slate-900 dark:text-slate-100">{entry.screen.title}</h3>
        {kept && (
          <Link
            href={`/screens/${entry.screen.id}`}
            onClick={onOpen}
            className="shrink-0 text-xs text-brand-link hover:underline"
          >
            Open full size
          </Link>
        )}
      </div>
      <ScreenPane
        me={me}
        screen={entry.screen}
        run={entry.run}
        onRan={(run, values) => onEntry({ ...entry, screen: { ...entry.screen, values }, run })}
        acts={acts}
        settled={last}
        onOpen={onOpen}
      />
    </Card>
  );
}
