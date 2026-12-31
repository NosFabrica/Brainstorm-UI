/** A news outlet before it is listed: its logo, its name, what kind it is and where from, and its site. */
import { Newspaper } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { ListedCard, siteOf } from "@/components/items/ListedCard";
import { outletOf } from "@/components/items/outlet";
import type { ResolvedConcept } from "@/lib/conceptResolution";

export default function OutletDraft({ event, resolved }: { event: NostrEvent; resolved: ResolvedConcept }) {
  const outlet = outletOf(event, resolved.governing);
  if (!outlet) return null;
  return (
    <ListedCard
      event={event}
      as="outlet-draft"
      Icon={Newspaper}
      image={outlet.image}
      alt={`Logo of ${outlet.name}`}
      logo
      title={outlet.name}
      facts={[outlet.type, outlet.country, outlet.language]}
      about={outlet.description}
      also={outlet.knownAs && `Also known as ${outlet.knownAs}`}
      links={outlet.website ? [{ to: outlet.website, says: siteOf(outlet.website) }] : []}
    />
  );
}
