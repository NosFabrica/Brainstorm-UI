/**
 * Saving something for later, for the reader alone: a bookmark under a post and on a card, filled
 * once it is saved; pressed again, it is taken back. Also as a row of a … menu. Nothing where the
 * thing can't be saved (lib/saves `canSave`).
 */
import { Bookmark } from "lucide-react";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { FEATURES } from "@/config/featureFlags";
import { useSave } from "@/hooks/useSave";
import type { MinimalEvent } from "@/lib/noteRefs";
import { canSave } from "@/lib/saves";
import { cn } from "@/lib/utils";

type Props = {
  event: MinimalEvent;
  /** What it is, for whoever hears the button rather than sees it: "Ana's post". */
  of: string;
  /** Beside a page's own large buttons, rather than among small icons. */
  large?: boolean;
  className?: string;
};

export function SaveButton(props: Props) {
  return FEATURES.saves && canSave(props.event) ? <Button {...props} /> : null;
}

function Button({ event, of, large = false, className }: Props) {
  const { saved, busy, toggle } = useSave(event);
  return (
    <button
      type="button"
      onClick={(e) => {
        // A card opens its page on a press anywhere in it.
        e.stopPropagation();
        toggle();
      }}
      aria-pressed={saved}
      aria-busy={busy}
      aria-label={`Save ${of}`}
      title={saved ? "Saved" : "Save for later"}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40",
        large
          ? "h-11 w-11 border border-slate-200 bg-white hover:border-brand-primary/50 dark:border-slate-700 dark:bg-slate-900"
          : "h-9 w-9 hover:bg-brand-primary/10",
        saved ? "text-brand-link" : "text-slate-500 hover:text-brand-link dark:text-slate-400",
        className,
      )}
      data-testid="save"
    >
      <Bookmark className={cn("h-4 w-4", saved && "fill-current", busy && "motion-safe:animate-pulse")} aria-hidden />
    </button>
  );
}

export function SaveMenuItem({ event }: { event: MinimalEvent }) {
  return FEATURES.saves && canSave(event) ? <MenuItem event={event} /> : null;
}

function MenuItem({ event }: { event: MinimalEvent }) {
  const { saved, toggle } = useSave(event);
  return (
    <DropdownMenuItem className="gap-2" onSelect={toggle} data-testid="menu-save">
      <Bookmark className={cn("h-4 w-4", saved && "fill-current")} aria-hidden />
      {saved ? "Remove from saved" : "Save"}
    </DropdownMenuItem>
  );
}
