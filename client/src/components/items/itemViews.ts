/**
 * Tier three of item rendering (ADR 0007): the community concepts that have a
 * page of their own, and which one an item gets. A view is keyed by the
 * community concept's coordinate (config/dictionary), the last link of the
 * resolved chain, so the reader's copy, their Assistant's and the house's all
 * open the same page. It receives the same view tier two draws from
 * (useItemView) and reads fields only through the governing definition; a
 * view that can't find what it needs there says so, and the item renders the
 * tier-two way.
 *
 * Tier two never imports this. An item's page asks for its view (ItemPage),
 * and a view's reading among many reaches tier two's cards, rows and tiles
 * through the override tier two leaves open (TierThreeProvider). Remove a
 * view here and its items read the tier-two way everywhere.
 *
 * The app's root imports this (through TierThreeProvider), so it holds only
 * the light readings (`applies`, `present`); each page is its own chunk,
 * fetched when an item's page draws it (ItemPage holds the Suspense).
 */
import type { ComponentType } from "react";
import { conceptViewOf, type ConceptViewKey } from "@/config/dictionary";
import type { ReadyItemView } from "@/hooks/useItemView";
import type { ItemEvent } from "@/components/share/DListItemParts";
import { githubAccountOf, githubPresentation } from "@/components/items/githubAccount";
import { placeOf, placePresentation } from "@/components/items/place";
import { teamOf } from "@/components/items/sportsTeam";
import { urlItemOf, urlPresentation } from "@/components/items/urlItem";
import { bookOf, bookPresentation } from "@/lib/books";
import { lazyWithReload } from "@/lib/lazyWithReload";
import type { ConceptDefinition, ResolvedConcept } from "@/lib/conceptResolution";
import type { ItemPresentation } from "@/lib/itemPresentation";

export interface ItemViewProps {
  event: ItemEvent;
  view: ReadyItemView;
}

interface TierThreeView {
  /** Whether the governing definition and this item give the view what it draws. */
  applies: (event: ItemEvent, view: ReadyItemView) => boolean;
  View: ComponentType<ItemViewProps>;
  /**
   * How the item reads where it is one among many — a results card, a popup
   * row, a tile — given how the definition's hints read it. Still the
   * definition's fields; no API is asked here.
   */
  present?: (item: { tags: string[][] }, definition: ConceptDefinition, shown: ItemPresentation) => ItemPresentation;
}

const GitHubAccountView = lazyWithReload(() =>
  import("@/components/items/GitHubAccountView").then((m) => ({ default: m.GitHubAccountView })),
);
const PlaceView = lazyWithReload(() => import("@/components/items/PlaceView").then((m) => ({ default: m.PlaceView })));
const BookView = lazyWithReload(() => import("@/components/items/BookView").then((m) => ({ default: m.BookView })));
const UrlView = lazyWithReload(() => import("@/components/items/UrlView").then((m) => ({ default: m.UrlView })));
const TeamView = lazyWithReload(() => import("@/components/items/TeamView").then((m) => ({ default: m.TeamView })));

// Partial: a view taken out leaves its config key behind, and its items to tier two.
const VIEWS: Partial<Record<ConceptViewKey, TierThreeView>> = {
  "github-account": {
    applies: (event, view) => githubAccountOf(event, view.resolved.governing) !== null,
    View: GitHubAccountView,
    present: githubPresentation,
  },
  place: {
    applies: (event, view) => placeOf(event, view.resolved.governing) !== null,
    View: PlaceView,
    present: placePresentation,
  },
  book: {
    applies: (event, view) => bookOf(event, view.resolved.governing) !== null,
    View: BookView,
    present: bookPresentation,
  },
  url: {
    applies: (event, view) => urlItemOf(event, view.resolved.governing) !== null,
    View: UrlView,
    present: urlPresentation,
  },
  team: {
    applies: (event, view) => teamOf(event, view.resolved.governing) !== null,
    View: TeamView,
  },
};

/** The far end of a resolved chain: the community concept the item's definition is a copy of. */
function communityOf(resolved: ResolvedConcept): string | null {
  return resolved.community?.coordinate ?? resolved.chain[resolved.chain.length - 1] ?? null;
}

/** How the item reads among many: the concept's own way when it has one, else as the hints say. */
export function tierThreePresentation(
  item: { tags: string[][] },
  resolved: ResolvedConcept,
  shown: ItemPresentation,
): ItemPresentation {
  const key = conceptViewOf(communityOf(resolved));
  const present = key ? VIEWS[key]?.present : undefined;
  return present ? present(item, resolved.governing, shown) : shown;
}

/** The community concept an item's definition resolves to: the chain's far end. */
export function communityCoordinateOf(view: ReadyItemView): string | null {
  return communityOf(view.resolved);
}

/** The page this item draws itself with, or null for the tier-two page. */
export function tierThreeFor(event: ItemEvent, view: ReadyItemView): ComponentType<ItemViewProps> | null {
  const key = conceptViewOf(communityCoordinateOf(view));
  const candidate = key ? VIEWS[key] : undefined;
  return candidate?.applies(event, view) ? candidate.View : null;
}
