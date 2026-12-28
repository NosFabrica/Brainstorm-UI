/** What the conversation's keeping shares across capabilities (./entries). */
import type { NostrEvent } from "nostr-tools";

/** Events as they are kept: less the signatures nothing here checks again. */
export const unsigned = (events: NostrEvent[]): NostrEvent[] => events.map((n) => (n.sig ? { ...n, sig: "" } : n));
