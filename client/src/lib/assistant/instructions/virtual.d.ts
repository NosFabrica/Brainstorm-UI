/** What ./plugin serves (lib/assistant/instructions/plugin.ts). */
declare module "virtual:assistant-instructions" {
  import type { InstructionMeta } from "@/lib/assistant/instructions/format";
  /** Every instruction's front matter. */
  export const INDEX: InstructionMeta[];
  /** The bodies told on every call they apply to (`always`, `offered`), by id. */
  export const BODIES: Record<string, string>;
  /** Per area, a loader of the bodies read when asked about, by id. */
  export const AREAS: Record<string, () => Promise<{ default: Record<string, string> }>>;
}
