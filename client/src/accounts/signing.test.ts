// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { BaseAccount } from "applesauce-accounts";
import { PrivateKeySigner } from "applesauce-signers";
import { generateSecretKey, getPublicKey, verifyEvent } from "nostr-tools/pure";

import { LocalAccount } from "./local-account";
import type { AccountMetadata, BrainstormAccount } from "./metadata";
import { isUnlockCancelled, UnlockCancelled } from "./local-signer";
import {
  activeAccount,
  canSignSilently,
  decryptFromSelf,
  encryptToSelf,
  NoSignerError,
  requireActiveAccount,
  signAs,
  signingFailure,
  signingProblem,
} from "./signing";
import { RemoteSignerTimeoutError } from "./signer-timeout";
import { SignerDeclinedError } from "./signer-errors";
import { SignerMismatchError } from "applesauce-accounts";
import { createFakeUnlockCache, fakePrompt, LOW_LOGN, PASSWORD } from "./test-fakes";

/** An Account that signs without asking — an extension or a bunker. */
class AlwaysSignableAccount extends BaseAccount<PrivateKeySigner, never, AccountMetadata> {
  static readonly type = "test-always-signable";
}

function signableAccount(): BrainstormAccount {
  const secretKey = generateSecretKey();
  const account = new AlwaysSignableAccount(getPublicKey(secretKey), new PrivateKeySigner(secretKey));
  account.metadata = { remembered: true };
  return account as unknown as BrainstormAccount;
}

/** A local Account with both at-rest forms, Locked until something unlocks it. */
async function lockedLocalAccount(requestPassword = fakePrompt()) {
  const unlockCache = createFakeUnlockCache();
  const account = await LocalAccount.fromKey(generateSecretKey(), {
    password: PASSWORD,
    logn: LOW_LOGN,
    unlockCache,
    requestPassword,
  });
  account.signer.lock();
  return { account: account as unknown as BrainstormAccount, unlockCache, requestPassword };
}

describe("signing as an account", () => {
  it("signs with that account's key, and stamps the pubkey itself", async () => {
    const account = signableAccount();

    const event = await signAs(account, { kind: 1, tags: [], content: "hello" });

    expect(event.pubkey).toBe(account.pubkey);
    expect(verifyEvent(event)).toBe(true);
  });

  it("stamps our client tag exactly once, replacing any other", async () => {
    const account = signableAccount();

    const event = await signAs(account, {
      kind: 3,
      tags: [
        ["p", "x"],
        ["client", "Other"],
      ],
      content: "",
    });

    expect(event.tags).toEqual([
      ["p", "x"],
      ["client", "Brainstorm"],
    ]);
  });

  it("leaves auth proofs untagged: they are never published", async () => {
    const account = signableAccount();

    for (const kind of [22242, 24242, 27235]) {
      const event = await signAs(account, { kind, tags: [["u", "https://x"]], content: "" });
      expect(event.tags).toEqual([["u", "https://x"]]);
    }
  });

  it("leaves a NIP-FB scheduled task with its `d` alone: no other public tag is allowed", async () => {
    const account = signableAccount();

    const event = await signAs(account, { kind: 34817, tags: [["d", "observer"]], content: "x" });
    expect(event.tags).toEqual([["d", "observer"]]);
  });

  it("defaults created_at to now, and lets a caller pin it", async () => {
    const account = signableAccount();

    const now = await signAs(account, { kind: 1, tags: [], content: "" });
    const pinned = await signAs(account, { kind: 1, tags: [], content: "", created_at: 1700000000 });

    expect(now.created_at).toBeGreaterThan(1700000000);
    expect(pinned.created_at).toBe(1700000000);
  });

  it("unlocks a Locked local key on the way through, silently where it can", async () => {
    const { account, requestPassword } = await lockedLocalAccount();

    const event = await signAs(account, { kind: 1, tags: [], content: "hi" });

    expect(event.pubkey).toBe(account.pubkey);
    expect(requestPassword).not.toHaveBeenCalled();
  });

  it("falls through to the Recovery password once the Unlock cache is gone", async () => {
    const { account, unlockCache, requestPassword } = await lockedLocalAccount();
    unlockCache.wipe();

    const event = await signAs(account, { kind: 1, tags: [], content: "hi" });

    expect(event.pubkey).toBe(account.pubkey);
    expect(requestPassword).toHaveBeenCalledTimes(1);
  });

  // The v1 bug this refactor exists to make impossible: a local Account's events
  // were signed by whatever extension happened to be installed.
  it("never reaches for window.nostr when the account holds its own key", async () => {
    const extensionKey = generateSecretKey();
    (globalThis as { window?: unknown }).window = {
      nostr: {
        getPublicKey: async () => getPublicKey(extensionKey),
        signEvent: async () => {
          throw new Error("the extension must not be asked");
        },
      },
    };
    try {
      const { account } = await lockedLocalAccount();

      const event = await signAs(account, { kind: 3, tags: [], content: "" });

      expect(event.pubkey).toBe(account.pubkey);
      expect(event.pubkey).not.toBe(getPublicKey(extensionKey));
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});

describe("the active account", () => {
  it("is absent on a signed-out browser, and asking for one throws", () => {
    expect(activeAccount()).toBeUndefined();
    expect(() => requireActiveAccount()).toThrow(NoSignerError);
  });
});

describe("encrypting to self", () => {
  it("round-trips through the account's own signer", async () => {
    const account = signableAccount();

    const ciphertext = await encryptToSelf(account, "the ignored list");

    expect(ciphertext).toBeTruthy();
    expect(ciphertext).not.toContain("the ignored list");
    await expect(decryptFromSelf(account, ciphertext!)).resolves.toBe("the ignored list");
  });

  it("reports null rather than throwing when the signer can't", async () => {
    const account = signableAccount();

    await expect(decryptFromSelf(account, "not ciphertext")).resolves.toBeNull();
  });
});

describe("a deliberate cancel", () => {
  it("reaches the caller as a cancel, not as a signing failure", async () => {
    const { account, unlockCache } = await lockedLocalAccount(
      vi.fn(async () => {
        throw new UnlockCancelled();
      }),
    );
    unlockCache.wipe(); // only the Recovery password is left, so the prompt runs

    const error = await signAs(account, { kind: 1, tags: [], content: "hi" }).catch((e) => e);

    expect(isUnlockCancelled(error)).toBe(true);
  });

  it("becomes an outcome with no error message, so nothing can be toasted", () => {
    expect(signingFailure(new UnlockCancelled())).toEqual({ success: false, cancelled: true });
    expect(signingFailure(new Error("relay exploded"))).toEqual({
      success: false,
      error: "relay exploded",
    });
  });

  /**
   * A signer that has been reset or deleted says nothing — NIP-46 carries no
   * revocation signal — so the first anyone hears of it is a signature that never
   * comes back. That moment *is* the discovery, and it is the only one where the
   * answer is certainly right, so it has to name the cause and where to go.
   *
   * The bare library message ("Your signer didn't respond.") named the symptom
   * and left the user with nothing to do about it.
   */
  it("tells a silent remote signer apart, and says what to do about it", () => {
    const timeout = new RemoteSignerTimeoutError();

    const outcome = signingFailure(timeout);

    expect(outcome.success).toBe(false);
    expect(outcome.cancelled).toBeUndefined();
    expect(outcome.error).toMatch(/signer/i);
    expect(outcome.error).toMatch(/connect it again|connect again/i);
  });

  it("leaves an ordinary failure alone", () => {
    expect(signingFailure(new Error("relay exploded")).error).toBe("relay exploded");
  });

  // Swallowing it here would report "couldn't encrypt" for a choice the user made.
  it("comes back out of encrypt-to-self rather than reading as unreadable", async () => {
    const { account, unlockCache } = await lockedLocalAccount(
      vi.fn(async () => {
        throw new UnlockCancelled();
      }),
    );
    unlockCache.wipe();

    await expect(encryptToSelf(account, "the ignored list")).rejects.toBeInstanceOf(UnlockCancelled);
    await expect(decryptFromSelf(account, "whatever")).rejects.toBeInstanceOf(UnlockCancelled);
  });
});

describe("whether an account can sign silently", () => {
  it("says yes for a signer that never asks us anything", async () => {
    await expect(canSignSilently(signableAccount())).resolves.toBe(true);
  });

  it("says yes for a Locked local key whose Unlock cache still opens", async () => {
    const { account, requestPassword } = await lockedLocalAccount();

    await expect(canSignSilently(account)).resolves.toBe(true);
    expect(requestPassword).not.toHaveBeenCalled();
  });

  it("says no once the Unlock cache is gone and only the password would do", async () => {
    const { account, unlockCache, requestPassword } = await lockedLocalAccount();
    unlockCache.wipe();

    await expect(canSignSilently(account)).resolves.toBe(false);
    expect(requestPassword).not.toHaveBeenCalled();
  });
});

describe("signingProblem", () => {
  const NET = "Check your connection and try again.";

  it("says nothing for a cancel, and the signer's own words for a no or a wrong profile", () => {
    expect(signingProblem(new UnlockCancelled(), NET)).toBeNull();
    expect(signingProblem(new SignerDeclinedError("Your signer extension declined the request."), NET)).toBe(
      "Your signer extension declined the request.",
    );
    expect(signingProblem(new SignerMismatchError("other profile"), NET)).toMatch(/different profile/);
    expect(signingProblem(new RemoteSignerTimeoutError(), NET)).toMatch(/didn't answer/);
  });

  it('keeps a decline that came as a bare string — Amber\'s "Canceled" — off the network message', () => {
    expect(signingProblem("Canceled", NET)).toBe("Canceled");
    expect(signingProblem(new Error(""), NET)).toBe(NET);
  });

  it("doesn't take a relay's timeout for a signer that went quiet", () => {
    expect(signingProblem(new Error("COUNT timeout"), NET)).toBe(NET);
  });

  it("leaves anything else to the caller's network wording", () => {
    expect(signingProblem(new Error("relay exploded"), NET)).toBe(NET);
  });
});
