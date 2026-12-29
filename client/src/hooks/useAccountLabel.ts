import { useCallback, useEffect, useSyncExternalStore } from "react";
import { lookupLabel, settledLabel, subscribeLabels, type AccountLabel } from "@/services/accountLabels";

/** What readers are told this account is, or null: nothing to tell, or not known yet. */
export function useAccountLabel(pubkey: string | null | undefined): AccountLabel | null {
  const snapshot = useCallback(() => (pubkey ? settledLabel(pubkey) : null), [pubkey]);
  const label = useSyncExternalStore(subscribeLabels, snapshot, snapshot);
  useEffect(() => {
    if (pubkey) lookupLabel(pubkey);
  }, [pubkey]);
  return label;
}
