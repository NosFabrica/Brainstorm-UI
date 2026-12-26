import { ContactsFactory } from "applesauce-common/factories";
import { MuteListFactory } from "applesauce-common/factories";
import type { NostrEvent as SignedEvent } from "nostr-tools";
import { verifySignature } from "@/lib/verifier";

import { publishToRelays, fetchOutboxRelayList } from "./nostr";
import { createdAtPast, isVersionOf, newestVersion } from "@/lib/replaceableDraft";
import { beats, requestAll, requestNewestRaw, requestNewestWithReach } from "@/lib/relayRequest";
import { PROFILE_RELAYS } from "@/lib/relays";
import { outboxRelays, outboxRelaysFromDb, relayHintFor, tagWithHint } from "@/lib/relayRouting";
import { eventStore } from "@/lib/eventStore";
import { isRelayUrl } from "@/config/tagging";
import { allowLocalRelay } from "@/lib/localNetwork";
import { identityHas } from "@/accounts/display";
import { activeAccount, signAs, signingFailure, type PublishOutcome } from "@/accounts/signing";
import type { BrainstormAccount } from "@/accounts/metadata";
import { ApiError, apiClient } from "@/services/api";
import { loadKnownFollowList, recordFollowList, knownFollowCount, countFollows } from "@/lib/followStore";
import { activeHasSession } from "@/accounts/session";
import { toast } from "@/hooks/use-toast";

/** POSTs the signed kind-3 so scoring sees it; true once the server has it. 429 is never retried. */
export async function ingestFollowList(signed: Record<string, unknown>): Promise<boolean> {
  if (!activeHasSession()) return false;
  const backoffMs = [600, 1500, 3000];
  for (let attempt = 0; attempt <= backoffMs.length; attempt++) {
    try {
      await apiClient.submitFollowList(signed);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 429) return false;
      if (attempt === backoffMs.length) return false;
      await new Promise((r) => setTimeout(r, backoffMs[attempt]));
    }
  }
  return false;
}

export interface NostrEvent {
  id?: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig?: string;
}

/** One of `pubkey`'s own lists of `kind`: anything else is never a base, whatever a relay or cache says. */
const isOwnList = (c: NostrEvent | null | undefined, pubkey: string, kind: number): c is NostrEvent =>
  isVersionOf(c as never, kind, pubkey) && Array.isArray(c!.tags);

/**
 * The copy an edit builds on: the newest of `pubkey`'s own lists among the
 * candidates (NIP-01). Not the longest — a device holding an older, longer
 * snapshot would republish it and bring back everyone unfollowed elsewhere
 * since. A list signed by anyone else is never a candidate.
 */
const newestOwn = (candidates: (NostrEvent | null | undefined)[], pubkey: string, kind: number) =>
  newestVersion(candidates as never, kind, pubkey) as NostrEvent | null;

/**
 * Edits to one list, one at a time. Each reads its base only once the one
 * before it has published, so a follow and a quick unfollow can't both read
 * the list as it was before either: the unfollow used to see nobody to remove,
 * do nothing, and lose to the follow landing after it.
 */
const listQueues = new Map<string, Promise<unknown>>();
function oneAtATime<T>(kind: number, pubkey: string, task: () => Promise<T>): Promise<T> {
  const key = `${kind}:${pubkey}`;
  const run = (listQueues.get(key) ?? Promise.resolve()).then(task, task);
  const tail = run.catch(() => undefined);
  listQueues.set(key, tail);
  void tail.then(() => {
    if (listQueues.get(key) === tail) listQueues.delete(key);
  });
  return run;
}

/** What this session last published per list: the next edit's base, whatever the relays have caught up on. */
const lastPublished = new Map<string, NostrEvent>();
const publishedKey = (kind: number, pubkey: string) => `${kind}:${pubkey}`;

/**
 * The newest kind-3 or kind-10000 across the user's write relays.
 *
 * The relay list is LOADED, not read from whatever happens to be in the store.
 * This read is the wipe guard's evidence — "we found no follow list" is what
 * lets a from-scratch kind-3 replace a real one — so asking the wrong relays
 * here is the most expensive miss in the app.
 */
async function fetchReplaceableEvent(pubkey: string, kind: number, timeoutMs = 10000): Promise<NostrEvent | null> {
  const relays = await outboxRelays(pubkey, PROFILE_RELAYS);
  // Every answer, not just the newest: `authors` is a request a relay may not
  // honour, and a newer list signed by someone else must not hide ours.
  const found = await requestAll(relays, { kinds: [kind], authors: [pubkey], limit: 5 }, timeoutMs);
  return newestOwn(found as NostrEvent[], pubkey, kind);
}

export async function fetchContactList(pubkey: string): Promise<NostrEvent | null> {
  return fetchReplaceableEvent(pubkey, 3);
}

/**
 * Did the relays actually answer, and does any of them hold a follow list for
 * this key? The ordinary reads can't say: `requestNewest` swallows a dead relay
 * and a timeout into the same empty answer as "asked, nothing there" — which is
 * why a brand-new key used to be indistinguishable from someone whose relays
 * were down, and got the confirmation dialog instead of a follow list (#72).
 *
 * `requestNewestWithReach` listens to the relays' own EOSE/ERROR frames, so
 * "five of five said no" arrives as a fact rather than as silence.
 *
 * The bar is a majority of the relays asked, not all of them: one relay that
 * habitually refuses (auth-required, rate-limited) would otherwise hand every
 * new user the dialog again, while one lone answer is too thin a basis for
 * writing a replaceable event. Measured against real relays, the healthy case
 * answers 5/5 in about 170ms and the offline case 0/2 in about 80ms.
 */
async function probeContactList(
  pubkey: string,
  relays: string[],
  timeoutMs = 6000,
): Promise<{ event: NostrEvent | null; provenAbsent: boolean }> {
  const { newest, reach } = await requestNewestWithReach(
    relays,
    { kinds: [3], authors: [pubkey], limit: 5 },
    timeoutMs,
  );
  const own = isOwnList(newest as NostrEvent | undefined, pubkey, 3);
  const event = own ? (newest as NostrEvent) : null;
  // A relay handing back someone else's list proves nothing about ours.
  return { event, provenAbsent: !newest && reach.answered.length * 2 > reach.asked.length };
}

export async function fetchMuteList(pubkey: string): Promise<NostrEvent | null> {
  return fetchReplaceableEvent(pubkey, 10000);
}

export function getFollowedPubkeys(contactList: NostrEvent | null): Set<string> {
  const set = new Set<string>();
  if (!contactList) return set;
  for (const tag of contactList.tags) {
    if (tag[0] === "p" && tag[1]) set.add(tag[1]);
  }
  return set;
}

export function getMutedPubkeys(muteList: NostrEvent | null): Set<string> {
  const set = new Set<string>();
  if (!muteList) return set;
  for (const tag of muteList.tags) {
    if (tag[0] === "p" && tag[1]) set.add(tag[1]);
  }
  return set;
}

/**
 * Resolve the current contact list to build a kind-3 edit on top of: the
 * newest copy signed by this key among {caller cache, fresh relay fetch,
 * persisted snapshot, this session's last publish}. `unsafe` when we can't
 * confirm a base AND the user is known to follow people — the caller MUST
 * abort rather than publish, or it would wipe the list.
 *
 * `unverifiedNew` is the residual hole `unsafe` can't see: nothing found
 * anywhere AND the floor is 0 AND the key was NOT minted in this app. That is
 * either a genuinely-new key or an existing user whose list we simply failed to
 * reach (fresh device, relays down, kind-10002 not loaded) — and the two are
 * indistinguishable from here, because a relay timeout and "no kind-3 exists"
 * both come back empty. Before concluding, we warm the outbox list (ingests the
 * kind-10002 into the eventStore, so the retry asks the user's REAL write
 * relays, not just the hardcoded PROFILE_RELAYS) and look once more. Still
 * nothing → the caller must NOT publish from scratch without explicit user
 * confirmation: a from-scratch kind-3 carries a newer created_at and would
 * replace whatever list actually exists.
 */
async function resolveContactBase(
  pubkey: string,
  cached?: NostrEvent | null,
): Promise<{ base: NostrEvent | null; known: number; unsafe: boolean; unverifiedNew: boolean }> {
  const known = knownFollowCount(pubkey);
  // Always the relays too: the caller's copy is the store's, which the device
  // restores at boot, so it can be as old as the last visit (as for mutes).
  const fresh = await fetchContactList(pubkey);
  const stored = loadKnownFollowList(pubkey)?.event as NostrEvent | undefined;
  const published = lastPublished.get(publishedKey(3, pubkey));
  let base = newestOwn([cached, fresh, stored, published], pubkey, 3);
  const mintedHere = identityHas(pubkey, "createdInApp");
  // Nothing found and no proof of what this key is: ask the relays in a way
  // that can tell "there is no list" from "nobody answered" (#72).
  let provablyNew = false;
  if (!base && !mintedHere) {
    try {
      await fetchOutboxRelayList(pubkey);
    } catch {
      /* best-effort warm */
    }
    base = newestOwn([await fetchContactList(pubkey), stored], pubkey, 3);
    if (!base) {
      // Store-only on purpose: the `fetchOutboxRelayList` above just put the
      // kind-10002 in the store, which is what makes this the user's REAL
      // write relays rather than the bootstrap set.
      const probe = await probeContactList(pubkey, outboxRelaysFromDb(pubkey, PROFILE_RELAYS));
      base = probe.event;
      provablyNew = probe.provenAbsent;
    }
  }
  // Unsafe = no usable base while this device knows the user follows people.
  // A base shorter than that count is not unsafe: if it is the newest copy, it
  // is the list (they unfollowed elsewhere), and an older snapshot would have
  // won the pick above had it been newer.
  const unsafe = !base && known > 0;
  const unverifiedNew = !base && known === 0 && !mintedHere && !provablyNew;
  return { base, known, unsafe, unverifiedNew };
}

const NOT_LOGGED_IN: PublishOutcome = { success: false, error: "Not logged in" };

/**
 * A follow publish can fail one way no other publish can: we couldn't confirm
 * whether this key already has a follow list somewhere. `needsBaseConfirmation`
 * means nothing was published and the caller must either retry later or ask the
 * user the one question only they can answer — "have you ever followed anyone
 * with this key?" — and re-call with `allowFromScratch: true`.
 */
export type FollowOutcome = PublishOutcome & {
  needsBaseConfirmation?: boolean;
  /**
   * On success, what reached the server: only `ingested` means it holds this list now. Its own
   * promise (it never rejects): the follow is out before the server has it, so only a caller that
   * then asks for a calculation waits for this.
   */
  followList?: Promise<FollowListDelivery>;
  /** On success, whom it changed: anyone who was that way already isn't here. */
  changed?: string[];
  /** On an unfollow, the tags it took off the list: what `FollowOptions.tags` puts back. */
  removed?: string[][];
};

/** `unchanged`: nothing new to publish, so nothing was sent and whether the server has the list is unknown. */
export type FollowListDelivery = "ingested" | "notIngested" | "unchanged";

export interface FollowOptions {
  /** The user explicitly confirmed this key has no prior follow list. */
  allowFromScratch?: boolean;
  /**
   * A verified kind-3 the caller already holds — e.g. one just recovered from a
   * user-named relay. Weighed as a base candidate, so the merge builds on it
   * even if the floor write silently failed (private mode) and relays are quiet.
   */
  cachedBase?: NostrEvent | null;
  /** `p` tags to follow by, where these were on the list before: the relay and the petname (NIP-02) come back with them. */
  tags?: string[][];
}

const UNCONFIRMED_BASE: FollowOutcome = {
  success: false,
  needsBaseConfirmation: true,
  error: "We couldn't confirm whether this key already has a follow list. Try again in a moment.",
};

/**
 * A follow, with a relay hint when we have one.
 *
 * NIP-02 is `["p", <pubkey>, <relay>, <petname>]`, and those hints are how
 * OTHER clients bootstrap routing for the people you follow — a reader with
 * your list and no kind-10002 for someone in it has nowhere else to look. We
 * consume hints everywhere and, until now, contributed none.
 *
 * `addContact` takes the hint from a pointer's first relay, so a bare pubkey
 * string (what this passed before) silently produced a bare tag.
 */
function contact(pubkey: string): string | { pubkey: string; relays: string[] } {
  const hint = relayHintFor(pubkey);
  return hint ? { pubkey, relays: [hint] } : pubkey;
}

/** A `p` tag naming this pubkey — how every follow and mute list is indexed. */
const isPTagFor = (pubkey: string) => (tag: string[]) => tag[0] === "p" && tag[1] === pubkey;

/**
 * The factory builds the tags; the base event stays ours.
 *
 * `applesauce-actions`' `FollowUser` is deliberately not used: its
 * `modifyContacts` races the store for a second and, on a miss, publishes a fresh
 * empty list over the user's real one — the wipe `resolveContactBase` exists to
 * prevent.
 */
async function publishContactList(
  account: BrainstormAccount,
  base: NostrEvent | null,
  build: (factory: ContactsFactory) => ContactsFactory,
): Promise<FollowOutcome> {
  try {
    const draft = await build(base ? ContactsFactory.modify(base as never) : ContactsFactory.create());
    const signed = await signAs(account, {
      kind: 3,
      tags: draft.tags,
      content: base?.content || "",
      created_at: createdAtPast(base),
    });
    const res = await publishToRelays(signed);
    if (res.success) {
      lastPublished.set(publishedKey(3, account.pubkey), signed as unknown as NostrEvent);
      recordFollowList(account.pubkey, signed, { authoritative: true });
      // Sent to the server at once, but not waited for here: `followList` is the gate for a
      // caller that triggers GrapeRank, which must run only once the server has them. Two
      // quick edits may overlap there: it keeps the newer list, whichever lands last.
      const followList = ingestFollowList(signed).then((took) => (took ? "ingested" : "notIngested"));
      // "Accepted" is a relay's OK frame, not proof our event is now the newest
      // kind-3 out there. Verify in the background and warn if it isn't.
      void verifyPublishedContactList(signed as unknown as NostrEvent);
      return { ...res, followList };
    }
    return res;
  } catch (e) {
    return signingFailure(e);
  }
}

/**
 * Post-publish check that our kind-3 actually became the user's newest contact
 * list on their write relays. If what they serve is older than what we
 * published, ours didn't land and the follows the user just made may not
 * stick — say so instead of leaving them to find out weeks later. A newer one
 * is another device's later edit, which is how it should be. Never throws; the
 * floor is NOT touched here (recordFollowList already stored our own signed
 * event).
 */
async function verifyPublishedContactList(published: NostrEvent): Promise<void> {
  try {
    // Give propagation a beat; an instant read mostly measures relay latency.
    await new Promise((r) => setTimeout(r, 3000));
    const newest = await fetchContactList(published.pubkey);
    if (!newest) return; // relays quiet — nothing to conclude
    if (newest.id && published.id && newest.id === published.id) return; // landed
    if (beats(newest as never, published as never)) return; // superseded by a later edit — fine
    toast({
      variant: "destructive",
      title: "Your follow list may not have saved",
      description:
        "A relay is still serving an older list. Check your follows in a moment and retry if anything is missing.",
    });
  } catch {
    /* best-effort */
  }
}

export async function followUser(
  targetPubkey: string,
  cachedContactList?: NostrEvent | null,
  opts: FollowOptions = {},
): Promise<FollowOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  if (account.pubkey === targetPubkey) return { success: false, error: "Cannot follow yourself" };
  return oneAtATime(3, account.pubkey, () => followNow(account, targetPubkey, cachedContactList, opts));
}

async function followNow(
  account: BrainstormAccount,
  targetPubkey: string,
  cachedContactList: NostrEvent | null | undefined,
  opts: FollowOptions,
): Promise<FollowOutcome> {
  const { base, unsafe, unverifiedNew } = await resolveContactBase(account.pubkey, cachedContactList);
  if (unsafe) {
    return { success: false, error: "Couldn't load your full follow list. Try again in a moment." };
  }
  if (unverifiedNew && !opts.allowFromScratch) return UNCONFIRMED_BASE;
  if (base) recordFollowList(account.pubkey, base); // remember the newest seen
  const baseTags = base?.tags ?? []; // confirmed new key (or user-confirmed): genuinely empty list

  if (baseTags.some(isPTagFor(targetPubkey))) return { success: true };

  return publishContactList(account, base, (f) => f.addContact(contact(targetPubkey)));
}

export async function unfollowUser(
  targetPubkey: string,
  cachedContactList?: NostrEvent | null,
): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  return oneAtATime(3, account.pubkey, () => unfollowNow(account, [targetPubkey], cachedContactList));
}

/** Unfollow any number of accounts in one signed kind-3. */
export async function unfollowPubkeys(targetPubkeys: string[]): Promise<FollowOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  return oneAtATime(3, account.pubkey, () => unfollowNow(account, targetPubkeys, null));
}

async function unfollowNow(
  account: BrainstormAccount,
  targetPubkeys: string[],
  cachedContactList: NostrEvent | null | undefined,
): Promise<FollowOutcome> {
  const { base, unsafe } = await resolveContactBase(account.pubkey, cachedContactList);
  if (unsafe || !base) {
    return { success: false, error: "Couldn't load your full follow list. Try again in a moment." };
  }
  recordFollowList(account.pubkey, base);

  const { tags } = base;
  const gone = [...new Set(targetPubkeys)].filter((pk) => tags.some(isPTagFor(pk)));
  if (!gone.length) return { success: true, changed: [] };

  const sent = await publishContactList(account, base, (f) => gone.reduce((acc, pk) => acc.removeContact(pk), f));
  return { ...withChanged(sent, gone), removed: tags.filter((t) => t[0] === "p" && gone.includes(t[1])) };
}

const withChanged = (outcome: FollowOutcome, changed: string[]): FollowOutcome =>
  outcome.success ? { ...outcome, changed } : outcome;

/**
 * Follow one or more accounts in a single signed kind-3 — used by the post-signup
 * onboarding. Safe by construction: merges the given pubkeys into the
 * authoritative base (empty for a brand-new account) and never shrinks an
 * existing list.
 */
export async function followPubkeys(targetPubkeys: string[], opts: FollowOptions = {}): Promise<FollowOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  const wanted = targetPubkeys.filter((pk) => /^[0-9a-f]{64}$/i.test(pk) && pk !== account.pubkey);
  if (!wanted.length) return { success: false, error: "No valid accounts to follow" };
  return oneAtATime(3, account.pubkey, () => followManyNow(account, wanted, opts));
}

async function followManyNow(
  account: BrainstormAccount,
  wanted: string[],
  opts: FollowOptions,
): Promise<FollowOutcome> {
  const { base, unsafe, unverifiedNew } = await resolveContactBase(account.pubkey, opts.cachedBase);
  if (unsafe) {
    return { success: false, error: "Couldn't load your full follow list. Try again in a moment." };
  }
  if (unverifiedNew && !opts.allowFromScratch) return UNCONFIRMED_BASE;
  if (base) recordFollowList(account.pubkey, base);
  const baseTags = base?.tags ?? [];
  const have = new Set(baseTags.filter((t) => t[0] === "p").map((t) => t[1]));
  const additions = [...new Set(wanted)].filter((pk) => !have.has(pk));
  if (!additions.length) return { success: true, followList: Promise.resolve("unchanged"), changed: [] };

  const was = new Map(opts.tags?.map((t) => [t[1], t]));
  return withChanged(
    await publishContactList(account, base, (f) =>
      additions.reduce((acc, pk) => {
        const [, , relay, petname] = was.get(pk) ?? [];
        return acc.addContact(relay ? { pubkey: pk, relays: [relay] } : contact(pk), petname);
      }, f),
    ),
    additions,
  );
}

export type RecoverFollowListOutcome =
  { found: true; event: NostrEvent; follows: number } | { found: false; error?: string };

/** `found: false` with no `error` — the relay answered and simply has no list. */
const RELAY_HAS_NO_LIST: RecoverFollowListOutcome = { found: false };

/**
 * Search ONE user-named relay for this Account's kind-3 — the recovery path out
 * of the "we couldn't find an existing follow list" dialog, for users who know
 * where their list lives. The relay is untrusted input, so the read bypasses
 * the event store and nothing is kept unless it survives `verifySignature` and was
 * signed by this Account.
 *
 * On success the list is recorded as the local floor and handed to the backend
 * (`ingestFollowList`, fire-and-forget) so scoring can run on real follows. It
 * is deliberately NOT rebroadcast to our relays — the caller resumes the merge
 * flow with it as `cachedBase`, and that publish puts the updated list out. A
 * verified kind-10002 found alongside it IS ingested, so the merge publish
 * reaches the Account's real write relays.
 */
export async function recoverFollowListFromRelay(
  pubkey: string,
  relayUrl: string,
  timeoutMs = 8000,
): Promise<RecoverFollowListOutcome> {
  const url = relayUrl.trim().replace(/\/+$/, "");
  if (!isRelayUrl(url)) {
    return { found: false, error: "That doesn't look like a relay address. It should start with wss://" };
  }
  // Typed by the reader — often their own Citrine or home relay, which is the point.
  allowLocalRelay([url]);

  const fetchKind = (kind: number) =>
    requestNewestRaw([url], { kinds: [kind], authors: [pubkey], limit: 5 }, timeoutMs);

  // The kind-10002 rides along on the same connection but never gates the
  // outcome — it only helps the later merge publish find the real write relays.
  const outboxRide = fetchKind(10002).catch(() => undefined);

  let event: NostrEvent | undefined;
  try {
    event = (await fetchKind(3)) as NostrEvent | undefined;
  } catch {
    return { found: false, error: "Couldn't reach that relay. Check the address and try again." };
  }
  if (!event) return RELAY_HAS_NO_LIST;

  // `authors` in the filter is a request, not a guarantee — the relay can
  // return anything. Only a list provably signed by this Account counts.
  if (!isVerifiedOwn(event, pubkey, 3)) {
    return { found: false, error: "That relay returned an invalid copy of your follow list, so we can't use it." };
  }

  recordFollowList(pubkey, event as never); // observed read — the floor only grows
  eventStore.add(event as never); // verified, so the shared store may have it now

  const outbox = (await outboxRide) as NostrEvent | undefined;
  if (outbox && isVerifiedOwn(outbox, pubkey, 10002)) eventStore.add(outbox as never);

  void ingestFollowList(event as never); // feed scoring early; no-session/429 handled inside

  return { found: true, event, follows: countFollows(event.tags) };
}

/** Cryptographically this Account's own event of the expected kind. */
function isVerifiedOwn(event: NostrEvent, pubkey: string, kind: number): boolean {
  try {
    return event.kind === kind && event.pubkey === pubkey && verifySignature(event as never);
  } catch {
    return false;
  }
}

/** `mutePubkey` touches only `p` tags — a kind-10000 also holds words and threads. */
async function publishMuteList(
  account: BrainstormAccount,
  base: NostrEvent,
  build: (factory: MuteListFactory) => MuteListFactory,
): Promise<FollowOutcome> {
  try {
    const draft = await build(MuteListFactory.modify(base as never));
    const signed = await signAs(account, {
      kind: 10000,
      tags: draft.tags,
      content: base.content || "",
      created_at: createdAtPast(base),
    });
    const res = await publishToRelays(signed);
    if (res.success) lastPublished.set(publishedKey(10000, account.pubkey), signed as unknown as NostrEvent);
    return res;
  } catch (e) {
    return signingFailure(e);
  }
}

/**
 * The newest mute list in sight: the relays' and the caller's, whichever is newer.
 *
 * The caller's is never the base on its own. It is whatever the store holds,
 * and the store is filled from the device at boot (lib/eventCache) — a copy as
 * old as the last visit. Building on it while the relays have a newer list
 * would publish over that list and silently undo every mute made elsewhere
 * since. Muting flips the UI before it publishes, so the read costs no wait.
 */
async function newestMuteList(pubkey: string, cached?: NostrEvent | null): Promise<NostrEvent | null> {
  const fetched = await fetchMuteList(pubkey);
  return newestOwn([fetched, cached, lastPublished.get(publishedKey(10000, pubkey))], pubkey, 10000);
}

/**
 * The mute list a mute builds on. None found is only "start empty" when that is
 * known — a key minted here, or the relays answering that none exists (#72, as
 * for a first follow list); otherwise null, and the mute is refused rather than
 * replacing a list we couldn't read.
 */
async function resolveMuteBase(pubkey: string, cached?: NostrEvent | null): Promise<NostrEvent | null> {
  const found = await newestMuteList(pubkey, cached);
  if (found) return found;
  const empty: NostrEvent = { pubkey, kind: 10000, created_at: 0, tags: [], content: "" };
  if (identityHas(pubkey, "createdInApp")) return empty;
  try {
    await fetchOutboxRelayList(pubkey);
  } catch {
    /* best-effort warm */
  }
  const { newest, reach } = await requestNewestWithReach(
    outboxRelaysFromDb(pubkey, PROFILE_RELAYS),
    { kinds: [10000], authors: [pubkey], limit: 5 },
    6000,
  );
  if (newest) return isOwnList(newest as NostrEvent, pubkey, 10000) ? (newest as NostrEvent) : null;
  return reach.answered.length * 2 > reach.asked.length ? empty : null;
}

export async function muteUser(targetPubkey: string, cachedMuteList?: NostrEvent | null): Promise<PublishOutcome> {
  return mutePubkeys([targetPubkey], cachedMuteList);
}

/** Mute any number of accounts in one signed kind-10000. */
export async function mutePubkeys(targetPubkeys: string[], cachedMuteList?: NostrEvent | null): Promise<FollowOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  const wanted = [...new Set(targetPubkeys)].filter((pk) => pk !== account.pubkey);
  if (!wanted.length) return { success: false, error: "Cannot mute yourself" };

  return oneAtATime(10000, account.pubkey, async () => {
    const current = await resolveMuteBase(account.pubkey, cachedMuteList);
    if (!current) return { success: false, error: "Couldn't load your mute list. Try again in a moment." };

    const added = wanted.filter((pk) => !current.tags.some(isPTagFor(pk)));
    if (!added.length) return { success: true, changed: [] };

    return withChanged(
      await publishMuteList(account, current, (f) => added.reduce((acc, pk) => acc.mutePubkey(pk), f)),
      added,
    );
  });
}

export async function unmuteUser(targetPubkey: string, cachedMuteList?: NostrEvent | null): Promise<PublishOutcome> {
  return unmutePubkeys([targetPubkey], cachedMuteList);
}

/** Unmute any number of accounts in one signed kind-10000: those on its public part. */
export async function unmutePubkeys(
  targetPubkeys: string[],
  cachedMuteList?: NostrEvent | null,
): Promise<FollowOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;

  return oneAtATime(10000, account.pubkey, async () => {
    const current = await newestMuteList(account.pubkey, cachedMuteList);
    if (!current) return { success: false, error: "Couldn't load your mute list. Try again in a moment." };

    const gone = [...new Set(targetPubkeys)].filter((pk) => current.tags.some(isPTagFor(pk)));
    if (!gone.length) return { success: true, changed: [] };

    return withChanged(
      await publishMuteList(account, current, (f) => gone.reduce((acc, pk) => acc.unmutePubkey(pk), f)),
      gone,
    );
  });
}

export async function reportUser(
  targetPubkey: string,
  reason: string,
  note?: string,
  /** How many relays are enough, for several in a row (services/nostr `publishToRelays`). */
  enough?: Parameters<typeof publishToRelays>[2],
): Promise<PublishOutcome & { event?: SignedEvent; unanswered?: boolean }> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  if (account.pubkey === targetPubkey) return { success: false, error: "Cannot report yourself" };

  try {
    // NIP-56: the report `reason` is the machine-readable type on the p-tag; any
    // free-text the reporter adds goes in `content`.
    const signed = await signAs(account, {
      kind: 1984,
      tags: [["p", targetPubkey, reason]],
      content: (note ?? "").trim(),
    });
    return { ...(await publishToRelays(signed, [], enough)), event: signed as SignedEvent };
  } catch (e) {
    return signingFailure(e);
  }
}

export interface MyReport {
  /** Most-recent report event id. */
  id: string;
  reportType: string;
  reason: string;
  timestamp: number;
  /** Every one of my kind-1984 report events on this target (all get deleted on undo). */
  eventIds: string[];
}

/**
 * Fetch the current user's own NIP-56 (kind 1984) report(s) targeting `targetPubkey`.
 * Returns the most-recent report's details plus all report event ids, or null if the
 * user hasn't reported them — drives the "you reported this" state + unreport.
 */
export async function fetchMyReport(targetPubkey: string, timeoutMs = 8000): Promise<MyReport | null> {
  const account = activeAccount();
  if (!account) return null;
  const collected = await requestAll(
    await outboxRelays(account.pubkey, PROFILE_RELAYS),
    { kinds: [1984], authors: [account.pubkey], "#p": [targetPubkey] },
    timeoutMs,
  );
  return myReportFrom(collected, targetPubkey);
}

/** The newest of my kind-1984 reports on `targetPubkey`, with every report's id; null for none. */
export function myReportFrom(reports: SignedEvent[], targetPubkey: string): MyReport | null {
  if (!reports.length) return null;
  const sorted = [...reports].sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  const latest = sorted[0];
  let reportType = "other";
  for (const tag of latest.tags || []) {
    if (tag[0] === "p" && tag[1] === targetPubkey && tag[2]) {
      reportType = tag[2];
      break;
    }
  }
  return {
    id: latest.id,
    reportType,
    reason: latest.content || "",
    timestamp: latest.created_at || 0,
    eventIds: sorted.map((e) => e.id).filter(Boolean),
  };
}

/**
 * "Unreport" — publish a NIP-09 (kind 5) deletion of the user's own kind-1984
 * report(s) targeting `targetPubkey`. The deletion propagates to relays; the
 * trust-score effect may lag until the backend re-ingests it (surfaced in copy).
 */
export async function unreportUser(targetPubkey: string): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return NOT_LOGGED_IN;
  const mine = await fetchMyReport(targetPubkey);
  if (!mine || !mine.eventIds.length) return { success: true }; // nothing to undo
  try {
    const signed = await signAs(account, {
      kind: 5,
      // These `e`s name the viewer's OWN reports, so the hint is where THEY
      // write — not where the person reported does.
      tags: [...mine.eventIds.map((id) => tagWithHint("e", id, relayHintFor(account.pubkey))), ["k", "1984"]],
      content: "",
    });
    return await publishToRelays(signed);
  } catch (e) {
    return signingFailure(e);
  }
}
