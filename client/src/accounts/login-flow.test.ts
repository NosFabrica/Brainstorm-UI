// @vitest-environment jsdom
/**
 * The three acts that decide who is signed in: switching, signing out, and letting
 * an Account go for good. Sign-out used to be the last of those; ticket 15 split
 * them, and what follows is the part that can't be seen from a component.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Sessions } from "./session";
import { generateSecretKey } from "nostr-tools/pure";

import { accountManager } from "@/accounts";
import { adoptAccount, localAccount } from "./login";
import { accountKey } from "@/lib/accountStorage";
import { getMetadata, type BrainstormAccount } from "./metadata";
import { createFakeUnlockCache } from "./test-fakes";
import type { LocalAccount } from "@/accounts/local-account";

const ensureSession = vi.fn<Sessions["ensureSession"]>(async () => "token.eyJhbGciOiJIUzI1NiJ9.sig");
const authenticate = vi.fn<Sessions["authenticate"]>(async () => "token.eyJhbGciOiJIUzI1NiJ9.sig");
const clear = vi.fn();

vi.mock("./session", () => ({
  sessions: {
    ensureSession: (...a: Parameters<Sessions["ensureSession"]>) => ensureSession(...a),
    authenticate: (...a: Parameters<Sessions["authenticate"]>) => authenticate(...a),
  },
  SessionTransportError: class SessionTransportError extends Error {},
  SESSION_SIGN_TIMEOUT_MS: 90_000,
}));
vi.mock("@/lib/queryClient", () => ({ queryClient: { clear: () => clear() } }));
vi.mock("@/services/api", () => ({ apiClient: {} }));

async function held(): Promise<LocalAccount> {
  const account = await localAccount(generateSecretKey(), { unlockCache: createFakeUnlockCache() });
  adoptAccount(account as unknown as BrainstormAccount, { remembered: true });
  return account;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  for (const account of [...accountManager.accounts]) accountManager.removeAccount(account);
  localStorage.clear();
});

describe("switching to another account", () => {
  it("empties the cache before the new identity is the one asking", async () => {
    const { signInWithAccount } = await import("./login-flow");
    const other = await held();
    const signedIn = await held();
    expect(accountManager.active?.id).toBe(signedIn.id);
    clear.mockClear();

    await signInWithAccount(other as unknown as BrainstormAccount);

    expect(clear).toHaveBeenCalled();
    expect(accountManager.active?.id).toBe(other.id);
  });

  it("leaves the cache alone where the account was already the one signing", async () => {
    const { signInWithAccount } = await import("./login-flow");
    const account = await held();

    await signInWithAccount(account as unknown as BrainstormAccount);

    expect(clear).not.toHaveBeenCalled();
  });
});

describe("signing out", () => {
  it("ends the session but keeps the account, so signing back in is one tap", async () => {
    const { logout } = await import("./login-flow");
    const account = await held();

    logout();

    expect(accountManager.active).toBeUndefined();
    expect(accountManager.accounts).toContain(account as unknown as BrainstormAccount);
    expect(getMetadata(account as unknown as BrainstormAccount).session).toBeUndefined();
    expect(account.persistable).toBe(true);
  });
});

describe("removing an account from this device", () => {
  it("signs out first where it was the one signing, and says so", async () => {
    const { removeAccountFromDevice } = await import("./login-flow");
    const account = await held();

    expect(removeAccountFromDevice(account as unknown as BrainstormAccount)).toBe(true);

    expect(accountManager.accounts).not.toContain(account as unknown as BrainstormAccount);
    expect(accountManager.active).toBeUndefined();
  });

  it("takes the rows that identity kept on this device", async () => {
    const { removeAccountFromDevice } = await import("./login-flow");
    const account = await held();
    localStorage.setItem(accountKey("brainstorm_known_follows", account.pubkey), "{}");

    removeAccountFromDevice(account as unknown as BrainstormAccount);

    expect(localStorage.getItem(accountKey("brainstorm_known_follows", account.pubkey))).toBeNull();
  });

  it("keeps those rows while another Account still signs as that identity", async () => {
    const { removeAccountFromDevice } = await import("./login-flow");
    const key = generateSecretKey();
    const first = await localAccount(key, { unlockCache: createFakeUnlockCache() });
    const second = await localAccount(key, { unlockCache: createFakeUnlockCache() });
    // two rows for one key: `adoptAccount` dedupes on Signer type, and these are
    // separate instances, so both stand
    accountManager.addAccount(first as unknown as BrainstormAccount);
    accountManager.addAccount(second as unknown as BrainstormAccount);
    localStorage.setItem(accountKey("brainstorm_known_follows", first.pubkey), "{}");

    removeAccountFromDevice(first as unknown as BrainstormAccount);

    // the follow-wipe guard belongs to the identity, which is still here
    expect(localStorage.getItem(accountKey("brainstorm_known_follows", first.pubkey))).toBe("{}");
  });

  it("lets a locked account nobody is signed in as go, without disturbing the one who is", async () => {
    const { removeAccountFromDevice } = await import("./login-flow");
    const other = await held();
    const signedIn = await held();

    expect(removeAccountFromDevice(other as unknown as BrainstormAccount)).toBe(false);

    expect(accountManager.accounts).not.toContain(other as unknown as BrainstormAccount);
    expect(accountManager.active?.id).toBe(signedIn.id);
  });
});

/**
 * Adding an identity is not switching to one, so it went down a different path —
 * and that path never emptied the cache. The dashboard then rendered the previous
 * account's connections, scores and settings under the new name.
 */
describe("adding another account while signed in", () => {
  it("empties the cache, the way switching to one does", async () => {
    const { signInWithExternalSigner } = await import("./login-flow");
    await held();
    const added = await localAccount(generateSecretKey(), { unlockCache: createFakeUnlockCache() });

    await signInWithExternalSigner(added as unknown as BrainstormAccount);

    expect(clear).toHaveBeenCalled();
  });

  it("leaves the cache alone when the account signing in is already the active one", async () => {
    const { signInWithExternalSigner } = await import("./login-flow");
    const signedIn = await held();

    await signInWithExternalSigner(signedIn as unknown as BrainstormAccount);

    expect(clear).not.toHaveBeenCalled();
  });
});

describe("an extension that never answers the sign-in", () => {
  afterEach(() => {
    delete (window as { nostr?: unknown }).nostr;
  });

  // Nostore on iOS can drop its prompt without answering; the session gives up at
  // its deadline, and the login screen says what happened instead of "couldn't sign".
  it("says the extension didn't answer, and how to go on", async () => {
    const { handleLogin, LoginError } = await import("./login-flow");
    const { RemoteSignerTimeoutError } = await import("./signer-timeout");
    (window as { nostr?: unknown }).nostr = { getPublicKey: async () => "a".repeat(64), signEvent: async () => ({}) };
    authenticate.mockRejectedValueOnce(new RemoteSignerTimeoutError("Your signer didn't answer the sign-in request."));

    const failure = await handleLogin().catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(LoginError);
    expect((failure as InstanceType<typeof LoginError>).code).toBe("EXTENSION_FAILED");
    expect((failure as Error).message).toBe(
      "Your extension didn't answer. Open it, approve the request, and try again — or use your key.",
    );
  });
});
