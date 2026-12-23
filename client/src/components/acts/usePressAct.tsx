/**
 * Pressing an act's card, in the chat and on a screen alike: does it (services/assistant/actions) and
 * says how it then stands. A follow where no relay could say whether they have a follow list asks them
 * first, as everywhere (ConfirmNewFollowListDialog): a new list would replace one that exists.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ConfirmNewFollowListDialog } from "@/components/ConfirmNewFollowListDialog";
import { afterRun, afterUndo, type HeldAct } from "@/lib/assistant/actions/act";
import { runAct, undoAct } from "@/services/assistant/actions";
import { recoverFollowListFromRelay, type FollowOptions } from "@/services/socialActions";

export function usePressAct(me: string | null): {
  press: (act: HeldAct, keys: string[], reason?: string) => Promise<HeldAct>;
  undo: (act: HeldAct) => Promise<HeldAct>;
  /** To be drawn wherever `press` is used. */
  dialog: ReactNode;
} {
  const [asking, setAsking] = useState(false);
  const answer = useRef<((go: FollowOptions | null) => void) | null>(null);
  const settle = (go: FollowOptions | null) => {
    setAsking(false);
    answer.current?.(go);
    answer.current = null;
  };
  // Gone from the page with the question open is a no, not a press that never ends.
  useEffect(() => () => answer.current?.(null), []);

  const press = async (act: HeldAct, keys: string[], reason?: string): Promise<HeldAct> => {
    if (!me) return act;
    const now = reason ? { ...act, reason } : act;
    const ran = await runAct(now, keys, me);
    if (!ran.noList) return afterRun(now, ran);
    const go = await new Promise<FollowOptions | null>((resolve) => {
      answer.current = resolve;
      setAsking(true);
    });
    return go ? afterRun(now, await runAct(now, keys, me, go)) : act;
  };

  return {
    press,
    undo: async (act) => (me ? afterUndo(act, await undoAct(act, me)) : act),
    dialog: (
      <ConfirmNewFollowListDialog
        open={asking}
        onCancel={() => settle(null)}
        onConfirm={() => settle({ allowFromScratch: true })}
        onSearchRelay={async (url) => {
          const found = await recoverFollowListFromRelay(me ?? "", url);
          if (!found.found) return found;
          settle({ cachedBase: found.event });
          return { found: true, follows: found.follows };
        }}
      />
    ),
  };
}
