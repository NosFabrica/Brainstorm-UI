/**
 * What tier three adds to a list's own page (hooks/useListPageAddOn): the
 * way in to adding by asking (AddByAsking), which opens the Brainstorm
 * Assistant. Light on purpose, since the app's root reaches it through
 * TierThreeProvider: AddByAsking brings the Assistant's lookups with it, so
 * it loads when a list's page is drawn (buildChecks/bundleBudget LAZY_ONLY).
 */
import { Suspense } from "react";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { lazyWithReload } from "@/lib/lazyWithReload";

const AddByAsking = lazyWithReload(() =>
  import("@/components/items/AddByAsking").then((m) => ({ default: m.AddByAsking })),
);

export function ListAddOn({ header }: { header: HeaderEvent }) {
  return (
    <Suspense fallback={null}>
      <AddByAsking header={header} />
    </Suspense>
  );
}
