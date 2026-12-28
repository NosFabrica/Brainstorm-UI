/** Whether the reader saved something, and saving it or taking it back (services/saves), said in words where it can't be. */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { ToastAction } from "@/components/ui/toast";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLoginHref } from "@/hooks/useLoginHref";
import { toast } from "@/hooks/use-toast";
import type { MinimalEvent } from "@/lib/noteRefs";
import {
  hasSavedHere,
  isSaved,
  lookAtSaves,
  savesVersion,
  setSaved,
  watchSaves,
  type NotSaved,
} from "@/services/saves";

const LEFT = "so we left it as it was.";
/** What stopped it, for the person. Nothing where they said no themselves. */
export const WHY_NOT: Record<Exclude<NotSaved, "declined">, string> = {
  unread: `We couldn't read your saved list just now, ${LEFT} Try again in a moment.`,
  sealed: `We couldn't open your saved list, ${LEFT}`,
  unsent: "It couldn't be sent. Try again in a moment.",
  full: "Your saved list is full. Take something off it first.",
  signer: "Your signer didn't answer. Open it, then try again.",
};

export function useSave(event: MinimalEvent): { saved: boolean; busy: boolean; toggle: () => void } {
  const me = useActiveAccountDisplay()?.pubkey;
  const [, navigate] = useLocation();
  const login = useLoginHref();
  const [busy, setBusy] = useState(false);
  useSyncExternalStore(watchSaves, savesVersion, savesVersion);
  useEffect(() => {
    // eslint-disable-next-line no-restricted-syntax -- relay probe: services/saves keeps what it reads, and is asked for it below
    if (me) void lookAtSaves(me);
  }, [me]);
  const saved = !!me && isSaved(me, event);

  const toggle = useCallback(async () => {
    if (!me) return navigate(login);
    if (busy) return;
    const first = !saved && !hasSavedHere(me);
    setBusy(true);
    const done = await setSaved(event, !saved).finally(() => setBusy(false));
    if (!done.success) {
      if (done.why !== "declined")
        toast({ variant: "destructive", title: saved ? "Not taken off" : "Not saved", description: WHY_NOT[done.why] });
    } else if (first)
      toast({
        title: "Saved",
        description: "Only you can see what you save.",
        action: (
          <ToastAction altText="See what you saved" onClick={() => navigate("/saved")}>
            See saved
          </ToastAction>
        ),
      });
  }, [me, busy, saved, event, login, navigate]);
  return { saved, busy, toggle: () => void toggle() };
}
