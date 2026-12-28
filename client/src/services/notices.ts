/** Fetches what names the reader, and says when to look again. */
import { NOTICE_KINDS } from "@/lib/notices";
import { inboxRelays } from "@/lib/relayRouting";
import { CONTENT_RELAYS } from "@/lib/relays";
import { fetchEventsByFilter } from "@/services/nostr";

/** How many a list starts with, and each "Show older" adds. */
export const NOTICES_PAGE = 150;
const EVERY_MS = 60_000;

/** Where others send what they say to the reader, and where Brainstorm sends its own. */
export async function fetchNotices(me: string, window: { since?: number; until?: number } = {}) {
  const relays = await inboxRelays([me], CONTENT_RELAYS);
  return fetchEventsByFilter({ kinds: NOTICE_KINDS, "#p": [me], limit: NOTICES_PAGE, ...window }, relays, 8000);
}

/**
 * Calls `look` every minute while someone could be told: while the page is showing, or where
 * `hidden()` says the device shows them. Back after a while away, it looks at once.
 */
export function eachMinute(look: () => void, hidden: () => boolean): () => void {
  const due = () => {
    if (document.visibilityState === "visible" || hidden()) look();
  };
  const timer = setInterval(due, EVERY_MS);
  document.addEventListener("visibilitychange", due);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", due);
  };
}
