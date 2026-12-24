/**
 * Brings the durable event cache up, at module load.
 *
 * Here rather than in `lib/` because it needs the account manager, and `lib/`
 * may not import upward. Here rather than in a React effect because effects run
 * after the first render, and by then the queries this exists to satisfy have
 * already gone to the relays.
 *
 * `bootstrapAccounts` is synchronous, so the active account is known the moment
 * this module is imported — including on a RELOAD, where `completeLogin` never
 * runs and nothing else would warm the store at all.
 */
import { accountManager } from "@/accounts";
import { clearEventCache, dropLegacyProfileDb, hydrateEventStore, startEventCacheSync } from "@/lib/eventCache";
import { clearDmCache } from "@/lib/dm/cache";
import { clearBlobCache } from "@/lib/blobCache";
import { clearListCache } from "@/lib/listCache";
import { warmOwnAccount } from "@/services/ownAccountWarmup";
import { forgetDmPrefs } from "@/lib/dm/prefs";
import { forgetHeldSchedules } from "@/lib/frontPage/heldSchedule";
import { whenIdle } from "@/lib/idle";
import { sweepOpened } from "@/lib/openedCache";
import { startStorePruning } from "@/lib/storePruning";

let hydratedFor: string | null = null;

/** Hydrate for whoever is active now, and again whenever that changes. */
export function startStoreHydration(): void {
  startEventCacheSync();
  // Profiles and routing share one database now; the profile-only one is dead.
  dropLegacyProfileDb();
  // The other end of the store's life: a tab open for days is pruned when idle,
  // never of the events of the accounts signed in here (lib/storePruning).
  startStorePruning(() => accountManager.accounts.map((account) => account.pubkey));
  hydrateFor(accountManager.active?.pubkey ?? null);

  accountManager.active$.subscribe((account) => {
    hydrateFor(account?.pubkey ?? null);
  });
}

function hydrateFor(pubkey: string | null): void {
  if (pubkey === hydratedFor) return;
  hydratedFor = pubkey;
  if (!pubkey) return;
  // `clearEventCache` stops the writer on sign-out, so signing back in has to
  // start it again. Idempotent, so the boot call above costs nothing.
  startEventCacheSync();
  // After hydration, so the REQ goes to the relay list the device kept rather than
  // the default set; ahead of every page, so they find what they read in the store.
  void hydrateEventStore(pubkey)
    .catch(() => 0)
    .then(() => {
      if (hydratedFor !== pubkey) return;
      void warmOwnAccount(pubkey);
      // What was opened too long ago to be shown leaves the device, whichever page this visit is to.
      whenIdle(() => void sweepOpened());
    });
}

/**
 * Sign-out drops the cache. Which profiles someone looked at is a browsing
 * trail, and it should not outlive the session on a shared device.
 */
export function clearHydratedStore(): void {
  hydratedFor = null;
  void clearEventCache().catch(() => undefined);
  // The Observer papers read here, by hash: as much a trail as the profiles.
  void clearBlobCache().catch(() => undefined);
  void clearListCache();
  // Private messages too — sealed to this device, but a shared device should not
  // keep anyone's conversations past their session.
  void clearDmCache().catch(() => undefined);
  // …and what this tab remembers of their prefs, whose rows sign-out just removed.
  forgetDmPrefs();
  // The schedules this session decrypted (and the choices read from them): in memory only,
  // but a shared device should not keep them past the session either.
  forgetHeldSchedules();
}
