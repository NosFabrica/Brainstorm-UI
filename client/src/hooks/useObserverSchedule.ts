import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useActiveAccount } from "applesauce-react/hooks";
import { canSignSilently, canSignUnasked } from "@/accounts/signing";
import type { BrainstormAccount } from "@/accounts/metadata";
import { SCHEDULE_D, SCHEDULE_KIND } from "@/lib/frontPage/observerSchedule";
import { readTask, runnersOf, type ScheduledTask, type TaskTags } from "@/lib/scheduledTasks";
import { useStoreReplaceable } from "@/hooks/useStoreReplaceable";
import { onAppResume } from "@/lib/appResume";
import {
  heldSchedule,
  loadObserverSchedule,
  readSchedule,
  scheduleCheckedAt,
  type ScheduleRead,
} from "@/services/observerSchedule";

export type ObserverScheduleState =
  | { status: "loading" }
  /** Asked, and there is no event: no device has set up the morning paper. */
  | { status: "none" }
  /** There is one, and reading it would raise our own unlock prompt: waits for the user to ask (`reveal`). */
  | { status: "locked" }
  /** The signer didn't decrypt it (a bunker timed out, an extension prompt was dismissed): `reveal` asks again. */
  | { status: "failed"; error: string }
  | { status: "ready"; doc: TaskTags; schedule: ScheduledTask; eventId: string; createdAt: number }
  /** There is one and this Account can't read it. */
  | { status: "unreadable" };

export type ObserverSchedule = ObserverScheduleState & {
  /** Decrypt at the user's request: opening the panel, or Retry after a failure. */
  reveal: () => void;
  /** Ask the relays again (a morning come due, the page shown again after a minute away), at most once a minute. */
  refresh: () => void;
  /**
   * When most of the write relays last answered for it (ms; `scheduleCheckedAt`); null
   * before they have. A read that timed out doesn't move it. What a missed-run warning may
   * rest on.
   */
  checkedAt: number | null;
  /**
   * The public `p` values of the reader's own signed schedule: who it names to print
   * (NIP-FB, Runner). Public, so known before the private tags are unlocked; empty with no
   * event. Only this event's count: a site by any other key that tags the reader doesn't.
   */
  runners: readonly string[];
};

const NO_RUNNERS: readonly string[] = [];

/** The states with nothing in them, shared so the hook's answer keeps its identity. */
const LOADING: ObserverScheduleState = { status: "loading" };
const NONE: ObserverScheduleState = { status: "none" };

/** No more than one re-ask a minute, however often the page is shown again. */
const REFRESH_MIN_MS = 60_000;
/** Away at least this long, the page shown again asks again: a quick tab switch doesn't. */
const RESUME_AWAY_MS = 60_000;

/** Resolves once the page is on screen: at once, if it is. `signal` lets go of the wait. */
function whenShown(signal: AbortSignal): Promise<void> {
  if (document.visibilityState !== "hidden") return Promise.resolve();
  return new Promise((resolve) => {
    const look = () => {
      if (document.visibilityState === "hidden") return;
      document.removeEventListener("visibilitychange", look);
      resolve();
    };
    document.addEventListener("visibilitychange", look, { signal });
  });
}

function fromRead(read: ScheduleRead, author: string, eventId: string, createdAt: number): ObserverScheduleState {
  if (read.status === "ready") {
    return { status: "ready", doc: read.tags, schedule: readTask(read.tags, author), eventId, createdAt };
  }
  return read.status === "failed" ? { status: "failed", error: read.error } : { status: "unreadable" };
}

/**
 * The Active Account's synced morning schedule, live from the store: a save shows as
 * soon as a relay takes it. It opens by itself, as the reader's AI keys do (useAgentKeys):
 * an extension or bunker is asked, and most remember the answer. Two things wait: a Locked key,
 * whose unlock is ours to raise and is `locked` until `reveal()`, and any event while the page is
 * hidden, so a signer never asks somebody who isn't looking. Each event is decrypted once
 * (`readSchedule` joins a read already out), so the ask settling while a decrypt is out doesn't
 * start a second.
 *
 * `mayAsk: false` is for a page that isn't about the paper: an extension or bunker isn't asked
 * for one that was only opened, so theirs is `locked` as well until `reveal()`.
 */
export function useObserverSchedule({ mayAsk = true }: { mayAsk?: boolean } = {}): ObserverSchedule {
  const account = useActiveAccount() as BrainstormAccount | undefined;
  const pubkey = account?.pubkey;
  // The decrypt keys on whose schedule and which event, not on the account object.
  const accountRef = useRef(account);
  accountRef.current = account;
  const held = useStoreReplaceable(SCHEDULE_KIND, pubkey, () => loadObserverSchedule(pubkey!), {
    identifier: SCHEDULE_D,
  });
  const event = held.event && held.event.pubkey === pubkey ? held.event : undefined;
  const eventId = event?.id;
  const createdAt = event?.created_at ?? 0;

  // Each reveal() is a fresh ask, so a declined unlock or a failed decrypt can be tried
  // again. It is the account's ask: switching accounts doesn't carry it to the next.
  const [asks, setAsks] = useState({ pubkey, n: 0 });
  const askCount = asks.pubkey === pubkey ? asks.n : 0;
  // Tagged with whose it is: after a switch the last account's never reads as this one's.
  // A newer event of the same account keeps the last one showing until it is read.
  const [read, setRead] = useState<{ pubkey: string; value: ObserverScheduleState } | null>(null);

  useEffect(() => {
    const acct = accountRef.current;
    if (!acct || !pubkey || !eventId || !event) return;
    let live = true;
    const left = new AbortController();
    const set = (value: ObserverScheduleState) => {
      if (live) setRead({ pubkey, value });
    };
    const done = heldSchedule(eventId);
    if (done) {
      set(fromRead(done, pubkey, eventId, createdAt));
      return;
    }
    void (async () => {
      await whenShown(left.signal);
      if (!live) return;
      if (askCount === 0 && !(await (mayAsk ? canSignSilently : canSignUnasked)(acct))) {
        set({ status: "locked" });
        return;
      }
      try {
        set(fromRead(await readSchedule(acct, event), pubkey, eventId, createdAt));
      } catch {
        // They declined to unlock: still locked, not unreadable.
        set({ status: "locked" });
      }
    })();
    return () => {
      live = false;
      left.abort();
    };
  }, [pubkey, eventId, askCount, mayAsk]); // eslint-disable-line react-hooks/exhaustive-deps -- keyed on whose and which event

  // When the relays last answered, as the service recorded it: an ask that settled on a
  // timeout, or one settled minutes ago in askOnce's window, isn't a check made now.
  const [checked, setChecked] = useState<{ pubkey: string | undefined; at: number } | null>(null);
  const recordCheck = useCallback(() => {
    if (!pubkey) return;
    const at = scheduleCheckedAt(pubkey);
    if (at !== null) setChecked((c) => (c && c.pubkey === pubkey && c.at >= at ? c : { pubkey, at }));
  }, [pubkey]);
  useEffect(() => {
    if (held.settled) recordCheck();
  }, [held.settled, recordCheck]);

  const refreshing = useRef<{ pubkey: string; at: number } | null>(null);
  const refresh = useCallback(() => {
    if (!pubkey) return;
    const last = refreshing.current;
    if (last && last.pubkey === pubkey && Date.now() - last.at < REFRESH_MIN_MS) return;
    refreshing.current = { pubkey, at: Date.now() };
    // eslint-disable-next-line no-restricted-syntax -- relay probe: is the schedule on their relays now; the copy lands in the store
    loadObserverSchedule(pubkey).then(recordCheck, () => undefined);
  }, [pubkey, recordCheck]);

  // Shown again after a night away: ask before a stale `ran` reads as a missed morning. A
  // tab switch of a few seconds isn't a night away.
  useEffect(
    () =>
      onAppResume((away) => {
        if (away >= RESUME_AWAY_MS) refresh();
      }),
    [refresh],
  );

  const reveal = useCallback(() => setAsks((a) => ({ pubkey, n: (a.pubkey === pubkey ? a.n : 0) + 1 })), [pubkey]);

  let value: ObserverScheduleState;
  if (!event) value = held.settled ? NONE : LOADING;
  else if (read && read.pubkey === pubkey) value = read.value;
  else value = LOADING;
  const checkedAt = checked && checked.pubkey === pubkey ? checked.at : null;
  const runnersKey = event ? JSON.stringify(runnersOf(event.tags)) : "[]";
  const runners = useMemo(
    () => (runnersKey === "[]" ? NO_RUNNERS : (JSON.parse(runnersKey) as string[])),
    [runnersKey],
  );
  // The same object until something in it changes: the page holds it and hands it to the
  // memoized card, which must not re-render on every streamed chunk of a print.
  return useMemo(
    () => ({ ...value, reveal, refresh, checkedAt, runners }),
    [value, reveal, refresh, checkedAt, runners],
  );
}
