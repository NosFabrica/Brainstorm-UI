/**
 * What was done from a screen on its own page, where no conversation holds it (pages/ScreensPage). Kept
 * while the tab is, by account and screen, so that leaving the page and coming back loses no Undo.
 */
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { ScreenActs } from "@/components/acts/ScreenActs";
import { usePressAct } from "@/components/acts/usePressAct";
import { withSettled, type HeldAct } from "@/lib/assistant/actions/act";

type Kept = Pick<ScreenActs, "acts" | "signing">;
const NONE: Kept = { acts: [], signing: null };
const kept = new Map<string, Kept>();
const watching = new Set<() => void>();
const put = (key: string, change: (was: Kept) => Kept) => {
  kept.set(key, change(kept.get(key) ?? NONE));
  watching.forEach((changed) => changed());
};
const watch = (changed: () => void) => {
  watching.add(changed);
  return () => void watching.delete(changed);
};

export function usePageActs(me: string, screen: string): { acts: ScreenActs; dialog: ReactNode } {
  const key = `${me}:${screen}`;
  const now = useSyncExternalStore(watch, () => kept.get(key) ?? NONE);
  const { press, undo, dialog } = usePressAct(me);
  const work = async (act: HeldAct, run: () => Promise<HeldAct>) => {
    if ((kept.get(key) ?? NONE).signing) return;
    put(key, (was) => ({ ...was, signing: act.id }));
    let then: HeldAct | null = null;
    try {
      then = await run();
    } finally {
      const settled = then;
      put(key, (was) => ({ signing: null, acts: settled ? withSettled(settled)([...was.acts]) : was.acts }));
    }
  };
  const acts = useMemo(
    (): ScreenActs => ({
      ...now,
      press: (act, keys, reason) => void work(act, () => press(act, keys, reason)),
      undo: (act) => void work(act, () => undo(act)),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what these close over is the account and the screen, in `key`
    [now, key],
  );
  return { acts, dialog };
}
