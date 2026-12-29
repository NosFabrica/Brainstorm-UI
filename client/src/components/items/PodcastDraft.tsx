/** A podcast before it is listed: its cover, its name and whose it is, what it is about, and its feed. */
import { Podcast as PodcastIcon, Rss } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { ListedCard, siteOf } from "@/components/items/ListedCard";
import { podcastOf } from "@/components/items/podcast";
import type { ResolvedConcept } from "@/lib/conceptResolution";

export default function PodcastDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const show = podcastOf(event, resolved.governing);
  if (!show) return null;
  return (
    <ListedCard
      event={event}
      as="podcast-draft"
      Icon={PodcastIcon}
      image={show.image}
      alt={`Cover of ${show.title}`}
      title={show.title}
      by={show.author}
      facts={[show.category, show.language]}
      about={show.description}
      links={[
        { to: show.feed, says: `Feed at ${siteOf(show.feed)}`, Icon: Rss },
        ...(show.website ? [{ to: show.website, says: siteOf(show.website) }] : []),
      ]}
    />
  );
}
