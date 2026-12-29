// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dropDeviceKeyIfUnneeded, holdDeviceKey } from "./device-key";

/** Web Locks across tabs, as far as shared vs exclusive with ifAvailable goes. */
function fakeLocks() {
  let shared = 0;
  let exclusive = false;
  const request = vi.fn(async (_name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) => {
    if (options.mode === "exclusive") {
      if (shared || exclusive) return callback(null);
      exclusive = true;
      try {
        return await callback({ name: _name, mode: "exclusive" } as Lock);
      } finally {
        exclusive = false;
      }
    }
    shared++;
    try {
      return await callback({ name: _name, mode: "shared" } as Lock);
    } finally {
      shared--;
    }
  });
  return { request } as unknown as Pick<LockManager, "request">;
}

describe("dropping the device key", () => {
  it("drops it when no tab holds an account", async () => {
    const locks = fakeLocks();
    const drop = vi.fn(async () => {});
    holdDeviceKey(true, locks);
    await Promise.resolve();
    await expect(dropDeviceKeyIfUnneeded(() => false, { locks, drop })).resolves.toBe(true);
    expect(drop).toHaveBeenCalledTimes(1);
  });

  it("keeps it while another tab holds an account (its shared lock)", async () => {
    const locks = fakeLocks();
    const drop = vi.fn(async () => {});
    // Another tab: a lock held for as long as it has an account.
    void locks.request("brainstorm:device-key", { mode: "shared" }, () => new Promise(() => {}));
    await expect(dropDeviceKeyIfUnneeded(() => false, { locks, drop })).resolves.toBe(false);
    expect(drop).not.toHaveBeenCalled();
  });

  it("keeps it while this tab or its storage still needs it", async () => {
    const drop = vi.fn(async () => {});
    await expect(dropDeviceKeyIfUnneeded(() => true, { locks: fakeLocks(), drop })).resolves.toBe(false);
    expect(drop).not.toHaveBeenCalled();
  });

  it("does nothing without Web Locks — and so without a vault", async () => {
    const drop = vi.fn(async () => {});
    await expect(dropDeviceKeyIfUnneeded(() => false, { locks: undefined, drop })).resolves.toBe(false);
  });
});

/**
 * Safari's locks: a page put away has its held lock taken back (AbortError), even one
 * the Back button will return, and a closing page's later requests are refused at once
 * (InvalidStateError). Stops answering after 50, where a loop would never let the test go.
 */
function safariLocks({ refuses = false } = {}) {
  let takeBack: ((reason: Error) => void) | undefined;
  const request = vi.fn((name: string, _options: LockOptions, callback: (lock: Lock) => unknown) => {
    if (request.mock.calls.length > 50) return new Promise(() => {});
    if (refuses) return Promise.reject(new DOMException("not fully active", "InvalidStateError"));
    void callback({ name, mode: "shared" } as Lock);
    return new Promise((_resolve, reject) => (takeBack = reject));
  });
  const putAway = () => {
    takeBack?.(new DOMException("going away", "AbortError"));
    takeBack = undefined;
  };
  return {
    locks: { request } as unknown as Pick<LockManager, "request">,
    request,
    held: () => takeBack !== undefined,
    close: () => {
      refuses = true;
      putAway();
    },
    leaveAndComeBack: putAway,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("holding the device key", () => {
  let holdDeviceKey: (typeof import("./device-key"))["holdDeviceKey"];
  beforeEach(async () => {
    vi.resetModules();
    ({ holdDeviceKey } = await import("./device-key"));
  });

  it("lets a closing page close, rather than asking for its lock back for ever", async () => {
    const page = safariLocks();
    holdDeviceKey(true, page.locks);
    page.close();
    await settle();
    // Once for the lock, once to find the page is closing.
    expect(page.request).toHaveBeenCalledTimes(2);
  });

  it("holds it again in a page the Back button returned", async () => {
    const page = safariLocks();
    holdDeviceKey(true, page.locks);
    page.leaveAndComeBack();
    expect(page.held()).toBe(false);
    await settle();
    expect(page.held()).toBe(true);
  });

  it("takes no for an answer where locks are always refused", async () => {
    const page = safariLocks({ refuses: true });
    holdDeviceKey(true, page.locks);
    await settle();
    expect(page.request).toHaveBeenCalledTimes(1);
  });
});
