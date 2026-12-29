/**
 * What the chat shows of an event or a poll it drafted (lib/assistant/making): as it will look, every
 * part of it changed by hand at Edit, and what still stands in the way of publishing it. Nothing is
 * published until the person presses Publish.
 */
import { useState } from "react";
import { Globe, Loader2, PenLine } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { Voiced } from "@/components/items/assistant/Voiced";
import { EventDateTile } from "@/components/share/EventDateTile";
import { MadeFields, MadeLook, madeSeen } from "@/components/share/MadeParts";
import { PollCard } from "@/components/share/PollCard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { MadeDraft } from "@/lib/assistant";
import { problemWith, type MadeWords } from "@/lib/making";
import { formatEventDate, parseCalendarEvent, timeThere } from "@/lib/calendarEvent";
import { POLL_KIND } from "@/lib/polls";

/** One that is out: a poll as it is voted on, an event with when and where it is. */
export function PublishedMade({ event }: { event: NostrEvent }) {
  if (event.kind === POLL_KIND)
    return (
      <>
        <p className="whitespace-pre-wrap break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
          {event.content}
        </p>
        <PollCard event={event} />
      </>
    );
  const { title, startSec, isDateOnly, location } = parseCalendarEvent(event);
  const there = isDateOnly ? null : timeThere(startSec, event.tags.find((t) => t[0] === "start_tzid")?.[1]);
  return (
    <div className="flex items-center gap-3">
      <EventDateTile startSec={startSec} />
      <div className="min-w-0 flex-1">
        <p className="break-words text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">{title}</p>
        <p className="mt-0.5 break-words text-sm text-slate-600 dark:text-slate-300">
          {formatEventDate(startSec, isDateOnly)}
        </p>
        {there && <p className="text-xs text-slate-500 dark:text-slate-400">{there}</p>}
        {location && <p className="mt-0.5 break-words text-sm text-slate-600 dark:text-slate-300">{location}</p>}
      </div>
    </div>
  );
}

export function MadeCard({
  draft,
  publishing,
  onPublish,
  onDiscard,
  onChange,
  onCreate,
}: {
  draft: MadeDraft;
  /** What is being signed in the conversation, by its key. */
  publishing: string | null;
  onPublish: () => void;
  onDiscard: () => void;
  onChange: (change: Partial<MadeWords>) => void;
  /** Moves it to the Create page: none, where there is no such page. */
  onCreate?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const { makes } = draft;
  const going = publishing === draft.key;
  const typing = editing && !going;
  const why = problemWith(draft, Date.now() / 1000);
  return (
    <Card className="overflow-hidden rounded-2xl" data-draft={draft.key} data-testid="assistant-made-draft">
      <p className="px-3.5 pt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
        {makes.what === "event" ? "Event" : "Poll"}, not published yet
      </p>
      <div className="px-3.5 py-3">
        {typing ? <MadeFields words={draft} onChange={onChange} /> : <MadeLook words={draft} />}
      </div>
      <div className="border-t border-border px-3.5 py-2.5">
        <Voiced by={draft} />
        <p className="flex items-start gap-1.5 py-1 text-xs text-slate-600 dark:text-slate-300">
          <Globe className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>Public, under your name. {madeSeen(makes)}</span>
        </p>
        {onCreate && (
          <button
            type="button"
            onClick={onCreate}
            disabled={publishing !== null}
            className="flex min-h-8 items-center gap-1.5 text-xs font-medium text-brand-link hover:underline disabled:opacity-50"
          >
            <PenLine className="h-3.5 w-3.5" aria-hidden /> Open in Create
          </button>
        )}
        {why && (
          <p role="status" className="py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
            {why}
          </p>
        )}
        <div className="mt-1.5 flex items-center gap-2">
          <Button
            size="sm"
            onClick={onPublish}
            disabled={!!why || publishing !== null}
            data-testid="assistant-made-publish"
          >
            {going ? (
              <>
                <Loader2 className="animate-spin" /> Publishing…
              </>
            ) : (
              "Publish"
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEditing(!editing)}
            disabled={going}
            data-testid="assistant-made-edit"
          >
            {editing ? "Done" : "Edit"}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-slate-600 dark:text-slate-300"
            onClick={onDiscard}
            disabled={publishing !== null}
            data-testid="assistant-made-discard"
          >
            Discard
          </Button>
        </div>
      </div>
    </Card>
  );
}
