import { useSyncExternalStore } from "react";
import { blockedVersion, shownState, subscribeBlocked } from "@/lib/blockedAccounts";

/**
 * Whether an account may be shown: true, false, or undefined while the server is
 * being asked. Every answer announces itself, so the wait ends in a render.
 */
export function useShowable(pubkey: string | null | undefined): boolean | undefined {
  useSyncExternalStore(subscribeBlocked, blockedVersion, blockedVersion);
  return pubkey ? shownState(pubkey) : true;
}
