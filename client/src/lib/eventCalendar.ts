/** An event on Nostr as a calendar takes it: links that open one with it filled in, and a file. */
import { parseCalendarEvent } from "@/lib/calendarEvent";
import { googleCalendarUrl, outlookCalendarUrl } from "@/lib/calendarLinks";
import { buildIcs, downloadIcs, icsFileName } from "@/lib/ics";
import type { MinimalEvent } from "@/lib/noteRefs";
import { publicOrigin } from "@/lib/publicOrigin";
import { eventPath } from "@/lib/shareId";

/** Where Event Index serves each event's iCalendar record (issue #243). */
export const EVENT_INDEX_API_HOST = "api.eventindex.space";

/**
 * The event's own iCalendar record, when one of its `r` links (NIP-52: links to
 * web pages, documents…) is a `.ics` on Event Index's API, which links each
 * event's record so. It carries the organizer's time zone, description and UID,
 * so a reader who follows the calendar elsewhere doesn't get the event twice.
 * Only that host: Add to calendar opens the file in a new tab, and an `r` is
 * whatever the event's author wrote, so any other `.ics` is not taken for the
 * event's record (the file built on the device stands instead).
 */
export function icsRecordOf(event: { tags: string[][] }): string | null {
  for (const t of event.tags) {
    if (t[0] !== "r" || !t[1]) continue;
    try {
      const u = new URL(t[1].trim());
      if (u.protocol === "https:" && u.host === EVENT_INDEX_API_HOST && /\.ics$/i.test(u.pathname)) return u.toString();
    } catch {
      /* not a link */
    }
  }
  return null;
}

export interface CalendarOf {
  google: string;
  outlook: string;
  /** Hands over the event's own record when it links one; else a file made here. */
  save: () => void;
}

export function calendarOf(event: MinimalEvent): CalendarOf {
  const { title, startSec, endSec, isDateOnly, location, summary } = parseCalendarEvent(event);
  const d = event.tags.find((t) => t[0] === "d")?.[1] ?? "";
  const input = {
    uid: `${event.kind}:${event.pubkey}:${d}@brainstorm`,
    title,
    startSec,
    endSec,
    isDateOnly,
    location,
    description: summary,
    url: `${publicOrigin()}${eventPath(event)}`,
  };
  const record = icsRecordOf(event);
  return {
    google: googleCalendarUrl(input),
    outlook: outlookCalendarUrl(input),
    save: () => {
      if (record) window.open(record, "_blank", "noopener");
      else downloadIcs(icsFileName(title), buildIcs(input));
    },
  };
}
