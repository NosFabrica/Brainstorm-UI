/** A competition before it is listed: its logo, its name, its sport and where it is held, and its site. */
import { Trophy } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { ListedCard, siteOf } from "@/components/items/ListedCard";
import { leagueOf } from "@/components/items/sportsLeague";
import type { ResolvedConcept } from "@/lib/conceptResolution";

export default function LeagueDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const league = leagueOf(event, resolved.governing);
  if (!league) return null;
  return (
    <ListedCard
      event={event}
      as="league-draft"
      Icon={Trophy}
      image={league.image}
      alt={`Logo of ${league.name}`}
      logo
      title={league.name}
      facts={[league.sport, league.format, league.country]}
      about={league.description}
      also={league.knownAs && `Also known as ${league.knownAs}`}
      links={league.website ? [{ to: league.website, says: siteOf(league.website) }] : []}
    />
  );
}
