/**
 * Whether an OpenFumes bounty claim (kind 1576) was paid. The spec: a claim is
 * paid when a zap receipt (kind 9735) references it (`#e` = the claim's id),
 * and counts as unpaid once 14 days pass without one. The receipts come from
 * the store (ADR 0005), asked with every other claim on screen
 * (services/search/zapReceipts): of the inboxes of the reporter it pays and of
 * the claim's author, over the default relays.
 */
import { useMemo } from "react";
import { fetchZapReceiptsBatched } from "@/services/search/zapReceipts";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { claimStatus } from "@/lib/openfumesRecord";

export interface ClaimRef {
  id: string;
  /** The claim's author: the scorer that signed it. */
  pubkey: string;
  /** Who the bounty pays: the zap's recipient. */
  reporter: string | null;
  /** The winning report's time: the 14 days run from it. */
  createdAt: number | null;
}

/**
 * "paid" once a receipt is held; "unpaid" only when the ask came back complete
 * with none and the 14 days are over; null otherwise — not yet due, still
 * asking, or not known. `ask: false` reads the store alone (a card inside a
 * quote): it can say paid, never unpaid.
 */
export function useClaimPayment(
  { id, pubkey, reporter, createdAt }: ClaimRef,
  { ask = true }: { ask?: boolean } = {},
): "paid" | "unpaid" | null {
  const filters = useMemo(() => [{ kinds: [9735], "#e": [id] }], [id]);
  const asked = useStoreEvents(ask ? `claim-receipts:${id}` : null, filters, () =>
    fetchZapReceiptsBatched([{ id, to: reporter ? [reporter, pubkey] : [pubkey] }]),
  );
  const answer = asked.answer as { complete?: boolean } | undefined;
  const complete = ask && asked.settled && answer?.complete === true;
  return claimStatus(createdAt, { found: asked.events.length > 0, complete }, Math.floor(Date.now() / 1000));
}
