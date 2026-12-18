/**
 * What tier three adds to a list's own page (hooks/useListPageAddOn): the
 * way in to adding by asking (AddByAsking), which opens the Brainstorm
 * Assistant. Light on purpose, since the app's root reaches it through
 * TierThreeProvider.
 */
import { AddByAsking } from "@/components/items/AddByAsking";
import type { HeaderEvent } from "@/lib/conceptResolution";

export function ListAddOn({ header }: { header: HeaderEvent }) {
  return <AddByAsking header={header} />;
}
