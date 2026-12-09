/**
 * Keeps the screen from dimming and locking while something the reader started is still
 * running in the page: a phone that locks takes the app off the screen, and its work with it.
 *
 * A browser lets the lock go whenever the page is hidden, so it is asked for again each time
 * the page is shown. One that has no such lock, or refuses it (low battery, a power saver),
 * is left alone: the screen then sleeps as it always did.
 */
type ScreenLock = { release(): Promise<void> };
type WithWakeLock = Navigator & { wakeLock?: { request(type: "screen"): Promise<ScreenLock> } };

/** Holds the screen awake until the function it returns is called. */
export function keepScreenAwake(): () => void {
  const wakeLock = typeof navigator === "undefined" ? undefined : (navigator as WithWakeLock).wakeLock;
  if (!wakeLock) return () => {};
  let held: ScreenLock | null = null;
  let over = false;
  const letGo = (lock: ScreenLock) => void lock.release().catch(() => {});
  const ask = () => {
    if (over || document.visibilityState !== "visible") return;
    wakeLock.request("screen").then(
      (lock) => {
        if (over) letGo(lock);
        else held = lock;
      },
      () => {},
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
