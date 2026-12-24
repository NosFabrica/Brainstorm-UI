import { useCallback } from "react";
import { useLocation } from "wouter";
import { cameFrom, historyDepth, stepBack } from "@/lib/historyState";

/**
 * `goBack(fallback)` — a Back button that returns wherever the user actually
 * came from, and only falls back on a cold deep link, where going back would
 * leave the app entirely.
 */
export function useGoBack() {
  const [, navigate] = useLocation();
  return useCallback(
    (fallback: string) => {
      if (historyDepth() > 0) stepBack();
      else navigate(fallback);
    },
    [navigate],
  );
}

/**
 * `goUp(path)` — a button that names where it goes: "Back to setup", a chat's way to the
 * list. It always lands there. When that is where the reader came from it steps back; otherwise
 * it takes this page's place, so the browser's Back never returns to the page just left.
 */
export function useGoUp() {
  const [, navigate] = useLocation();
  return useCallback(
    (path: string) => {
      if (cameFrom() === path) stepBack();
      else navigate(path, { replace: true });
    },
    [navigate],
  );
}
