/**
 * What tier three adds to a list's own page (hooks/useListPageAddOn): adding
 * to the list by asking (AddByAsking). Light on purpose, since the app's root
 * reaches it through TierThreeProvider: the panel itself loads when an admin
 * opens a list's page, and for nobody else.
 */
import { Suspense } from "react";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { lazyWithReload } from "@/lib/lazyWithReload";

const AddByAsking = lazyWithReload(() =>
  import("@/components/items/AddByAsking").then((m) => ({ default: m.AddByAsking })),
);

/**
 * A development build's way to see the panel without an admin's session, which
 * a preview has none of: `localStorage.brainstorm_add_by_asking_demo = "1"`.
 * It shows the panel and no more: publishing still needs an account to sign.
 */
export function addByAskingDemo(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return localStorage.getItem("brainstorm_add_by_asking_demo") === "1";
  } catch {
    return false;
  }
}

export function ListAddOn({ header }: { header: HeaderEvent }) {
  const me = useActiveAccountDisplay();
  if (me?.isAdmin !== true && !addByAskingDemo()) return null;
  return (
    <Suspense fallback={null}>
      <AddByAsking header={header} />
    </Suspense>
  );
}
