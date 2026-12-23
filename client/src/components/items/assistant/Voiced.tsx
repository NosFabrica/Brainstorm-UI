/** Said on a draft's card where the model had the person's own posts or articles to write it by (lib/assistant/writing/voice). */
import { PenLine } from "lucide-react";

export function Voiced({ by }: { by: { voiced?: boolean } }) {
  if (!by.voiced) return null;
  return (
    <p
      className="flex items-center gap-1.5 py-1 text-xs text-slate-600 dark:text-slate-300"
      data-testid="assistant-voiced"
    >
      <PenLine className="h-3.5 w-3.5 shrink-0" aria-hidden />
      From what you said and how you write
    </p>
  );
}
