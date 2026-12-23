/** What the conversation holds of a Nostr event a turn proposed (lib/assistant/events): where its card stands. */
import type { EventProposal } from "@/lib/assistant/events/propose";

/** An event proposed, by its id. The event itself is held apart (`HeldEvent`). */
export type EventEntry = { kind: "event"; id: string };

export const eventEntries = (events: EventProposal[]): EventEntry[] => events.map((e) => ({ kind: "event", id: e.id }));
