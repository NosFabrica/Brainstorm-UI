/**
 * A list of the person's own that is one replaceable event, locked to their key: read, opened, locked
 * again and published whole (services/saves, services/savedSearches).
 *
 * An edit is made only to a list that was read: most of their relays answered, and the locked part
 * opened. Anything less stops it (`Stopped`), and the caller says so: publishing over a list we
 * couldn't read would wipe it.
 */
import type { NostrEvent } from "nostr-tools";
import { hasExternalSigner, signerFailure } from "@/accounts/signing";
import { identityHas } from "@/accounts/display";
import type { BrainstormAccount } from "@/accounts/metadata";
import { eventStore } from "@/lib/eventStore";
import { requestNewestWithReach } from "@/lib/relayRequest";
import { newestVersion } from "@/lib/replaceableDraft";
import { outboxRelays, relayListFromDb } from "@/lib/relayRouting";
import { PROFILE_RELAYS } from "@/lib/relays";
import { searchOnce } from "@/lib/searchOnce";
import { publishToRelays } from "@/services/nostr";

export type NotKept =
  /** Too few relays answered to know what is on it. */
  | "unread"
  /** Its locked part didn't open, or holds no list. */
  | "sealed"
  /** No relay took it. */
  | "unsent"
  /** More than one list can hold. */
  | "full"
  /** They said no to their signer, or closed the unlock. */
  | "declined"
  /** The signer didn't answer, or answered as someone else. */
  | "signer";
export type Failed = { success: false; why: NotKept };
export type KeepOutcome = { success: true } | Failed;

const READ_MS = 6000;
const INDEX_MS = 3000;
/** The most NIP-44 locks at once, in bytes. */
const MOST_BYTES = 65_535;
const ENOUGH = { need: 2, timeoutMs: 8000 };

export class Stopped extends Error {
  constructor(readonly why: NotKept) {
    super(why);
  }
}

/** Which of their lists: a kind, and its `d` where the kind has one. */
export interface ListAt {
  kind: number;
  d?: string;
}

/** The newest copy anywhere, and whether enough answered to say it is that, or that there is none. */
export async function newestOwn(
  me: string,
  { kind, d }: ListAt,
  held?: NostrEvent | null,
): Promise<{ event: NostrEvent | null; sure: boolean }> {
  const filter = { kinds: [kind], authors: [me], limit: 5, ...(d !== undefined && { "#d": [d] }) };
  const relays = await outboxRelays(me, PROFILE_RELAYS);
  const [own, index] = await Promise.all([
    requestNewestWithReach(relays, filter, READ_MS, { enough: Math.floor(relays.length / 2) + 1 }),
    searchOnce({ ...filter, search: "include:spam" }, { timeoutMs: INDEX_MS }),
  ]);
  const event = newestVersion(
    [own.newest, ...index.events, held, eventStore.getReplaceable(kind, me, d) as NostrEvent | undefined],
    kind,
    me,
    d,
  );
  const most = own.reach.answered.length * 2 > own.reach.asked.length;
  // None on the relays we asked is none at all only where those are known to be theirs, or the index has none either.
  const ours = !!event || !!relayListFromDb(me) || index.answered || identityHas(me, "createdInApp");
  return { event, sure: most && ours };
}

/** Locked the old way (NIP-04), as NIP-51 tells them apart. */
const isOldLock = (content: string): boolean => content.includes("?iv=");

/** The locked part, read by `parse`; null from it is no list, and so can't be added to. */
export async function unlockWith<T>(
  account: BrainstormAccount,
  content: string,
  parse: (plain: string) => T | null,
): Promise<T> {
  const cipher = isOldLock(content) ? account.nip04 : account.nip44;
  if (!cipher) throw new Stopped("sealed");
  const read = parse(await cipher.decrypt(account.pubkey, content));
  if (read === null) throw new Stopped("sealed");
  return read;
}

/** Locked as it was before (`was`): the app that wrote it may open no other. */
export async function lockAs(account: BrainstormAccount, plain: string, was: string): Promise<string> {
  if (new TextEncoder().encode(plain).length > MOST_BYTES) throw new Stopped("full");
  const cipher = isOldLock(was) ? account.nip04 : account.nip44;
  const content = await cipher?.encrypt(account.pubkey, plain);
  if (!content) throw new Stopped("sealed");
  return content;
}

export async function sendList(signed: NostrEvent): Promise<void> {
  if (!(await publishToRelays(signed, [], ENOUGH)).success) throw new Stopped("unsent");
}

export function whyNot(error: unknown, account: BrainstormAccount): Failed {
  if (error instanceof Stopped) return { success: false, why: error.why };
  const failure = signerFailure(error, { heldHere: !hasExternalSigner(account) });
  const why =
    failure === "cancelled" || failure === "refused"
      ? "declined"
      : failure === "broken" || failure === "failed"
        ? "sealed"
        : "signer";
  return { success: false, why };
}

/** Edits and openings of one list, one at a time: each starts from what the one before it left. */
export function turns(): <T>(task: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };
}
