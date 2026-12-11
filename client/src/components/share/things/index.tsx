/**
 * The event page for the kinds lib/thing reads — one hero per kind (the event
 * itself, inside the page's card) and the sections under it (what the network
 * holds around it). EventScreen asks `hasThingPage` and renders both.
 */
import { Suspense, lazy } from "react";
import { describeThing } from "@/lib/thing";
import type { PageEvent } from "./shared";
import { CommunityHero, CommunitySections } from "./CommunityPage";
import { FundraiserHero, FundraiserSections } from "./FundraiserPage";
import { ReviewHero, ReviewSections } from "./ReviewPage";
import { BallotHero, MarketHero, MarketSections } from "./MarketPage";
import { ShopPlaceHero, ShopPlaceSections } from "./ShopPlacePage";
import { AppThingHero, AppThingSections } from "./AppThingPage";
import {
  BadgeHero,
  BadgeSections,
  CalendarHero,
  CalendarSections,
  EmojiPackHero,
  EmojiPackSections,
  PlaylistHero,
  PlaylistSections,
} from "./CollectionPages";
import { LearningHero, LearningSections, TorrentHero, TorrentSections } from "./ResourcePages";
import {
  ProductCollectionHero,
  ProductCollectionSections,
  ProductReviewHero,
  ShippingOptionHero,
} from "./MarketplacePages";

// Plain `lazy`, as the card is (components/search/LazyOpenFumesCard): an event page loads the
// OpenFumes hero — its map, the city list it names places with, its icons — only for an OpenFumes record.
const OpenFumesHero = lazy(() => import("./OpenFumesPage").then((m) => ({ default: m.OpenFumesHero })));

export function hasThingPage(event: PageEvent): boolean {
  return describeThing(event) !== null;
}

export function ThingHero({ event }: { event: PageEvent }) {
  const thing = describeThing(event);
  if (!thing) return null;
  const d = thing.detail;
  switch (d.type) {
    case "community":
      return <CommunityHero thing={thing} detail={d} />;
    case "fundraiser":
      return <FundraiserHero event={event} thing={thing} detail={d} />;
    case "review":
      // An Open Markets product review: the product itself, and its thumb.
      if (d.subject === "product") return <ProductReviewHero thing={thing} detail={d} />;
      return <ReviewHero event={event} thing={thing} detail={d} />;
    case "market":
      return <MarketHero event={event} thing={thing} detail={d} />;
    case "ballot":
      return <BallotHero thing={thing} detail={d} />;
    case "shop":
      return <ShopPlaceHero event={event} thing={thing} detail={d} />;
    case "productCollection":
      return <ProductCollectionHero event={event} thing={thing} detail={d} />;
    case "shippingOption":
      return <ShippingOptionHero thing={thing} detail={d} />;
    case "app":
      return <AppThingHero event={event} thing={thing} detail={d} />;
    case "calendar":
      return <CalendarHero thing={thing} detail={d} />;
    case "badge":
      return <BadgeHero thing={thing} />;
    case "emoji":
      return <EmojiPackHero thing={thing} detail={d} />;
    case "playlist":
      return <PlaylistHero thing={thing} detail={d} />;
    case "learning":
      return <LearningHero event={event} thing={thing} detail={d} />;
    case "torrent":
      return <TorrentHero thing={thing} detail={d} />;
    case "openfumes":
      return (
        <Suspense fallback={<div className="min-h-[12rem]" aria-hidden="true" data-testid="thing-page-loading" />}>
          <OpenFumesHero event={event} thing={thing} />
        </Suspense>
      );
  }
}

export function ThingSections({ event }: { event: PageEvent }) {
  const thing = describeThing(event);
  if (!thing) return null;
  const d = thing.detail;
  switch (d.type) {
    case "community":
      return <CommunitySections event={event} detail={d} />;
    case "fundraiser":
      return <FundraiserSections event={event} detail={d} />;
    case "review":
      return <ReviewSections event={event} detail={d} />;
    case "market":
      return <MarketSections event={event} detail={d} />;
    case "ballot":
      return null;
    case "shop":
      return <ShopPlaceSections event={event} detail={d} />;
    case "productCollection":
      return <ProductCollectionSections event={event} detail={d} />;
    case "shippingOption":
      return null;
    case "app":
      return <AppThingSections event={event} detail={d} />;
    case "calendar":
      return <CalendarSections event={event} />;
    case "badge":
      return <BadgeSections event={event} />;
    case "emoji":
      return <EmojiPackSections event={event} />;
    case "playlist":
      return <PlaylistSections event={event} detail={d} />;
    case "learning":
      return <LearningSections event={event} />;
    case "torrent":
      return <TorrentSections detail={d} />;
    // Its scorer's relay is where the rest is; the search relay holds none of it.
    case "openfumes":
      return null;
  }
}
