/**
 * What a person can do about an event found for them, from its card: say they're going or might, take
 * that back, and put it in their calendar. Each press is theirs and is signed as they are: the model
 * can't make it. Its own event, or one begun, has only its page (`children`).
 */
import type { ReactNode } from "react";
import type { NostrEvent } from "nostr-tools";
import { CalendarPlus } from "lucide-react";
import { RsvpButtons } from "@/components/share/RsvpButton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FEATURES } from "@/config/featureFlags";
import { useRsvp } from "@/hooks/useRsvp";
import type { FoundThing } from "@/lib/assistant/find/find";
import { isUpcoming } from "@/lib/calendarEvent";
import { calendarOf } from "@/lib/eventCalendar";

/** The event to answer from its card, or null where only its page is. */
export const goingTo = (thing: FoundThing, me?: string): NostrEvent | null =>
  FEATURES.rsvps && thing.act.do === "go" && thing.event && thing.event.pubkey !== me && isUpcoming(thing.at)
    ? thing.event
    : null;

function CalendarMenu({ event, title }: { event: NostrEvent; title: string }) {
  const to = calendarOf(event);
  const link = (href: string, says: string) => (
    <DropdownMenuItem asChild>
      <a href={href} target="_blank" rel="noopener noreferrer">
        {says}
      </a>
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Add to calendar: ${title}`}
          className="mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-full text-xs font-semibold text-brand-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40"
        >
          <CalendarPlus className="h-3.5 w-3.5" aria-hidden />
          Add to calendar
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48">
        <DropdownMenuItem onSelect={to.save}>Apple Calendar</DropdownMenuItem>
        {link(to.google, "Google Calendar")}
        {link(to.outlook, "Outlook")}
        <DropdownMenuItem onSelect={to.save}>Download .ics file</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function GoingRow({ event, title, menu }: { event: NostrEvent; title: string; menu: ReactNode }) {
  const rsvp = useRsvp(event);
  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <RsvpButtons rsvp={rsvp} size="pill" maybe of={title} />
        {menu}
      </div>
      {rsvp.failed && (
        <p role="alert" className="mt-1.5 text-xs text-red-600 dark:text-red-400">
          That wasn&apos;t sent. Try again.
        </p>
      )}
      {rsvp.said && <CalendarMenu event={event} title={title} />}
    </>
  );
}
