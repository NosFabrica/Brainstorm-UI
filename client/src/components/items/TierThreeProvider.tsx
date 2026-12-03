/**
 * Tier three's reading of its concepts' items among many (ADR 0007), handed
 * to tier two through the override it leaves open (useItemView
 * PresentationOverrideContext): a GitHub account's handle and avatar, a
 * book's cover, title and author, on every card, row and tile — and the
 * kinds with a look of their own in search (hooks/useListKinds), and what a
 * list's own page offers under the list (hooks/useListPageAddOn), and what
 * a search that found nothing offers (hooks/useSearchEmptyAddOn), and the
 * Brainstorm Assistant on every page (assistant/AssistantProvider). Mounted
 * once, at the app's root. Without it, every item reads as its header's
 * hints say, and search has no kinds.
 *
 * It sits in the entry chunk, so it reaches only light modules: the views'
 * pages and the kinds' search UI load when first drawn (itemViews, listKinds).
 */
import type { ReactNode } from "react";
import { PresentationOverrideContext } from "@/hooks/useItemView";
import { ListKindsContext } from "@/hooks/useListKinds";
import { ListPageAddOnContext } from "@/hooks/useListPageAddOn";
import { SearchEmptyAddOnContext } from "@/hooks/useSearchEmptyAddOn";
import { tierThreePresentation } from "@/components/items/itemViews";
import { AddWithAssistant } from "@/components/items/AddWithAssistant";
import { AssistantProvider } from "@/components/items/assistant/AssistantProvider";
import { ListAddOn } from "@/components/items/listAddOn";
import { LIST_KINDS } from "@/components/items/listKinds";

export function TierThreeProvider({ children }: { children: ReactNode }) {
  return (
    <PresentationOverrideContext.Provider value={tierThreePresentation}>
      <ListKindsContext.Provider value={LIST_KINDS}>
        <ListPageAddOnContext.Provider value={ListAddOn}>
          <SearchEmptyAddOnContext.Provider value={AddWithAssistant}>
            <AssistantProvider>{children}</AssistantProvider>
          </SearchEmptyAddOnContext.Provider>
        </ListPageAddOnContext.Provider>
      </ListKindsContext.Provider>
    </PresentationOverrideContext.Provider>
  );
}
