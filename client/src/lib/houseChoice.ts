/**
 * Whether a reader named Brainstorm AI (lib/houseModel) as their model, over any key they saved:
 * one answer, kept on this device per account, that the chat, the browser print and the AI model
 * settings all read (docs/adr/0014). Without it, Brainstorm AI answers only where nothing of the
 * reader's own is saved. Picking one of their keys anywhere lets it go.
 *
 * The scheduled paper is not told by this: its schedule names its writer itself (the `key` param,
 * lib/frontPage/observerSchedule `HOUSE_KEY_URL`), so a device's choice never rewrites it.
 */
import { accountKey } from "@/lib/accountStorage";

const NAMESPACE = "brainstorm_house_chosen";

/** Said to every reader of the choice in this tab when it changes; another tab hears `storage`. */
export const HOUSE_CHOICE_EVENT = "brainstorm:house-choice";

export function isHouseChosen(owner: string | null): boolean {
  if (!owner) return false;
  try {
    return localStorage.getItem(accountKey(NAMESPACE, owner)) === "1";
  } catch {
    return false;
  }
}

export function chooseHouse(owner: string | null, chosen: boolean): void {
  if (!owner) return;
  try {
    if (chosen) localStorage.setItem(accountKey(NAMESPACE, owner), "1");
    else localStorage.removeItem(accountKey(NAMESPACE, owner));
  } catch {
    // A browser that keeps nothing forgets the choice with the page.
  }
  window.dispatchEvent(new Event(HOUSE_CHOICE_EVENT));
}
