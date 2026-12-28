/** What the conversation holds of a settings change a turn asked for (lib/assistant/settings): where its card stands. */
import type { SettingChange } from "@/lib/assistant/settings/catalog";

/** A settings change a turn asked for, by its id: its card stands where it was asked. The change is held apart (`HeldChange`). */
export type SettingEntry = { kind: "setting"; id: string };

export const settingEntries = (changes: SettingChange[]): SettingEntry[] =>
  changes.map((c) => ({ kind: "setting", id: c.id }));
