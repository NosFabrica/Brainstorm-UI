/**
 * Keeping a search on the dashboard (lib/savedSearches), from where it was run: the Search page's
 * toolbar, and a search the chat ran. Pressed again, it is taken off. Nothing where there is no search
 * to keep (`keptOf`): no words, or people.
 */
import { useMemo } from "react";
import { Bookmark } from "lucide-react";
import { FEATURES } from "@/config/featureFlags";
import { useSaveSearch } from "@/hooks/useSavedSearches";
import { keptOf, type SearchWords } from "@/lib/savedSearches";
import { cn } from "@/lib/utils";

type Look = {
  /** Among a toolbar's small marks: the bookmark alone, with a word beside it where there is room. */
  bare?: boolean;
  className?: string;
};

export function SaveSearch({ query, tab, ...look }: { query: string; tab: string } & Look) {
  const search = useMemo(() => keptOf(query, tab), [query, tab]);
  return FEATURES.savedSearches && search ? <Button search={search} {...look} /> : null;
}

function Button({ search, bare = false, className }: { search: SearchWords } & Look) {
  const { saved, busy, toggle } = useSaveSearch(search);
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={saved}
      aria-busy={busy}
      aria-label="Save this search to your dashboard"
      title={saved ? "On your dashboard" : "Save this search to your dashboard"}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/40",
        bare ? "h-6 w-6 text-xs font-medium lg:w-auto lg:px-1.5" : "font-medium",
        saved
          ? "text-brand-link"
          : bare
            ? "text-slate-400 hover:text-brand-deep dark:text-slate-500 dark:hover:text-white"
            : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100",
        className,
      )}
      data-testid="save-search"
    >
      <Bookmark
        className={cn("h-3.5 w-3.5", saved && "fill-current", busy && "motion-safe:animate-pulse")}
        aria-hidden
      />
      {bare ? <span className="hidden lg:inline">{saved ? "Saved" : "Save"}</span> : saved ? "Saved" : "Save search"}
    </button>
  );
}
