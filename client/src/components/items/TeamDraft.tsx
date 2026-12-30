/** A team before it is listed: its crest, its name, the league it plays in, its sport and its home. */
import { Shield } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { ListedCard, siteOf } from "@/components/items/ListedCard";
import { LEAGUE_FIELDS } from "@/components/items/sportsLeague";
import { teamOf } from "@/components/items/sportsTeam";
import { useAddressedEvents } from "@/hooks/useAddressedEvents";
import type { ResolvedConcept } from "@/lib/conceptResolution";

export default function TeamDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const team = teamOf(event, resolved.governing);
  // The item says its league by address: what that is called is the league's own item's to say.
  const league = team?.league ?? null;
  const { get, settled } = useAddressedEvents(league ? [league] : []);
  if (!team) return null;
  const called = league && get(league)?.tags.find((t) => t[0] === LEAGUE_FIELDS.name)?.[1];
  const names = [team.commonName, team.knownAs].filter(Boolean).join(", ");
  return (
    <ListedCard
      event={event}
      as="team-draft"
      Icon={Shield}
      image={team.image}
      alt={`Crest of ${team.name}`}
      logo
      title={team.name}
      by={called || (league && settled ? "Its league is on Sports Leagues" : null)}
      facts={[team.sport, team.venue, team.city, team.country]}
      about={team.description}
      also={names && `Also known as ${names}`}
      links={team.website ? [{ to: team.website, says: siteOf(team.website) }] : []}
    />
  );
}
