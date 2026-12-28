import { useEffect, useRef } from "react";
import { openOverlay } from "@/lib/historyState";

/**
 * Back closes what is open over the page, instead of leaving the page under it.
 *
 * The shared Dialog, AlertDialog, Sheet and Drawer do this already. Call it for anything else
 * that covers the page. Closing it any other way (Escape, its X) leaves no step behind.
 */
export function useBackToClose(open: boolean, onClose: () => void): void {
  useBackSteps(open ? 1 : 0, onClose);
}

/**
 * The same for a page's own wizard, `step` steps in (0 is where it opened): each press of Back
 * calls `onBack`, which goes one step back, and from the first step Back leaves the page.
 */
export function useBackSteps(step: number, onBack: () => void): void {
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  const held = useRef<(() => void)[]>([]);
  useEffect(() => {
    while (held.current.length < step) held.current.push(openOverlay(() => back.current()));
    while (held.current.length > step) held.current.pop()?.();
  }, [step]);
  useEffect(
    () => () => {
      while (held.current.length) held.current.pop()?.();
    },
    [],
  );
}
