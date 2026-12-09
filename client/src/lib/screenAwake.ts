/**
 * Keeps the screen from dimming and locking while something the reader started is still
 * running in the page: a phone that locks takes the app off the screen, and its work with it.
 *
 * A browser lets the lock go whenever the page is hidden, so it is asked for again each time
 * the page is shown. One that has no such lock, or refuses it (low battery, a power saver),
 * is left alone: the screen then sleeps as it always did.
 */
type ScreenLock = { release(): Promise<void>; readonly released?: boolean };
type WithWakeLock = Navigator & { wakeLock?: { request(type: "screen"): Promise<ScreenLock> } };

/** Holds the screen awake until the function it returns is called. */
export function keepScreenAwake(): () => void {
  const wakeLock = typeof navigator === "undefined" ? undefined : (navigator as WithWakeLock).wakeLock;
  if (!wakeLock) return () => {};
  let held: ScreenLock | null = null;
  let asking = false;
  let over = false;
  const letGo = (lock: ScreenLock) => void lock.release().catch(() => {});
  // One lock at a time: a second one granted would never be let go, and would keep the screen on.
  const ask = () => {
    if (over || asking || document.visibilityState !== "visible") return;
    if (held && !held.released) return;
    asking = true;
    wakeLock.request("screen").then(
      (lock) => {
        asking = false;
        if (over) return letGo(lock);
        held = lock;
        // Let go by the browser while it was being asked for (the page was hidden meanwhile).
        if (lock.released) ask();
      },
      () => {
        asking = false;
      },
    );
  };
  document.addEventListener("visibilitychange", ask);
  ask();
  return () => {
    over = true;
    document.removeEventListener("visibilitychange", ask);
    if (held) letGo(held);
    held = null;
  };
}
