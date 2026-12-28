// NIP-52 calendar events (kind 31922 date-based / 31923 time-based), and Event
// Index's list items (kind 39999 under its Events list, config/events), which
// copy NIP-52's field names: parsing and display formatting. Going to a NIP-52
// event is an RSVP (services/rsvp); an item only links out to its RSVP page.

import type { MinimalEvent } from "@/lib/noteRefs";

/** A list item: the kind Event Index's Events list holds (config/events). */
export const EVENT_ITEM_KIND = 39999;

export interface CalendarEvent {
  title: string;
  startSec: number;
  endSec: number;
  isDateOnly: boolean; // kind 31922, or an item whose start is a date, has no time component
  location?: string;
  /** A list item's organizer, as text — the feed's calendar name, never a nostr name. */
  organizer?: string;
  /**
   * Called off, in the host's own words: a title that starts "Cancelled:", or a
   * `status` of `cancelled`. Event Index marks a cancelled event both ways. NIP-52
   * defines no status for a calendar event (a host that withdraws one deletes it,
   * NIP-09): `status: cancelled` is Event Index's convention, proposed for NIP-52
   * (issue #243), and no other value of it is read. A list item's `status` field is
   * its list's, and reads the same.
   */
  cancelled: boolean;
  image?: string;
  summary?: string;
  recordingUrl?: string; // a recording/replay link for past events, when present
}

const toSec = (raw?: string): number => {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) {
    const n = Number(raw);
    return n >= 1e12 ? Math.floor(n / 1000) : n; // tolerate millisecond timestamps
  }
  const ms = new Date(`${raw}T00:00:00`).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
};

/** A link a card may hand a reader: a web address, never `javascript:` or `data:` from someone's tags. */
const webUrl = (raw: string | undefined): string | undefined => {
  const v = raw?.trim();
  return v && /^https?:\/\//i.test(v) ? v : undefined;
};

export function parseCalendarEvent(ev: MinimalEvent): CalendarEvent {
  const tag = (k: string) => ev.tags.find((t) => t[0] === k)?.[1];
  const recordingUrl =
    webUrl(tag("recording")) ||
    webUrl(tag("streaming")) ||
    (ev.content || "").match(/https?:\/\/\S+\.(mp4|webm|m3u8|mov|youtube\.com\/\S+|youtu\.be\/\S+)/i)?.[0] ||
    undefined;
  const rawTitle = tag("title") || tag("name") || "Event";
  const saidCancelled = /^cancell?ed:\s*/i.test(rawTitle);
  const start = tag("start");
  return {
    title: saidCancelled ? rawTitle.replace(/^cancell?ed:\s*/i, "") : rawTitle,
    startSec: toSec(start),
    endSec: toSec(tag("end")),
    isDateOnly: ev.kind === 31922 || (ev.kind === EVENT_ITEM_KIND && /^\d{4}-\d{2}-\d{2}$/.test(start ?? "")),
    location: tag("location"),
    organizer: tag("organizer")?.trim() || undefined,
    // `status: cancelled`: Event Index's convention, not NIP-52's (see `cancelled` above).
    cancelled: saidCancelled || tag("status")?.trim().toLowerCase() === "cancelled",
    image: tag("image"),
    summary: (tag("summary") || ev.content || "").trim() || undefined,
    recordingUrl,
  };
}

/** "Sat, Jun 29, 2026 · 7:00 PM" (date-only events omit the time). */
export function formatEventDate(startSec: number, isDateOnly: boolean): string {
  if (!startSec) return "";
  const d = new Date(startSec * 1000);
  const datePart = d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  if (isDateOnly) return datePart;
  return `${datePart} · ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

/** An event's start on the clock of the zone it is in, "Fri, Jan 1, 8:00 PM in Lisbon": null where that reads as it does here, or it names no zone. */
export function timeThere(startSec: number, zone: string | undefined): string | null {
  if (!startSec || !zone) return null;
  const say = (timeZone?: string) =>
    new Date(startSec * 1000).toLocaleString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone,
    });
  try {
    const there = say(zone);
    return there === say() ? null : `${there} in ${zone.split("/").at(-1)!.replace(/_/g, " ")}`;
  } catch {
    return null;
  }
}

export const isUpcoming = (startSec: number): boolean => startSec >= Math.floor(Date.now() / 1000);

/** When the event is over: its `end`, else the end of its day for a
 *  date-only event, else its start. An all-day event today is still on. */
export function eventEndSec(e: Pick<CalendarEvent, "startSec" | "endSec" | "isDateOnly">): number {
  if (e.endSec && e.endSec > e.startSec) return e.endSec;
  return e.isDateOnly ? e.startSec + 86_400 : e.startSec;
}

export const isOver = (
  e: Pick<CalendarEvent, "startSec" | "endSec" | "isDateOnly">,
  now: number = Math.floor(Date.now() / 1000),
): boolean => e.startSec > 0 && eventEndSec(e) <= now;

/** A calendar "date tile" — short month + day-of-month (e.g. { month: "JUN", day: "9" }). */
export function eventDateTile(startSec: number): { month: string; day: string } {
  const d = new Date(startSec * 1000);
  return { month: d.toLocaleDateString(undefined, { month: "short" }).toUpperCase(), day: String(d.getDate()) };
}

/** Human relative time: "Today", "Tomorrow", "In 3 days", "2 weeks ago", … */
export function relativeEventTime(startSec: number): string {
  if (!startSec) return "";
  const startDay = new Date(startSec * 1000);
  startDay.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((startDay.getTime() - today.getTime()) / 86_400_000);
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Tomorrow";
  if (dayDiff === -1) return "Yesterday";

  const diff = startSec - Math.floor(Date.now() / 1000); // +future / -past
  const abs = Math.abs(diff);
  const unit = (n: number, u: string) => `${n} ${u}${n === 1 ? "" : "s"}`;
  let phrase: string;
  if (abs < 3600) phrase = unit(Math.max(1, Math.round(abs / 60)), "minute");
  else if (abs < 86_400) phrase = unit(Math.round(abs / 3600), "hour");
  else if (abs < 2_592_000) phrase = unit(Math.round(abs / 86_400), "day");
  else if (abs < 31_536_000) phrase = unit(Math.round(abs / 2_592_000), "month");
  else phrase = unit(Math.round(abs / 31_536_000), "year");
  return diff >= 0 ? `In ${phrase}` : `${phrase} ago`;
}

/** The clock time an event starts — "7:00 PM" — or "All day" for a date-only event. */
export function formatEventTime(startSec: number, isDateOnly: boolean): string {
  if (!startSec) return "";
  if (isDateOnly) return "All day";
  return new Date(startSec * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

const COUNTRY =
  /^(usa|u\.s\.a\.|united states( of america)?|us|uk|united kingdom|england|scotland|wales|canada|germany|deutschland|france|spain|españa|italy|italia|netherlands|nederland|switzerland|schweiz|austria|österreich|australia|mexico|méxico|brazil|brasil|portugal|slovakia|slovensko|czechia|czech republic|česko|poland|polska|ireland|belgium|sweden|norway|denmark|finland|japan|argentina|el salvador|south africa|india|nigeria)$/i;
const STREET =
  /^\d|\b(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|way|hwy|highway|pl|place|sq|square)\.?$/i;

/**
 * The venue and the town, the way Luma names a place — not the postal
 * address. "235 Robert Parker Coffin Road, Long Grove, IL, USA" → "Long
 * Grove, IL"; "Juniata Brewing Company, 1102 Susquehanna Ave, Huntingdon, PA
 * 16652" → "Juniata Brewing Company, Huntingdon". Streets, postcodes and
 * countries go; what is left is the venue (when there is more after it) and
 * the town.
 */
export function shortPlace(location: string | undefined | null): string {
  if (!location) return "";
  const parts: string[] = [];
  for (const raw of location.split(/,\s*/)) {
    const part = raw
      .trim()
      .replace(/\s+\d{4,}(?:-\d+)?$/, "")
      .trim(); // "PA 16652" → "PA"
    if (!part || /^\d+$/.test(part) || COUNTRY.test(part) || STREET.test(part)) continue;
    if (parts[parts.length - 1]?.toLowerCase() === part.toLowerCase()) continue;
    parts.push(part);
  }
  if (parts.length === 0) return location.split(/,\s*/)[0]?.trim() ?? location;
  if (parts.length >= 3) return `${parts[0]}, ${parts[1]}`;
  return parts.join(", ");
}
