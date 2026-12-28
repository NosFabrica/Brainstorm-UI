/** What the conversation holds of a turn's work on relays (lib/assistant/relays). */
import type { LabAction } from "@/services/assistant/relayLab";

/** What a turn did on relays itself (services/assistant/relayLab), in the order done: shown, so it's seen. */
export type RelaysEntry = { kind: "relays"; actions: LabAction[] };

export const relayEntries = (actions: LabAction[]): RelaysEntry[] =>
  actions.length ? [{ kind: "relays", actions }] : [];
