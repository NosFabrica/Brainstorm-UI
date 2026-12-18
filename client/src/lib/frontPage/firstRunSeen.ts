import { accountKey } from "@/lib/accountStorage";

const key = (pubkey: string) => accountKey("frontPage:firstRun", pubkey);

/** Whether this account has been through, or chosen to leave, the first-run questions on this device. */
export function firstRunSeen(pubkey: string): boolean {
  try {
    return localStorage.getItem(key(pubkey)) === "1";
  } catch {
    // No storage to remember it in: never ask, rather than ask on every visit.
    return true;
  }
}

/** The questions are behind this account: founded, or skipped. Not asked again on this device. */
export function markFirstRunSeen(pubkey: string) {
  try {
    localStorage.setItem(key(pubkey), "1");
  } catch {
    // asked again next time
  }
}
