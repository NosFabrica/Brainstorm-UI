/**
 * The relay and signer half of the Observer's morning schedule, a NIP-FB scheduled task
 * (`lib/scheduledTasks` holds the format and the edits, `lib/frontPage/observerSchedule`
 * its address). Reads fill the EventStore (docs/adr/0005).
 *
 * An edit is NIP-FB's Editing, on the user's NIP-65 write relays and nothing else (never
 * our fallback set, which the devices don't race on): read the newest copy to EOSE (or
 * the store's, when that is newer), change it, publish it back to the same relays. At least
 * half of them must answer the read and at least half must take the write (two of four,
 * one of two), or the edit fails: the devices claim each morning on those relays, and an
 * edit built without a claim one of them holds would, being newer, cancel that run. Half,
 * not more than half, so one relay that is down doesn't stop every edit of a reader with
 * four: a claim on only the two that didn't answer can be missed, and that morning's run
 * then repeats or is skipped, which is the smaller harm. With no relay list, or one naming
 * no write relay, nothing is written. Nor is anything written when the content doesn't
 * decrypt to a tag array.
 *
 * A read settles once half have answered, and a second for the rest (`requestNewestWithReach`'s
 * `enough`), not when the slowest is done. An edit within a minute of a read or a write that
 * half answered (`known`) builds on that, the store's copy, without reading again: the card
 * has just shown it, and each press on it is an edit.
 *
 * When the schedule names a runner (a public `p`, NIP-FB Runner: the reader's Brainstorm
 * Assistant), its private tags are NIP-44 between the reader and that key; with none, to
 * the reader themselves. Reads try each in turn, writes encrypt to whichever the new tags
 * name, so naming or clearing the runner re-encrypts.
 *
 * The decrypted schedule never goes to a log.
 */
import type { NostrEvent } from "nostr-tools";
import { eventStore } from "@/lib/eventStore";
import { PROFILE_RELAYS } from "@/lib/relays";
import { pool } from "@/lib/relayPool";
import { publishUntilEnough, refusesForGood } from "@/lib/publishQuorum";
import { beats, requestNewestWithReach } from "@/lib/relayRequest";
import { dedupeRelays, loadFreshRelayList, loadRelayList } from "@/lib/relayRouting";
import { OBSERVER_TASK, SCHEDULE_D, SCHEDULE_KIND, emptyObserverSchedule } from "@/lib/frontPage/observerSchedule";
import {
  privateTagsPeer,
  privateTagsReadPeers,
  withTaskName,
  withoutPublicClient,
  type TaskTags,
} from "@/lib/scheduledTasks";
import { decodePrivateTags } from "@/lib/agentKeys";
import { holdSchedule, onForgetSchedules } from "@/lib/frontPage/heldSchedule";
import {
  activeAccount,
  encryptFor,
  hasExternalSigner,
  signAs,
  signingFailure,
  type PublishOutcome,
} from "@/accounts/signing";
import { classifySignerError, type SignerErrorKind } from "@/accounts/signer-errors";
import { NoUnlockPathError } from "@/accounts/local-signer";
import type { BrainstormAccount } from "@/accounts/metadata";

/**
 * What reading an event's tags came to:
 * - `ready`: both sides, the private ones decrypted.
 * - `unreadable`: this Account can't read it (someone else's, a ciphertext its key doesn't
 *   open, or plaintext that isn't a tag array). It stays that way, so it is remembered.
 * - `failed`: the signer didn't decrypt (a bunker that timed out, an extension prompt
 *   dismissed). Worth asking again, so it isn't remembered.
 */
export type ScheduleRead =
  { status: "ready"; tags: TaskTags } | { status: "unreadable" } | { status: "failed"; error: string };

/**
 * Settled reads by event id (a schedule this session wrote, or already read, isn't
 * decrypted again: an extension or bunker asks its user each time), and the reads still
 * out, so a second ask for the same event joins the first. Only ever filled with the
 * author's own event, read with their own key.
 */
const settled = new Map<string, ScheduleRead>();
const pending = new Map<string, Promise<ScheduleRead>>();
const MAX_HELD = 16;
// Sign-out forgets them, with the held schedules (`clearHydratedStore`).
onForgetSchedules(() => {
  settled.clear();
  known.clear();
});

/** At least half of `n`: one of one, one of two, two of three, two of four. */
const half = (n: number) => Math.max(1, Math.ceil(n / 2));

/** How long a read or write that half the write relays answered stands in for the next edit's read. */
const KNOWN_FOR_MS = 60_000;

/**
 * Per author: the write relays the last read or write that at least half of them answered
 * went to, when, and the newest copy it came to (none: they said there is none). An edit
 * within KNOWN_FOR_MS of it builds on that copy, or the store's when newer, instead of
 * reading again. Any failed edit forgets it, so the next one reads.
 */
const known = new Map<string, { relays: string[]; at: number; newest: NostrEvent | undefined }>();

function remember(id: string, read: ScheduleRead) {
  settled.set(id, read);
  if (settled.size > MAX_HELD) settled.delete(settled.keys().next().value!);
}

/** The schedule's filter: one author's one event. */
export function scheduleFilter(pubkey: string) {
  return { kinds: [SCHEDULE_KIND], authors: [pubkey], "#d": [SCHEDULE_D] };
}

/** When the relays last answered the schedule's read, per author (ms). */
const answeredAt = new Map<string, number>();

/**
 * When the relays last answered for `pubkey`'s schedule (ms): at least half of their write
 * relays (or, with no relay list, of those asked) reached EOSE. Null before any did. A read
 * that timed out isn't an answer, so it never moves this: what a missed-run warning rests on.
 */
export function scheduleCheckedAt(pubkey: string): number | null {
  return answeredAt.get(pubkey) ?? null;
}

/**
 * The user's morning schedule into the store: the ask behind `useObserverSchedule`. Always
 * the relays, never only the store's copy: what a device wrote this morning (its `ran`) is
 * the point of reading it, and a copy kept from yesterday would read as a missed morning.
 * Read to EOSE on their write relays (and the profile floor), newest wins, and the time is
 * recorded only when at least half of the write relays answered (`scheduleCheckedAt`).
 */
export async function loadObserverSchedule(pubkey: string, timeoutMs = 6000): Promise<NostrEvent | undefined> {
  const list = await loadRelayList(pubkey, { timeoutMs: Math.min(timeoutMs, 2500) }).catch(() => null);
  const write = dedupeRelays(list?.write ?? []);
  const relays = dedupeRelays([...write, ...PROFILE_RELAYS]);
  // Settled by their own relays: a fallback relay that is slow or down keeps looking in
  // the background, and a copy only it holds lands in the store when it comes.
  const counted = write.length ? write : relays;
  const { newest, reach } = await requestNewestWithReach(relays, scheduleFilter(pubkey), timeoutMs, {
    settleOn: write,
    enough: half(counted.length),
  });
  if (reach.answered.filter((url) => counted.includes(url)).length >= half(counted.length)) {
    answeredAt.set(pubkey, Date.now());
    if (write.length) known.set(pubkey, { relays: write, at: Date.now(), newest });
  }
  return newest ?? (eventStore.getReplaceable(SCHEDULE_KIND, pubkey, SCHEDULE_D) as NostrEvent | undefined);
}

/**
 * The private tags, decrypted with each key they may be written with in turn
 * (`privateTagsReadPeers`): the single valid runner the event names (NIP-FB, Runner: the
 * tags are then NIP-44 between the reader and it), else the reader; then the other keys in
 * a public `p`; then the reader. A peer that doesn't open it hands on to the next.
 *
 * What stops the loop is what holds for every peer: the reader dismissed our own unlock, a
 * key here that can't be unlocked, a signer gone quiet (`timeout`), missing, answering as
 * someone else or asking us to slow down, and a NIP-07 extension's own "no", which is the
 * reader's. A NIP-46 bunker (or Amber) reports a decrypt it couldn't do with that peer as an
 * error, often worded as a rejection: the next peer is tried, and when none opens it, the
 * read failed (worth asking again), never "unreadable".
 */
async function readOnce(account: BrainstormAccount, event: NostrEvent): Promise<ScheduleRead> {
  const publicTags = event.tags.filter((t) => t[0] !== "d");
  if (!event.content) return { status: "ready", tags: { public: publicTags, private: [] } };
  if (!account.nip44) return { status: "unreadable" };
  let signerFailure: unknown = null;
  for (const peer of privateTagsReadPeers(publicTags, account.pubkey)) {
    let plain: string;
    try {
      plain = await account.nip44.decrypt(peer, event.content);
    } catch (error) {
      const kind = classifySignerError(error);
      // They declined to unlock: the caller keeps it locked.
      if (kind === "cancelled") throw error;
      // A key held here with no way to unlock it in this browser now: that can change (a
      // prompt installed, a password set), so it is asked again, never remembered.
      if (error instanceof NoUnlockPathError) {
        return { status: "failed", error: "Your key couldn't be unlocked in this browser." };
      }
      // A key held here that can't open it with this peer, or a signer that tried and
      // couldn't: the next peer may.
      if (!hasExternalSigner(account) || kind === "bad-payload") continue;
      if (STOPS_EVERY_PEER.has(kind) || (kind === "declined" && account.type === "extension")) {
        return { status: "failed", error: signingFailure(error, "Your signer didn't decrypt the schedule.").error! };
      }
      // A bunker's answer for this peer: the next one may open it.
      signerFailure = error;
      continue;
    }
    const read = typeof plain === "string" ? decodePrivateTags(plain) : null;
    if (read) return { status: "ready", tags: { public: publicTags, private: read } };
  }
  if (signerFailure !== null) {
    return {
      status: "failed",
      error: signingFailure(signerFailure, "Your signer didn't decrypt the schedule.").error!,
    };
  }
  return { status: "unreadable" };
}

/** Signer answers that hold whatever the peer: asking with the next one only asks again. */
const STOPS_EVERY_PEER = new Set<SignerErrorKind>(["timeout", "missing", "wrong-account", "rate-limited"]);

/** The read of `eventId` this session already settled, if it has: no signer asked. */
export function heldSchedule(eventId: string): ScheduleRead | undefined {
  return settled.get(eventId);
}

/**
 * The event's tags, both sides: its public ones (without `d`) and its private ones,
 * decrypted (none when the content is empty). Never guessed at, so never rewritten from a
 * guess. One decrypt per event: a read already out is joined, a settled one reused, and
 * only a signer failure is asked again. Rethrows a declined unlock.
 */
export function readSchedule(account: BrainstormAccount, event: NostrEvent): Promise<ScheduleRead> {
  if (event.pubkey !== account.pubkey) return Promise.resolve({ status: "unreadable" });
  const held = settled.get(event.id);
  if (held) {
    // One this session signed is settled before the relays answer, and held for the print job
    // only once most took it: read again (a retry, the next edit), it is the schedule.
    if (held.status === "ready") holdSchedule(event.pubkey, event.created_at, held.tags);
    return Promise.resolve(held);
  }
  const out = pending.get(event.id);
  if (out) return out;
  const read = readOnce(account, event).then(
    (result) => {
      pending.delete(event.id);
      if (result.status !== "failed") remember(event.id, result);
      // What the print job reads the account's shared choices from (publishing).
      if (result.status === "ready") holdSchedule(event.pubkey, event.created_at, result.tags);
      return result;
    },
    (error) => {
      pending.delete(event.id);
      throw error;
    },
  );
  pending.set(event.id, read);
  return read;
}

/**
 * What a save came to; on success, the event it wrote (or, for a change that was none, the
 * copy it made sure most relays hold). `retryable`: trying again may work (a relay or the
 * relay list didn't answer, too few took it); otherwise it won't until something changes.
 */
export type ScheduleSave = PublishOutcome & {
  doc?: TaskTags;
  id?: string;
  createdAt?: number;
  retryable?: boolean;
  /** `existingOnly` and most write relays said there is no schedule: nothing was written. */
  absent?: boolean;
  /** The write relays that said they never take this kind of event: left out of the count. */
  refusing?: string[];
};

/**
 * The user's NIP-65 write relays (all of them, nothing added), from a fresh read of their
 * relay list: a held copy from before they added a relay would count the quorum short.
 * `none` when the list names no write relay or there is no list; `unavailable` when it
 * couldn't be loaded.
 */
async function writeRelaysOf(
  pubkey: string,
): Promise<{ status: "ok"; relays: string[] } | { status: "none" } | { status: "unavailable" }> {
  const read = await loadFreshRelayList(pubkey).catch(() => ({ status: "unavailable" }) as const);
  if (read.status !== "found") return read;
  const write = dedupeRelays(read.list.write);
  return write.length ? { status: "ok", relays: write } : { status: "none" };
}

/** Whether `relay` has asked for a login (NIP-42) before it takes a write, and has had none. */
function awaitsLogin(relay: ReturnType<typeof pool.relay>): boolean {
  let asked = false;
  relay.authRequiredForPublish$.subscribe((yes) => (asked = yes)).unsubscribe();
  return asked && !relay.authenticated;
}

/**
 * Publishes `event` to `relays` until `need` take it, all at once. A relay's own wait ends
 * just before ours, so what it came to is what is kept, not a bare "timed out".
 */
function publishTo(relays: string[], event: NostrEvent, need: (refusing: number) => number) {
  return publishUntilEnough(
    relays,
    async (url) => {
      const relay = pool.relay(url);
      const out = await relay.publish(event, { timeout: 7500 }).then(
        (r) => ({ ok: r.ok, from: url, message: r.message }),
        (e: unknown) => ({ ok: false, from: url, message: e instanceof Error ? e.message : String(e) }),
      );
      // Refused with `auth-required`, the relay library holds the event for a login and then
      // says only that time ran out. No login came (services/relayAuth makes one when the
      // signer lets it): said as the refusal it is.
      if (out.ok || !awaitsLogin(relay)) return out;
      return { ...out, message: `auth-required: no login was made (${out.message || "no answer"})` };
    },
    { need, timeoutMs: 8000 },
  );
}

/**
 * Rewrites the schedule as `change(current)`: every tag `change` leaves alone stays as
 * it was, on its side (public or private). Fails, writing nothing, without write relays,
 * when fewer than half of them answered the read, when the newest copy can't be read, or
 * when `change` refuses (it throws on a time that isn't one); and fails when fewer than half
 * took the write. Succeeds, signing nothing, when `change` hands back the tags it was
 * given, once the copy it read is on at least half of them (republished, as it is, to
 * those that lack it); that copy is then the `doc` it answers with, with no `id` when
 * nothing was sent. `claim` and `ran` are only ever carried over; a public `client` tag is
 * the one tag dropped. Edits run one after another, never two at once, each as the account
 * active when it was asked: another one active at its turn writes nothing.
 *
 * `existingOnly`: a change to a schedule the account has, never a reason to make one. With
 * none on most write relays it succeeds as `absent`, asking the signer nothing (a choice the
 * schedule only carries, like publishing, stays in this browser until there is one).
 */
export function updateObserverSchedule(
  change: (doc: TaskTags) => TaskTags,
  { existingOnly = false }: { existingOnly?: boolean } = {},
): Promise<ScheduleSave> {
  // One edit at a time, whoever asks (the card, the pickers): two edits read at once would
  // build on the same copy and sign the same `created_at`, and the relays would keep one.
  // Each waits for the one before it, so it reads (from the store, at least) what that one
  // wrote. A failed edit doesn't stop the next. Whose edit it is is fixed now: a switch while
  // it waits must not write this account's change into another's schedule.
  const asker = activeAccount()?.pubkey ?? null;
  const run = editQueue.then(async () => {
    const out = await updateNow(change, asker, existingOnly, true);
    // Built on the copy shown, it changed nothing, so whether most relays hold that copy is
    // the question: asked of the relays (`sentBy`), which only a read says.
    if (out === READ_AGAIN) return updateNow(change, asker, existingOnly, false);
    if (!out.success) known.delete(asker ?? "");
    return out;
  });
  editQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** The last edit asked for: the next one starts when it has settled. */
let editQueue: Promise<void> = Promise.resolve();

/** An edit built on the copy known, that changed nothing: read the relays and run it again. */
const READ_AGAIN = Symbol("read again");

async function updateNow(
  change: (doc: TaskTags) => TaskTags,
  asker: string | null,
  existingOnly: boolean,
  useKnown: false,
): Promise<ScheduleSave>;
async function updateNow(
  change: (doc: TaskTags) => TaskTags,
  asker: string | null,
  existingOnly: boolean,
  useKnown: boolean,
): Promise<ScheduleSave | typeof READ_AGAIN>;
async function updateNow(
  change: (doc: TaskTags) => TaskTags,
  asker: string | null,
  existingOnly: boolean,
  useKnown: boolean,
): Promise<ScheduleSave | typeof READ_AGAIN> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  if (account.pubkey !== asker) {
    return { success: false, error: "You've switched accounts since, so nothing was changed." };
  }
  try {
    const recent = known.get(account.pubkey);
    const fresh = useKnown && recent && Date.now() - recent.at < KNOWN_FOR_MS ? recent : null;
    const found = fresh ? ({ status: "ok", relays: fresh.relays } as const) : await writeRelaysOf(account.pubkey);
    if (found.status === "unavailable") {
      return {
        success: false,
        retryable: true,
        error: "Couldn't load your relay list, so nothing was changed. Try again.",
      };
    }
    if (found.status === "none") {
      return {
        success: false,
        error:
          "Your relay list has no write relays, so your other devices wouldn't get this. Add write relays to your relay list, then try again.",
      };
    }
    const relays = found.relays;
    const need = half(relays.length);
    // Known: the store holds what the relays last said (and anything this session wrote since).
    const {
      newest: fetched,
      reach,
      sentBy,
    } = fresh
      ? { newest: fresh.newest, reach: { asked: relays, answered: relays }, sentBy: undefined }
      : await requestNewestWithReach(relays, scheduleFilter(account.pubkey), 6000, { enough: need });
    // "Nothing there" means no schedule only when at least half of them said so.
    if (reach.answered.length < need) {
      return {
        success: false,
        retryable: true,
        error: `Only ${reach.answered.length} of your ${relays.length} write relays answered, so nothing was changed. Try again.`,
      };
    }
    if (!fresh) known.set(account.pubkey, { relays, at: Date.now(), newest: fetched });
    // The store can hold a newer copy than the relays that answered (one this session
    // just wrote): rewriting from the older read would undo it.
    const held = eventStore.getReplaceable(SCHEDULE_KIND, account.pubkey, SCHEDULE_D) as NostrEvent | undefined;
    const newest = held && beats(held, fetched) ? held : fetched;

    let doc: TaskTags;
    if (newest) {
      const read = await readSchedule(account, newest);
      if (read.status === "failed") return { success: false, error: read.error };
      if (read.status !== "ready")
        return { success: false, error: "Couldn't read your schedule, so nothing was changed." };
      doc = read.tags;
    } else if (existingOnly) {
      return { success: true, absent: true };
    } else {
      doc = emptyObserverSchedule();
    }

    let changed: TaskTags;
    try {
      changed = change(doc);
    } catch (err) {
      return { success: false, error: err instanceof RangeError ? err.message : "That change can't be made." };
    }
    // No change (`change` handed back what it was given, as confirming the time shown
    // does): nothing to sign, and when `cron` was set stays. But the newest copy may be one
    // most relays never took (a save that reached one of three, retried): then it goes, the
    // same event, to the relays that lack it, and the quorum holds for it as for an edit.
    if (changed === doc) {
      if (fresh && newest) return READ_AGAIN;
      if (!newest) return { success: true };
      const holding = (sentBy?.[newest.id] ?? []).filter((url) => reach.answered.includes(url));
      // No `id`: nothing was sent. The schedule it is, all the same, or a caller takes it for none.
      if (holding.length >= need) return { success: true, doc };
      const missing = relays.filter((url) => !holding.includes(url));
      const { accepted, failed } = await publishTo(
        missing,
        newest,
        (refused) => half(relays.length - refused) - holding.length,
      );
      const total = holding.length + accepted.length;
      // As for an edit: a relay that never takes this kind is no part of "at least half".
      const refusing = failed.filter(refusesForGood).map((f) => f.from);
      const rest = relays.length - refusing.length;
      if (total < half(rest)) {
        return {
          success: false,
          // With none that would take it, sending it again changes nothing.
          retryable: rest > 0,
          accepted: total,
          total: relays.length,
          ...(refusing.length > 0 ? { refusing } : {}),
          error:
            rest === 0
              ? `None of your ${relays.length} write relays take this kind of event, so your other devices wouldn't get this. Add a general relay to your relay list, then try again.`
              : refusing.length > 0
                ? `Your last change is on only ${total} of the ${rest} write relays that take this kind of event (${refusing.length} of your ${relays.length} never do), so your devices may not see it. Try again.`
                : `Your last change is on only ${total} of your ${relays.length} write relays, so your devices may not see it. Try again.`,
        };
      }
      eventStore.add(newest);
      return {
        success: true,
        relay: holding[0] ?? accepted[0],
        accepted: total,
        total: relays.length,
        doc,
        id: newest.id,
        createdAt: newest.created_at,
        ...(refusing.length > 0 ? { refusing } : {}),
      };
    }
    // `task` is required: a copy that lost it gets the one its `d` fixes. A public
    // `client` tag (Amethyst used to add one) is dropped: NIP-FB says to keep every tag but
    // `d` private (SHOULD), and this one would say which app they schedule with.
    const next = withoutPublicClient(withTaskName(changed, OBSERVER_TASK));

    // Always the JSON, `[]` included: NIP-44 can't encrypt an empty string. To the runner
    // the schedule names, so it reads them too, else to self (NIP-FB, Runner): naming or
    // clearing the runner re-encrypts.
    const peer = privateTagsPeer(next, account.pubkey);
    const ciphertext = await encryptFor(account, peer, JSON.stringify(next.private));
    if (!ciphertext) return { success: false, error: "Could not encrypt" };

    const now = Math.floor(Date.now() / 1000);
    // `d`, then the public tags as they were, less any `client` (`signAs` adds none to this kind).
    const signed = await signAs(account, {
      kind: SCHEDULE_KIND,
      tags: [["d", SCHEDULE_D], ...next.public],
      content: ciphertext,
      // Past the copy we read, so relays keep this one even when this clock lags.
      created_at: newest ? Math.max(now, newest.created_at + 1) : now,
    });
    remember(signed.id, { status: "ready", tags: next });

    const { accepted, failed } = await publishTo(relays, signed, (refused) => half(relays.length - refused));
    // A relay that says it never takes this kind can't hold the schedule whatever is sent, so
    // it is no part of "at least half": the count is of the relays that would take it.
    const refusing = failed.filter(refusesForGood).map((f) => f.from);
    const needOfRest = half(relays.length - refusing.length);
    // Not into the store unless it took: a write the reader is told failed shouldn't show
    // as saved, and their edit stays to save again (the relays that did take it hand it
    // to the next read, which builds on it).
    if (accepted.length < needOfRest) {
      // A relay that took it hands it back, and the page then shows it as the schedule: a
      // paper printed here reads the same one. Taken by none, it is nowhere, and is not.
      if (accepted.length > 0) holdSchedule(account.pubkey, signed.created_at, next);
      const rest = relays.length - refusing.length;
      // Every one of them refuses the kind: sending it again changes nothing.
      if (rest === 0) {
        return {
          success: false,
          accepted: 0,
          total: relays.length,
          refusing,
          error: `None of your ${relays.length} write relays take this kind of event, so your other devices wouldn't get this. Add a general relay to your relay list, then try again.`,
        };
      }
      const short = failed.find((f) => !refusesForGood(f));
      return {
        success: false,
        retryable: true,
        accepted: accepted.length,
        total: relays.length,
        ...(refusing.length > 0 ? { refusing } : {}),
        error:
          refusing.length > 0
            ? `Only ${accepted.length} of the ${rest} write relays that take this kind of event took the change (${refusing.length} of your ${relays.length} never do). Try again.`
            : accepted.length
              ? `Only ${accepted.length} of your ${relays.length} write relays took the change. Try again.`
              : `None of your write relays took the change${short?.message ? ` (${short.message})` : ""}. Try again.`,
      };
    }
    eventStore.add(signed);
    holdSchedule(account.pubkey, signed.created_at, next);
    known.set(account.pubkey, { relays, at: Date.now(), newest: signed });
    return {
      success: true,
      relay: accepted[0],
      accepted: accepted.length,
      total: relays.length,
      doc: next,
      id: signed.id,
      createdAt: signed.created_at,
      ...(refusing.length > 0 ? { refusing } : {}),
    };
  } catch (err) {
    return signingFailure(err, "Failed to sign");
  }
}
