/** The reader's saved searches, and saving one or taking it off (services/savedSearches), said in words where it can't be. */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { ToastAction } from "@/components/ui/toast";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useLoginHref } from "@/hooks/useLoginHref";
import { toast } from "@/hooks/use-toast";
import { SEARCHES_MOST, type SearchWords } from "@/lib/savedSearches";
import type { NotKept } from "@/services/lockedList";
import {
  isSearchSaved,
  lookAtSearches,
  openSearches,
  savedSearches,
  searchesLocked,
  searchesVersion,
  setSearchSaved,
  watchSearches,
  type DashboardSearch,
} from "@/services/savedSearches";

const LEFT = "so we left them as they were.";
/** What stopped it, for the person. Nothing where they said no themselves. */
const WHY_NOT: Record<Exclude<NotKept, "declined">, string> = {
  unread: `We couldn't read your saved searches just now, ${LEFT} Try again in a moment.`,
  sealed: `We couldn't open your saved searches, ${LEFT}`,
  unsent: "It couldn't be sent. Try again in a moment.",
  full: `Your dashboard holds ${SEARCHES_MOST} searches. Take one off first.`,
  signer: "Your signer didn't answer. Open it, then try again.",
};
const sayWhy = (title: string, why: NotKept) => {
  if (why !== "declined") toast({ variant: "destructive", title, description: WHY_NOT[why] });
};

const NONE: DashboardSearch[] = [];

export function useSavedSearches(me: string | undefined) {
  useSyncExternalStore(watchSearches, searchesVersion, searchesVersion);
  useEffect(() => {
    // eslint-disable-next-line no-restricted-syntax -- relay probe: services/savedSearches keeps what it reads, and is asked for it below
    if (me) void lookAtSearches(me);
  }, [me]);
  const [opening, setOpening] = useState(false);
  const open = useCallback(async () => {
    if (!me) return;
    setOpening(true);
    // eslint-disable-next-line no-restricted-syntax -- relay probe: the person asked for it, and services/savedSearches keeps what it reads
    const done = await openSearches(me).finally(() => setOpening(false));
    if (!done.success) sayWhy("Not opened", done.why);
  }, [me]);
  return { searches: me ? savedSearches(me) : NONE, locked: !!me && searchesLocked(me), opening, open };
}

/** One search: whether it is on their dashboard, and putting it there or taking it off. */
export function useSaveSearch(search: SearchWords): { saved: boolean; busy: boolean; toggle: () => void } {
  const me = useActiveAccountDisplay()?.pubkey;
  const [, navigate] = useLocation();
  const login = useLoginHref();
  const [busy, setBusy] = useState(false);
  useSavedSearches(me);
  const saved = !!me && isSearchSaved(me, search);

  const toggle = useCallback(async () => {
    if (!me) return navigate(login);
    if (busy) return;
    setBusy(true);
    const done = await setSearchSaved(search, !saved).finally(() => setBusy(false));
    if (!done.success) return sayWhy(saved ? "Not taken off" : "Not saved", done.why);
    if (saved) return;
    toast({
      title: "On your dashboard",
      description: "It shows the newest results, and only you can see it.",
      action: (
        <ToastAction altText="See it on your dashboard" onClick={() => navigate("/dashboard")}>
          See it
        </ToastAction>
      ),
    });
  }, [me, busy, saved, search, login, navigate]);
  return { saved, busy, toggle: () => void toggle() };
}
