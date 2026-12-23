/** What the conversation holds of an account check (lib/assistant/health). It is kept as it was found, with when. */
import type { HealthRead } from "@/lib/accountHealth";

export type HealthEntry = { kind: "health"; read: HealthRead };

export const healthEntries = (read: HealthRead | null): HealthEntry[] => (read ? [{ kind: "health", read }] : []);
