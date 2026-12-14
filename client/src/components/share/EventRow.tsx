import { Link } from "wouter";
import { relativeEventTime } from "@/lib/calendarEvent";
import { EventDateTile } from "@/components/share/EventDateTile";
import eventDefault from "@/assets/event-default.webp";
import { linkHref } from "@/lib/safeHref";

interface EventRowItem {
  id: string;
  title: string;
  start: number;
  location?: string;
  image?: string;
}

/**
 * A calendar-style event row for the public page: a date tile (month over day,
 * brand-tinted upcoming / grey past) leads, then title + relative time +
 * location, with an optional cover thumbnail. Reads instantly as an "event"
 * (Google Calendar / LinkedIn) and works without an image.
 */
export function EventRow({ event, href, past = false }: { event: EventRowItem; href: string; past?: boolean }) {
  const to = linkHref(href);
  const className = `flex items-center gap-3 rounded-xl border bg-white p-2.5 transition-all dark:bg-slate-900 ${past ? "border-slate-200 opacity-75 hover:opacity-100 dark:border-slate-800" : "border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700"}`;
  const body = (
    <>
      <EventDateTile startSec={event.start} past={past} />
      <img
        src={event.image || eventDefault}
        alt=""
        loading="lazy"
        onError={(e) => {
          if (!e.currentTarget.src.includes("event-default")) e.currentTarget.src = eventDefault;
        }}
        className="h-12 w-12 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{event.title}</p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {relativeEventTime(event.start)}
          {event.location ? ` · ${event.location}` : ""}
        </p>
      </div>
    </>
  );
  return to ? (
    <Link href={to} className={className} data-testid="share-event-row">
      {body}
    </Link>
  ) : (
    <div className={className} data-testid="share-event-row">
      {body}
    </div>
  );
}
