/** A news feed before it is listed: whose it is, by its logo and name, what it carries, and its address in full. */
import { Rss } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { ListedCard, siteOf } from "@/components/items/ListedCard";
import { newsFeedOf } from "@/components/items/newsFeed";
import type { ResolvedConcept } from "@/lib/conceptResolution";

export default function NewsFeedDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const feed = newsFeedOf(event, resolved.governing);
  if (!feed) return null;
  return (
    <ListedCard
      event={event}
      as="feed-draft"
      Icon={Rss}
      image={feed.image}
      alt={`Logo of ${feed.outlet ?? feed.title}`}
      logo
      title={feed.title}
      by={feed.outlet !== feed.title ? feed.outlet : null}
      facts={[feed.section, feed.country, feed.language]}
      about={feed.description}
      links={[
        // In full: one outlet's feeds differ only in this.
        { to: feed.feed, says: feed.feed.replace(/^https?:\/\/(?:www\.)?/i, ""), Icon: Rss },
        ...(feed.website ? [{ to: feed.website, says: siteOf(feed.website) }] : []),
      ]}
    />
  );
}
