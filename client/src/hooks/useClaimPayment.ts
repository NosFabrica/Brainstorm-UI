/**
 * Whether an OpenFumes bounty claim (kind 1576) was paid. The spec: a claim is
 * paid when a zap receipt (kind 9735) references it (`#e` = the claim's id),
 * and counts as unpaid once 14 days pass without one. The receipts come from
 * the store (ADR 0005), asked of the search relay with every other claim on
 * screen in one request (services/search fetchZapReceiptsBatched).
 */
import { useMemo } from "react";
import { fetchZapReceiptsBatched } from "@/services/search/zapReceipts";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { claimStatus } from "@/lib/openfumesRecord";

/**
 * "paid" once a receipt is held; "unpaid" only when the ask came back complete
 * with none and the 14 days are over; null otherwise — not yet due, still
 * asking, or not known. `ask: false` reads the store alone (a card inside a
 * quote): it can say paid, never unpaid.
 */
export function useClaimPayment(
  claimId: string,
  createdAt: number | null,
  { ask = true }: { ask?: boolean } = {},
): "paid" | "unpaid" | null {
  const filters = useMemo(() => [{ kinds: [9735], "#e": [claimId] }], [claimId]);
  const asked = useStoreEvents(ask ? `claim-receipts:${claimId}` : null, filters, () =>
    fetchZapReceiptsBatched([claimId]),
  );
  const answer = asked.answer as { complete?: boolean } | undefined;
  const complete = ask && asked.settled && answer?.complete === true;
  return claimStatus(createdAt, { found: asked.events.length > 0, complete }, Math.floor(Date.now() / 1000));
}
