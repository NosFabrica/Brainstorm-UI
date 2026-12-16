import { useCallback, useSyncExternalStore } from "react";
import { chooseHouse, HOUSE_CHOICE_EVENT, isHouseChosen } from "@/lib/houseChoice";

function subscribe(changed: () => void) {
  window.addEventListener(HOUSE_CHOICE_EVENT, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(HOUSE_CHOICE_EVENT, changed);
    window.removeEventListener("storage", changed);
  };
}

/**
 * Whether `owner` named Brainstorm AI as their model (lib/houseChoice), and the way to say so or
 * let it go: the same answer wherever it is read, kept current as it changes here or in another tab.
 */
export function useHouseChoice(owner: string | null): [boolean, (chosen: boolean) => void] {
  const chosen = useSyncExternalStore(
    subscribe,
    () => isHouseChosen(owner),
    () => false,
  );
  const choose = useCallback((next: boolean) => chooseHouse(owner, next), [owner]);
  return [chosen, choose];
}
