/**
 * One answer to "who signs this?": the Active Account.
 *
 * v1 guessed — it preferred a stored local key, then `window.nostr`, at every
 * call site. Guessing is what let an extension sign a local Account's kind-3 and
 * overwrite the extension identity's real follow list. Here the Signer comes from
 * the Account the user chose, so there is nothing left to guess.
 */
import type { NostrEvent } from "applesauce-core/helpers/event";
import type { EventTemplate } from "applesauce-accounts";

import { accountManager } from "@/accounts";
import { LocalAccount } from "./local-account";
import { isUnlockCancelled } from "./local-signer";
import { classifySignerError } from "./signer-errors";
import type { BrainstormAccount } from "./metadata";

/** Thrown where an event must be signed and no Account is active. */
export class NoSignerError extends Error {
  constructor(message = "No signer available. Please sign in again.") {
    super(message);
    this.name = "NoSignerError";
  }
}

/** What a caller builds: the signer stamps `pubkey`, `id` and `sig` itself. */
export type UnsignedTemplate = Omit<EventTemplate, "created_at"> & { created_at?: number };

/**
 * What every publish path reports. `cancelled` is the one case a caller must not
 * dress up as a failure: the user was asked to unlock and said no, so there is
 * nothing to tell them they don't already know.
 */
export type PublishOutcome = {
  success: boolean;
  error?: string;
  cancelled?: boolean;
  /** Nobody asked for this publish and the Account is Locked, so it waits for a later load. */
  deferred?: boolean;
  /** The remote signer never answered — a person has to open or re-pair it. */
  signerUnreachable?: boolean;
  /** The signer said no, or answered as another profile: asking again on a timer only asks again. */
  declined?: boolean;
  relay?: string;
  accepted?: number;
  total?: number;
};

/** Turn a thrown signing error into an outcome, keeping a deliberate cancel silent. */
/**
 * A remote signer that has gone away is discovered here and nowhere else.
 *
 * NIP-46 carries no revocation signal: Amber's "Reset Bunker" mints a new
 * per-connection key and "Delete application" drops the pairing, and in both
 * cases the stored `remote` becomes a pubkey nobody listens on without a word.
 * So the first anyone hears of it is a signature that never comes back — and
 * that moment is the only one where the diagnosis is certainly right, which is
 * why it belongs here rather than in a probe that goes looking.
 *
 * The library's own message names the symptom and stops. This names the cause and
 * where to go.
 */
const SIGNER_SILENT =
  "Your signer didn't answer. Open it and check for a pending request — or connect it again from your account menu.";

const SIGNER_DECLINED = "Your signer declined the request.";

/** NIP-07 has no "profile changed" event: the first anyone hears of a switch is a signature by someone else. */
const SIGNER_OTHER_PROFILE =
  "Your signer is on a different profile than this account. Switch back to it in your signer, then try again.";

/**
 * What a failed signer request means for whoever asked — a publish here, an open
 * in the DM engine (services/dm) — decided once, from `classifySignerError`.
 */
export type SignerFailure =
  /** The reader dismissed our own unlock prompt. */
  | "cancelled"
  /** No answer in time: worth asking again, once someone opens the signer. */
  | "unreachable"
  /** No signer to ask: the extension isn't in this browser (yet). */
  | "missing"
  /** The signer said no. */
  | "refused"
  /** It failed without asking anyone (Alby locked since the page enabled it). */
  | "failed"
  /** The signer answered as another profile. */
  | "wrong-account"
  /** The payload, not the signer: it will never open. */
  | "broken"
  /** The signer asked us to slow down: a pace, never a fault. */
  | "rate-limited";

/**
 * `heldHere`: a key held on this device, which can't say no — once unlocked,
 * any failure that isn't a pace or a profile mix-up is the payload's.
 */
export function signerFailure(error: unknown, { heldHere = false }: { heldHere?: boolean } = {}): SignerFailure {
  const kind = classifySignerError(error);
  if (kind === "cancelled") return "cancelled";
  if (kind === "timeout") return "unreachable";
  if (kind === "missing") return "missing";
  if (kind === "rate-limited") return "rate-limited";
  if (kind === "wrong-account") return "wrong-account";
  if (heldHere || kind === "bad-payload") return "broken";
  // Only a "no" is a no: anything else failed without asking anyone, and calling it
  // a decline told the reader they had refused a prompt they never saw.
  return kind === "declined" ? "refused" : "failed";
}

export function signingFailure(error: unknown, fallback = "Signing failed"): PublishOutcome {
  const failure = signerFailure(error);
  if (failure === "cancelled") return { success: false, cancelled: true };
  // Flagged, not just worded: a signer that has gone quiet is waiting on a person
  // to open or re-pair it, so a caller with a retry timer must stop rather than
  // re-ask every few seconds — each attempt burning another 30s deadline.
  if (failure === "unreachable") {
    return { success: false, error: SIGNER_SILENT, signerUnreachable: true };
  }
  if (failure === "wrong-account") return { success: false, error: SIGNER_OTHER_PROFILE, declined: true };
  // Amber's clipboard flow rejects with a bare string, not an Error.
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : fallback;
  if (failure === "refused") return { success: false, error: message || SIGNER_DECLINED, declined: true };
  return { success: false, error: message };
}

/**
 * What to tell someone whose publish threw: null for a cancel (they know), the
 * signer's own words when it said no, answered as another profile or went
 * quiet, and `network` for anything else — never "check your connection" for
 * a request they just declined.
 */
export function signingProblem(error: unknown, network: string): string | null {
  const outcome = signingFailure(error, "");
  if (outcome.cancelled) return null;
  return (outcome.declined || outcome.signerUnreachable) && outcome.error ? outcome.error : network;
}

/** The Account every user-published event is signed by, or undefined when signed out. */
export function activeAccount(): BrainstormAccount | undefined {
  return accountManager.active;
}

/** The Active Account, for paths that have nothing to publish without one. */
export function requireActiveAccount(): BrainstormAccount {
  const account = accountManager.active;
  if (!account) throw new NoSignerError();
  return account;
}

/** NIP-89: which app published an event. */
export const CLIENT_TAG: readonly [string, string] = ["client", "Brainstorm"];

/**
 * Auth proofs (NIP-98, Blossom, NIP-42) are never published, so signAs adds no
 * client tag (the Brainstorm login builds its own, on purpose: see
 * loginTemplate). Nor does a NIP-59 seal (13): its tags MUST be empty, because
 * anything in them travels to the recipient beside the message. Nor does a
 * NIP-FB scheduled task (34817), whose only public tag is its `d`.
 */
const UNTAGGED_KINDS = new Set([13, 22242, 24242, 27235, 34817]);

/** Replace any existing client tag with ours. */
function withClientTag(tags: string[][]): string[][] {
  return [...tags.filter((t) => t[0] !== "client"), [...CLIENT_TAG]];
}

/** Sign as `account`, stamped with our client tag. A Locked local key unlocks on the way through. */
export function signAs(account: BrainstormAccount, template: UnsignedTemplate): Promise<NostrEvent> {
  const tags = UNTAGGED_KINDS.has(template.kind) ? template.tags : withClientTag(template.tags);
  return account.signEvent({ created_at: Math.floor(Date.now() / 1000), ...template, tags });
}

/**
 * NIP-44 encrypt to the Account's own key. Through the Account, never
 * `window.nostr` — reaching for the extension directly silently fails for a
 * remote signer, and signs as the wrong identity when both are present.
 *
 * An extension switched to another profile seals this to the wrong key without
 * an error — nothing in NIP-07 says which key it used. What stops that copy is the
 * signature every caller puts on it next (`signAs` → `SignerMismatchError`), so
 * a ciphertext from here must never be kept or sent unsigned.
 */
export async function encryptToSelf(account: BrainstormAccount, plaintext: string): Promise<string | null> {
  return encryptFor(account, account.pubkey, plaintext);
}

/**
 * NIP-44 encrypt from the Account to `peer` (itself, or another key both sides read with,
 * such as the reader's Brainstorm Assistant). Through the Account, as `encryptToSelf`. An
 * extension on another profile seals it with the wrong key here too: a signed event
 * catches that, and a ciphertext sent unsigned (to Brainstorm's server, for the Assistant's
 * keys) fails to open there, since the server opens it only as the owner's.
 */
export async function encryptFor(account: BrainstormAccount, peer: string, plaintext: string): Promise<string | null> {
  try {
    return (await account.nip44?.encrypt(peer, plaintext)) ?? null;
  } catch (error) {
    // "They declined to unlock" is not "this key can't encrypt" — let the caller
    // abandon the action instead of reporting that the encryption failed.
    if (isUnlockCancelled(error)) throw error;
    return null;
  }
}

/** Inverse of `encryptToSelf`. Null when this Account can't read it. */
export async function decryptFromSelf(account: BrainstormAccount, ciphertext: string): Promise<string | null> {
  try {
    return (await account.nip44?.decrypt(account.pubkey, ciphertext)) ?? null;
  } catch (error) {
    if (isUnlockCancelled(error)) throw error;
    return null;
  }
}

/**
 * Whether this Account can sign without raising the Recovery-password modal. A
 * Locked local key is asked to unlock from its Unlock cache — silent, ~ms, and
 * the only way to find out. Extension and bunker Accounts may prompt in their own
 * app, which their users expect and their signers normally remember. Background
 * work asks first and skips when the answer is no, so nothing the user didn't
 * start can ever raise our modal.
 */
export function canSignSilently(account: BrainstormAccount): Promise<boolean> {
  if (!(account instanceof LocalAccount) || !account.locked) return Promise.resolve(true);
  return account.unlockSilently();
}

/**
 * Whether this Account can sign with nobody asked at all: a key held here that
 * opens without our modal. An extension or bunker shows its own prompt for
 * every request, so work the user didn't start — a sync riding on a page load —
 * waits for them to do something instead.
 */
export async function canSignUnasked(account: BrainstormAccount): Promise<boolean> {
  return !hasExternalSigner(account) && (await canSignSilently(account));
}

/**
 * Whether signing goes through an EXTERNAL signer (extension/bunker) that shows
 * its own approval prompt. Distinct from `canSignSilently`, which answers "will
 * OUR unlock modal appear" — extension accounts are "silent" by that measure
 * while still prompting in their own app. Copy that says "your signer will ask"
 * must key off this, not off canSignSilently.
 */
export function hasExternalSigner(account: BrainstormAccount): boolean {
  return !(account instanceof LocalAccount);
}
