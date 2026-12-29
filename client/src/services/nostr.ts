import { nip19, finalizeEvent, generateSecretKey, type EventTemplate } from "nostr-tools";
import { Subject, type Observable } from "rxjs";
import { verifySignature } from "@/lib/verifier";
import { env } from "@/lib/runtimeEnv";
import {
  declaresTrustProvider,
  listRows,
  planDesignation,
  signalRows,
  withoutProvider,
  type ListDesignation,
} from "@/lib/nip85Declaration";
import type { MapCategory } from "@/lib/treasureMapCards";
import { pool } from "@/lib/relayPool";
import { eventStore } from "@/lib/eventStore";
import { keepOpened, showOpened } from "@/lib/openedCache";
import { searchRelay } from "@/lib/searchRelay";
import { searchOnce, type SearchOnceOptions } from "@/lib/searchOnce";
import type { Filter as NostrFilter } from "applesauce-core/helpers/filter";
import { wantProfile } from "@/services/authorProfileQueue";
import { CONTENT_RELAYS, PROFILE_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { needsReadLens } from "@/lib/trustReadLens";
import { requestAll, requestAllByRelay, requestNewest, requestNewestWithReach, requestOne } from "@/lib/relayRequest";
import { isBlankEvent } from "@/lib/blankEvent";
import { PUBLICATION_INDEX_KIND } from "@/lib/publication";
import { isNewerVersion, newestPerAddress } from "@/lib/newestPerAddress";
import { withObserver } from "@/lib/searchSyntax";
import { resolveHouseObserver } from "@/services/trustSource";
import { LAST_WAIT_MS, publishUntilEnough, refusesForGood, saidNothing } from "@/lib/publishQuorum";
import { loadProfileElsewhere, loadReplaceable } from "@/lib/loaders";
import { profileContentOf } from "@/lib/profileContent";
import {
  dedupeRelays,
  inboxRelays,
  outboxRelays,
  outboxRelaysFromDb,
  parseRelayList,
  planOutboxReads,
  setRelayListWarmGate,
  warmRelayLists,
} from "@/lib/relayRouting";

const RAW_NIP85_RELAY_URL = env.VITE_NIP85_RELAY_URL;
const NIP85_RELAY_URL = RAW_NIP85_RELAY_URL.trim().replace(/\/+$/, "");

if (!NIP85_RELAY_URL) {
  console.error(
    "[nostr] VITE_NIP85_RELAY_URL is not set. NIP-85 publish/read flows will fail. " +
      "Set VITE_NIP85_RELAY_URL at build time (see README and Dockerfile).",
  );
}

// Asked once, early: the pool lenses every read of a scores relay that takes the lens (lib/trustReadLens).
if (NIP85_RELAY_URL) void needsReadLens(NIP85_RELAY_URL);

export function getNip85RelayUrl(): string {
  if (!NIP85_RELAY_URL) {
    throw new Error(
      "VITE_NIP85_RELAY_URL is not configured. NIP-85 publish/read flows are disabled. " +
        "Set VITE_NIP85_RELAY_URL at build time (see README and Dockerfile).",
    );
  }
  return NIP85_RELAY_URL;
}

import { getProfileContent, getProfilePicture, isValidProfile } from "applesauce-core/helpers/profile";
import type { ProfileContent } from "applesauce-core/helpers/profile";
import {
  activeAccount,
  canSignSilently,
  canSignUnasked,
  decryptFromSelf,
  encryptToSelf,
  requireActiveAccount,
  signAs,
  signingFailure,
  type PublishOutcome,
} from "@/accounts/signing";
import { type BrainstormAccount } from "@/accounts/metadata";
import { rememberProfile } from "@/accounts/display";
import { NostrEvent } from "applesauce-core/helpers";
import { nameIn } from "@/lib/displayName";

/**
 * Sign an event with a freshly-generated THROWAWAY key. Used for anonymous
 * NIP-57 zaps from logged-out visitors: the key is ephemeral and discarded, so
 * the zap still appears in nostr clients (as an anonymous npub) instead of only
 * landing in the recipient's wallet. `finalizeEvent` sets pubkey/id/sig from the
 * generated key.
 */
export function signEventWithEphemeralKey(event: Record<string, unknown>): Record<string, unknown> {
  const sk = generateSecretKey();
  return finalizeEvent(event as unknown as EventTemplate, sk) as unknown as Record<string, unknown>;
}

// One-time cleanup of pre-Task-#85 unscoped Brainstorm Assistant keys.
// These were stored globally so that one account's assistant identity bled
// into the next account that logged in on the same device. Per-user keys
// (prefix `brainstorm_assistant:<owner>:`) replace them; the legacy keys
// can be safely removed on app boot.
(function cleanupLegacyAssistantKeysOnce() {
  try {
    const legacy = [
      "brainstorm_assistant_pubkey",
      "brainstorm_assistant_event_id",
      "brainstorm_assistant_published_at",
      "brainstorm_assistant_first_publish_done",
      "brainstorm_assistant_profile",
      "brainstorm_assistant_dismissed",
    ];
    for (const k of legacy) {
      try {
        localStorage.removeItem(k);
      } catch {}
    }
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("brainstorm_assistant_picture_set:")) toRemove.push(k);
    }
    for (const k of toRemove) {
      try {
        localStorage.removeItem(k);
      } catch {}
    }
  } catch {}
})();

// Relay lists are warmed for whoever is on screen so a publish can be routed at
// once (lib/relayRouting) — which is only worth it for someone who can publish.
// Every Account the app holds signs, so "signed in" is the test.
setRelayListWarmGate(() => !!activeAccount());

/**
 * Unlike its neighbours this one streams: `onProfile` fires per profile as each
 * arrives, so a caller can paint each avatar the moment it lands rather than
 * after the slowest relay.
 *
 * The same path as `fetchProfileMap` (`streamProfiles`): the store, the device
 * and the search relay first, through the shared author queue, and only the
 * people it can't place asked of the other profile relays. Asking all six
 * profile relays for a page of 500 people (NetworkPage) brought each profile
 * back about six times over.
 */
export function fetchProfiles(
  pubkeys: string[],
  onProfile?: (pubkey: string, profile: ProfileContent) => void,
  timeoutMs = 10_000,
): Promise<void> {
  const unique = Array.from(new Set(pubkeys.filter((pk) => /^[0-9a-f]{64}$/i.test(pk))));
  // Resolving someone's profile is the app saying "this person is on screen",
  // which is exactly when their relay list should start loading — long before
  // the reader does anything that has to be routed to them.
  warmRelayLists(unique);
  return streamProfiles(unique, timeoutMs, (event, content) => onProfile?.(event.pubkey, content));
}

/**
 * Each of these people's profiles, as it arrives — `onProfile` once per person
 * found. The shared author queue answers first: the store, the device's own
 * copy, then the search relay, whose socket is already open and whose corpus
 * holds kind-0s for nearly everyone. Anyone it says it has nobody for (or
 * doesn't answer for in time) is asked of the other profile relays, batched
 * with every other such ask; the search relay already said no.
 */
function streamProfiles(
  pubkeys: string[],
  timeoutMs: number,
  onProfile: (event: NostrEvent, content: ProfileContent) => void,
): Promise<void> {
  const keep = (event: NostrEvent | null | undefined) => {
    try {
      if (!event || !isValidProfile(event)) return false;
      const content = getProfileContent(event);
      if (!content) return false;
      onProfile(event, content);
      return true;
    } catch {
      return false;
    }
  };
  return Promise.all(
    pubkeys.map(
      (pubkey) =>
        new Promise<void>((done) => {
          let settled = false;
          // Declared first: a profile the store already holds arrives during the
          // call below, before there is a timer to clear.
          let timer: ReturnType<typeof setTimeout> | undefined;
          const elsewhere = () =>
            loadProfileElsewhere(pubkey, timeoutMs)
              .then(keep, () => false)
              .then(() => done());
          const answer = (event: NostrEvent | null) => {
            if (settled) return;
            settled = true;
            if (timer) clearTimeout(timer);
            // null is the queue saying the search relay has nobody by that key.
            if (keep(event)) done();
            else void elsewhere();
          };
          const withdraw = wantProfile(pubkey, answer);
          if (settled) return;
          timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            withdraw();
            void elsewhere();
          }, timeoutMs);
        }),
    ),
  ).then(() => undefined);
}

/**
 * A user's NIP-65 relay list (kind 10002) — the routing table everything else
 * reads from.
 *
 * Asked for on the BOOTSTRAP set rather than on "their outbox relays": their
 * outbox is what this event defines, so routing the lookup by it is circular
 * and, on a cold store, just restates the defaults. `PROFILE_RELAYS` carries
 * purplepag.es, which exists to index exactly this kind.
 */
export async function fetchOutboxRelayList(pubkey: string, timeoutMs = 10000): Promise<NostrEvent | undefined> {
  try {
    return await loadReplaceable(10002, pubkey, { relays: PROFILE_RELAYS, timeoutMs });
  } catch {}

  return undefined;
}

/**
 * A user's NIP-85 trust-provider declaration (kind 10040), from the relays they
 * write to. The relay list is loaded first — without that the read falls back to
 * the hardcoded set and an activation published only to the user's own relays
 * reads as "never activated".
 */
export async function fetchTrustProviderList(pubkey: string, timeoutMs = 10000): Promise<NostrEvent | undefined> {
  // Always the relays, newest wins — never a held copy on its own. Every
  // reader of this acts on it: merges into it and publishes it back (drop a
  // row declared elsewhere and it is gone), clears the local "activated" flag
  // when it names another assistant, or picks the scorer a whole page is
  // ranked by. Held copies are kept until evicted, so one can be arbitrarily
  // old. The held copy still counts: it wins when it is newer (published here,
  // relays not caught up) and answers when no relay does, so a failed read is
  // never mistaken for "they declared nothing".
  const held = eventStore.getReplaceable(10040, pubkey) as NostrEvent | undefined;
  try {
    const writeRelays = await outboxRelays(pubkey, PROFILE_RELAYS);
    const fetched = await requestNewest(writeRelays, { kinds: [10040], authors: [pubkey], limit: 5 }, timeoutMs);
    return newerOf(fetched, (eventStore.getReplaceable(10040, pubkey) as NostrEvent | undefined) ?? held);
  } catch {}

  return held;
}

/**
 * `fetchTrustProviderList`, plus whether a majority of the user's relays answered
 * and none holds one: "declared nothing" proven, not just "couldn't read".
 */
export async function probeTrustProviderList(
  pubkey: string,
  timeoutMs = 10000,
): Promise<{ event: NostrEvent | undefined; provenAbsent: boolean }> {
  const held = eventStore.getReplaceable(10040, pubkey) as NostrEvent | undefined;
  try {
    const writeRelays = await outboxRelays(pubkey, PROFILE_RELAYS);
    const { newest, reach } = await requestNewestWithReach(
      writeRelays,
      { kinds: [10040], authors: [pubkey], limit: 5 },
      timeoutMs,
    );
    const event = newerOf(newest, (eventStore.getReplaceable(10040, pubkey) as NostrEvent | undefined) ?? held);
    return { event, provenAbsent: !event && reach.answered.length * 2 > reach.asked.length };
  } catch {}

  return { event: held, provenAbsent: false };
}

export interface Nip85TagCheck {
  present: boolean;
  innerPubkey: string | null;
  relayHint: string | null;
  pubkeyMatches: boolean;
  relayMatches: boolean;
}

export interface Nip85TagDetail {
  index: number;
  innerPubkey: string | null;
  relayHint: string | null;
  pubkeyMatches: boolean;
  relayMatches: boolean;
  isWinner: boolean;
}

export interface Nip85HealthCheck {
  expectedTaPubkey: string | null;
  expectedRelay: string;
  expectedRelayConfigured: boolean;
  eventFound: boolean;
  createdAt: number | null;
  rankTag: Nip85TagCheck;
  followersTag: Nip85TagCheck;
  rankTags: Nip85TagDetail[];
  followersTags: Nip85TagDetail[];
  rawEvent: NostrEvent | null;
}

const EMPTY_TAG_CHECK: Nip85TagCheck = {
  present: false,
  innerPubkey: null,
  relayHint: null,
  pubkeyMatches: false,
  relayMatches: false,
};

export async function checkNip85Health(
  pubkey: string,
  expectedTaPubkey: string | null,
  timeoutMs = 10000,
): Promise<Nip85HealthCheck> {
  const expectedRelay = NIP85_RELAY_URL;
  const expectedRelayConfigured = expectedRelay.length > 0;

  const event = await fetchTrustProviderList(pubkey, timeoutMs);

  const result: Nip85HealthCheck = {
    expectedTaPubkey,
    expectedRelay,
    expectedRelayConfigured,
    eventFound: !!event,
    createdAt: event?.created_at ?? null,
    rankTag: { ...EMPTY_TAG_CHECK },
    followersTag: { ...EMPTY_TAG_CHECK },
    rankTags: [],
    followersTags: [],
    rawEvent: event ?? null,
  };

  if (!event) return result;

  // Aggregate per-slot using existential ("any matching tag wins") semantics
  // to match the behavior of isUsingBrainstorm. If multiple tags of the same
  // type exist, a single matching tag is enough to mark the slot healthy.
  // We surface the matching tag's values when present; otherwise we fall back
  // to the first tag of that type so admins can still see what was published.
  const slots = ["rankTag", "followersTag"] as const;
  const tagNameFor = { rankTag: "30382:rank", followersTag: "30382:followers" } as const;

  for (const slot of slots) {
    const matching = event.tags.filter((t) => Array.isArray(t) && t.length > 0 && t[0] === tagNameFor[slot]);
    if (matching.length === 0) continue;

    let anyPubkeyMatches = false;
    let anyRelayMatches = false;
    let bestTag: string[] | null = null;
    let pubkeyMatchTag: string[] | null = null;
    let relayMatchTag: string[] | null = null;
    const details: Nip85TagDetail[] = [];

    matching.forEach((tag, idx) => {
      const inner = typeof tag[1] === "string" ? tag[1] : null;
      const hint = typeof tag[2] === "string" ? tag[2] : null;
      const pubkeyOk = !!expectedTaPubkey && inner === expectedTaPubkey;
      // Preserve loose-equality semantics from isUsingBrainstorm by normalizing
      // both sides to strings before strict comparison.
      const relayOk = expectedRelayConfigured && hint !== null && String(hint) === String(expectedRelay);
      if (pubkeyOk) {
        anyPubkeyMatches = true;
        pubkeyMatchTag = pubkeyMatchTag ?? tag;
      }
      if (relayOk) {
        anyRelayMatches = true;
        relayMatchTag = relayMatchTag ?? tag;
      }
      if (pubkeyOk && relayOk) {
        bestTag = bestTag ?? tag;
      }
      details.push({
        index: idx,
        innerPubkey: inner,
        relayHint: hint,
        pubkeyMatches: pubkeyOk,
        relayMatches: relayOk,
        isWinner: false,
      });
    });

    // Prefer the fully-matching tag for display; otherwise prefer one matching
    // pubkey, then one matching relay, then the first tag we saw.
    const display = bestTag ?? pubkeyMatchTag ?? relayMatchTag ?? matching[0];
    const winnerIdx = matching.indexOf(display);
    if (winnerIdx >= 0 && details[winnerIdx]) {
      details[winnerIdx].isWinner = true;
    }
    const inner = typeof display[1] === "string" ? display[1] : null;
    const hint = typeof display[2] === "string" ? display[2] : null;

    result[slot] = {
      present: true,
      innerPubkey: inner,
      relayHint: hint,
      pubkeyMatches: anyPubkeyMatches,
      relayMatches: anyRelayMatches,
    };
    if (slot === "rankTag") result.rankTags = details;
    else result.followersTags = details;
  }

  return result;
}

export async function isUsingBrainstorm(pubkey: string, innerPubkey: string, timeoutMs = 10000): Promise<boolean> {
  const event = await fetchTrustProviderList(pubkey, timeoutMs);
  return !!event && declaresTrustProvider(event, innerPubkey, NIP85_RELAY_URL);
}

// NIP-78 application-specific data: a user's PUBLIC-PROFILE personalization —
// what to hide, the section order, hand-picked "Followed by" people, and roles —
// stored under their own pubkey so they own it and it's portable across clients.
export const PROFILE_PREFS_D_TAG = "brainstorm.world/profile-prefs";

/** Fetch the latest published profile-prefs JSON for a pubkey (or null). The
 *  caller coerces it via `parseProfilePrefs`. Readable by anyone — drives what
 *  every visitor sees on the owner's /p page. */
export async function fetchProfilePrefs(pubkey: string, timeoutMs = 8000): Promise<Record<string, unknown> | null> {
  try {
    const relays = await outboxRelays(pubkey, PROFILE_RELAYS);
    const newest = await loadReplaceable(30078, pubkey, {
      identifier: PROFILE_PREFS_D_TAG,
      relays,
      timeoutMs,
    });
    if (!newest) return null;
    try {
      return JSON.parse(newest.content || "{}");
    } catch {
      return null;
    }
  } catch {
    return null;
  }
}

/** Publish (sign + relay) the logged-in user's profile-prefs as a kind-30078
 *  event under their own key. */
export async function publishProfilePrefs(prefs: unknown): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  try {
    const signed = await signAs(account, {
      kind: 30078,
      tags: [["d", PROFILE_PREFS_D_TAG]],
      content: JSON.stringify(prefs),
    });
    return await publishToRelays(signed);
  } catch (err) {
    return signingFailure(err, "Failed to sign");
  }
}

// NIP-78 application-specific data: the user's PRIVATE Network-Alerts prefs
// (today: the "ignored" list). Unlike profile-prefs above this is NOT public —
// which flagged accounts you chose to dismiss is your own moderation state, and
// publishing it in the clear would leak those decisions (and read as an
// association with them). So the content is NIP-44 encrypted to yourself: still
// portable across your devices/clients, readable only by your key.
export const ALERT_PREFS_D_TAG = "brainstorm.world/alert-prefs";

/** Pinned, muted and accepted chats (lib/dm/prefsSync). Room keys name who you talk to: encrypted, like the rest. */
export const DM_PREFS_D_TAG = "brainstorm.world/dm-prefs";

/** Fetch + decrypt one of the user's private app-data blobs (or null). */
export async function fetchAlertPrefs(
  timeoutMs = 6000,
  dTag: string = ALERT_PREFS_D_TAG,
): Promise<Record<string, unknown> | null> {
  const account = activeAccount();
  if (!account) return null;
  // These hydrate on page load, so decrypting must never raise the unlock modal:
  // a Locked Account that can't open silently keeps its local copy and syncs on a
  // later load, exactly as background publishing defers.
  if (!(await canSignSilently(account))) return null;
  try {
    const relays = await outboxRelays(account.pubkey, PROFILE_RELAYS);
    const newest = await loadReplaceable(30078, account.pubkey, {
      identifier: dTag,
      relays,
      timeoutMs,
    });
    const content = newest?.content;
    if (!content) return null;
    const plain = await decryptFromSelf(account, content);
    if (!plain) return null;
    return JSON.parse(plain);
  } catch {
    return null;
  }
}

/**
 * One of the user's private app-data blobs, read so that a caller about to
 * REPLACE it can tell "there is none" from "couldn't tell" — `fetchAlertPrefs`
 * returns null for both, and for a blob it could not decrypt. Always from the
 * relays: the EventStore holds whatever this session last saw or published, not
 * what another device wrote since.
 *
 *  - `found`: the newest copy, decrypted. `unchanged` instead when its id is
 *    `knownId` — nothing new, and no decrypt (no signer prompt) spent on it.
 *  - `absent`: a majority of the relays asked answered and none holds one.
 *  - `unknown`: anything else — too few relays answered, the Account can't
 *    sign silently, or the copy there couldn't be read. Never overwrite on this.
 */
export type PrivateAppData =
  | { status: "found"; id: string; createdAt: number; data: Record<string, unknown> }
  | { status: "unchanged"; id: string; createdAt: number }
  | { status: "absent" }
  | { status: "unknown" };

export async function fetchPrivateAppData(
  dTag: string,
  { timeoutMs = 6000, knownId }: { timeoutMs?: number; knownId?: string } = {},
): Promise<PrivateAppData> {
  const account = activeAccount();
  if (!account || !(await canSignSilently(account))) return { status: "unknown" };
  try {
    const relays = await outboxRelays(account.pubkey, PROFILE_RELAYS);
    const { newest, reach } = await requestNewestWithReach(
      relays,
      { kinds: [30078], authors: [account.pubkey], "#d": [dTag], limit: 1 },
      timeoutMs,
    );
    if (!newest) {
      return reach.answered.length * 2 > reach.asked.length ? { status: "absent" } : { status: "unknown" };
    }
    if (newest.id === knownId) return { status: "unchanged", id: newest.id, createdAt: newest.created_at };
    const plain = newest.content ? await decryptFromSelf(account, newest.content) : null;
    if (!plain) return { status: "unknown" };
    const data: unknown = JSON.parse(plain);
    if (!data || typeof data !== "object" || Array.isArray(data)) return { status: "unknown" };
    return { status: "found", id: newest.id, createdAt: newest.created_at, data: data as Record<string, unknown> };
  } catch {
    return { status: "unknown" };
  }
}

/** Encrypt + publish the logged-in user's alert prefs as a kind-30078 event. */
export async function publishAlertPrefs(
  prefs: unknown,
  dTag: string = ALERT_PREFS_D_TAG,
  {
    background = false,
    createdAt,
  }: {
    background?: boolean;
    /** Seconds. Lets a caller stamp past a copy it has seen, so relays keep this one even when its clock lags. */
    createdAt?: number;
  } = {},
): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  // App-data writes that ride along with a page load are nobody's request: a
  // Locked Account that can't open silently, or a signer that would prompt
  // (extension, bunker), syncs when the user next changes something instead.
  if (background && !(await canSignUnasked(account))) return { success: false, deferred: true };
  try {
    const ciphertext = await encryptToSelf(account, JSON.stringify(prefs));
    if (!ciphertext) return { success: false, error: "Could not encrypt" };
    const signed = await signAs(account, {
      kind: 30078,
      tags: [["d", dTag]],
      content: ciphertext,
      ...(createdAt ? { created_at: createdAt } : {}),
    });
    return await publishToRelays(signed);
  } catch (err) {
    return signingFailure(err, "Failed to sign");
  }
}

export async function fetchProfileEvent(
  pubkey: string,
  timeoutMs = 10000,
  extraRelays: string[] = [],
): Promise<NostrEvent | undefined> {
  const extras = extraRelays.map((r) => r.trim()).filter((r) => r.length > 0);
  // The subject of a profile or share page. Their routing is wanted the moment
  // the page opens — a reader who vouches, RSVPs or replies from here must not
  // wait on a lookup, and a cached kind-0 would otherwise mean the relay list
  // is never asked for at all.
  warmRelayLists([pubkey]);
  try {
    // Kind-0 is the one kind the default set genuinely covers — purplepag.es
    // exists to index it — so the first pass does NOT pay for a relay-list
    // lookup it usually doesn't need. Time-to-avatar is on this path.
    const known = dedupeRelays([...outboxRelaysFromDb(pubkey, PROFILE_RELAYS), ...extras]);
    // Explicit relays mean somebody is asking about those relays — the admin
    // health card passes operator-entered ones to find out whether they carry
    // this kind-0. A cached answer is not an answer to that.
    const first = await loadReplaceable(0, pubkey, { relays: known, timeoutMs, fromRelays: extras.length > 0 });
    if (first) return first;
    // Somebody asking about NAMED relays gets an answer about those relays.
    // Widening the search on a miss would answer a different question — and
    // "yes, this relay has their kind-0" is the admin card's whole output.
    if (extras.length) return undefined;

    // Nothing came back. NOW learn where this author actually writes, and ask
    // there before concluding they have no profile — a user who publishes only
    // to their own relays is invisible to the default set.
    const routed = await outboxRelays(pubkey, PROFILE_RELAYS);
    if (routed.length === known.length && routed.every((r) => known.includes(r))) return undefined;
    return await loadReplaceable(0, pubkey, { relays: routed, timeoutMs, fromRelays: true });
  } catch {}
  return undefined;
}

async function fetchProfileFromRelays(
  pubkey: string,
  timeoutMs: number,
  extraRelays: string[] = [],
): Promise<ProfileContent | undefined> {
  return profileContentOf(await fetchProfileEvent(pubkey, timeoutMs, extraRelays));
}

/**
 * Ask the relays for someone's kind-0 even when a copy is held — the half of
 * "show what we have, then update" that `fetchProfileEvent` skips, since it
 * answers from the store and stops. Every copy lands in the store as it
 * arrives, which is how a page following the store (useHeldReplaceable) shows
 * the first answer and then any newer one.
 *
 * The author's known outbox, the default set and the `nprofile`'s own hints
 * are asked at once; the rest of their outbox joins as soon as their relay
 * list is known — an edit published only to their own relays is exactly the
 * update this exists to find. Resolves with the newest copy seen, or null.
 */
export async function refreshProfileEvent(
  pubkey: string,
  { relayHints = [], timeoutMs = 6000 }: { relayHints?: string[]; timeoutMs?: number } = {},
): Promise<NostrEvent | null> {
  if (!/^[0-9a-f]{64}$/i.test(pubkey)) return null;
  warmRelayLists([pubkey]);
  const filter = { kinds: [0], authors: [pubkey] };
  const newest = (events: NostrEvent[]) => events.reduce<NostrEvent | undefined>((a, b) => newerOf(a, b), undefined);
  const known = dedupeRelays([...outboxRelaysFromDb(pubkey, PROFILE_RELAYS), ...relayHints]);
  const [direct, routed] = await Promise.all([
    requestAll(known, filter, timeoutMs),
    outboxRelays(pubkey, PROFILE_RELAYS)
      .catch(() => [] as string[])
      .then((relays) => relays.filter((r) => !known.includes(r)))
      .then((extra) => (extra.length ? requestAll(extra, filter, timeoutMs) : [])),
  ]);
  return newest([...direct, ...routed]) ?? null;
}

/** NIP-01: newer wins, and on a tie the lexicographically lower id wins. */
function newerOf(a: NostrEvent | undefined, b: NostrEvent | undefined): NostrEvent | undefined {
  if (!a || !b) return a ?? b;
  if (a.created_at !== b.created_at) return a.created_at > b.created_at ? a : b;
  return a.id < b.id ? a : b;
}

/**
 * Trusted lightning-address lookup for PAYMENT paths. Fetches the raw kind-0
 * event, cryptographically verifies its signature AND that it was signed by the
 * expected pubkey, then returns the `lud16` from that verified event. Returns
 * `null` if the profile can't be verified (so callers must NOT pay an
 * unverified / forged address). Use this — not a parsed `profile.lud16` — before
 * resolving an LNURL to send sats.
 */
export async function getVerifiedProfileLud16(
  pubkey: string,
  timeoutMs = 10000,
): Promise<{ lud16: string | null; verified: boolean }> {
  const event = await fetchProfileEvent(pubkey, timeoutMs);
  if (!event) return { lud16: null, verified: false };
  try {
    if (event.pubkey !== pubkey || !verifySignature(event)) {
      return { lud16: null, verified: false };
    }
  } catch {
    return { lud16: null, verified: false };
  }
  if (typeof event.content !== "string") return { lud16: null, verified: true };
  try {
    const content = JSON.parse(event.content) as { lud16?: unknown };
    const lud16 = typeof content?.lud16 === "string" ? content.lud16 : null;
    return { lud16, verified: true };
  } catch {
    return { lud16: null, verified: true };
  }
}

export async function fetchProfile(pubkey: string, timeoutMs = 10000): Promise<ProfileContent | undefined> {
  // Relay-only. Kind-0 metadata is read from the author's outbox relays (merged
  // with PROFILE_RELAYS) — no external HTTP gateways (nostr.band / nostrhttp).
  return fetchProfileFromRelays(pubkey, timeoutMs);
}

/**
 * A relay set minus the search relay, for the callers that ask the search relay on
 * its own as well (with the lens it requires). PROFILE_RELAYS includes it, so
 * without this the same filters reached it twice — one REQ through the pool, one
 * direct (probed 2026-10-07: a person's streams and media, each sent twice).
 */
const besidesSearchRelay = (relays: string[]) => relays.filter((r) => r !== SEARCH_RELAY);

/**
 * What `relays` hold of an author's now, and what the rest of the relays they write to hold as
 * soon as their relay list is known: a read never waits on the lookup to start. Finished only
 * once both are. A leg that fails is an empty one.
 */
async function askAuthorRelays(
  pubkey: string,
  relays: string[],
  filters: Parameters<typeof requestAll>[1],
  timeoutMs: number,
  onEvents: (events: NostrEvent[]) => void = () => {},
): Promise<NostrEvent[]> {
  const ask = (at: string[]) =>
    requestAll(at, filters, timeoutMs).then(
      (events) => (onEvents(events), events),
      () => [] as NostrEvent[],
    );
  const [now, later] = await Promise.all([
    ask(besidesSearchRelay(relays)),
    outboxRelays(pubkey, [])
      .catch(() => [] as string[])
      .then((theirs) => besidesSearchRelay(theirs).filter((r) => !relays.includes(r)))
      .then((rest) => (rest.length ? ask(rest) : [])),
  ]);
  return [...now, ...later];
}

/**
 * Fetch the most recent events of the given kinds for an author, newest first.
 * Generic relay query feeding the share page's content "teaser" blocks (notes,
 * photos, articles, …). Merges the author's outbox relays with optional
 * `nprofile` relay hints, de-dupes across relays, and caps to `limit`.
 */
export function fetchRecentByKinds(
  pubkey: string,
  kinds: number[],
  limit = 5,
  opts: {
    relayHints?: string[];
    timeoutMs?: number;
    /** Told once, when the first of the relays asked has something: it is in the store, and more may follow. */
    onFirst?: () => void;
  } = {},
): Promise<NostrEvent[]> {
  // Where they are known to write already, and the defaults: the rest join when their relay list lands.
  const relays = dedupeRelays([
    ...outboxRelaysFromDb(pubkey, PROFILE_RELAYS),
    ...(opts.relayHints ?? []).map((r) => r.trim()).filter((r) => r.length > 0),
  ]);
  return new Promise<NostrEvent[]>((resolve) => {
    joinPersonBatch(pubkey, relays, opts.timeoutMs ?? 8000, { kinds, limit, resolve, onFirst: opts.onFirst });
  });
}

interface PersonAsk {
  kinds: number[];
  limit: number;
  resolve: (events: NostrEvent[]) => void;
  onFirst?: () => void;
}

interface PersonBatch {
  relays: string[];
  timeoutMs: number;
  asks: PersonAsk[];
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Long enough to catch the asks a sibling component makes a beat later: the
 * panel asks its four the moment it settles on someone, and the results page
 * asks for their media once that person reaches it (measured 46ms behind).
 */
const PERSON_BATCH_MS = 80;

/** Batches still gathering. Keyed by who they are about and where they will ask. */
const personBatches = new Map<string, PersonBatch>();

/**
 * One question per person, not one per block.
 *
 * The knowledge panel asks about the same person four times the moment it
 * settles on them — listings, media, streams, tracks — and the results page
 * asks a fifth for their media. The relay works a socket's REQs as a queue, so
 * asks gathered in one tick leave as a single request carrying a filter each,
 * and the answers are dealt back out by kind.
 */
function joinPersonBatch(pubkey: string, relays: string[], timeoutMs: number, ask: PersonAsk): void {
  // Sorted and lowercased: two callers naming the same relays in a different
  // order are asking the same question, and should share the request.
  const key = `${pubkey}|${timeoutMs}|${[...relays]
    .map((r) => r.toLowerCase())
    .sort()
    .join(",")}`;
  let batch = personBatches.get(key);
  if (!batch) {
    batch = {
      relays,
      timeoutMs,
      asks: [],
      timer: setTimeout(() => {
        personBatches.delete(key);
        void runPersonBatch(pubkey, batch!);
      }, PERSON_BATCH_MS),
    };
    personBatches.set(key, batch);
  }
  batch.asks.push(ask);
}

async function runPersonBatch(pubkey: string, batch: PersonBatch): Promise<void> {
  const filters = batch.asks.map((ask) => ({ kinds: ask.kinds, authors: [pubkey], limit: ask.limit }));
  const waiting = new Set(batch.asks.filter((ask) => ask.onFirst));
  const arrived = (events: NostrEvent[]) => {
    for (const ask of waiting) {
      if (!events.some((e) => ask.kinds.includes(e.kind) && !isBlankEvent(e))) continue;
      waiting.delete(ask);
      ask.onFirst!();
    }
  };
  // The search relay's corpus is wider than the content relays' (probed:
  // a Divine creator's kind-34236 videos lived only there) — ask it too.
  // Everyone in the batch waits on this one request: a leg that fails is an
  // empty one, as a failed request of their own would have been.
  const [fromRelays, fromSearch] = await Promise.all([
    askAuthorRelays(pubkey, batch.relays, filters, batch.timeoutMs, arrived),
    fetchFromSearchRelayByFilters(filters, batch.timeoutMs).then(
      (events) => (arrived(events), events),
      () => [] as NostrEvent[],
    ),
  ]);
  // A husk deleted by overwriting is not content (lib/blankEvent).
  const all = [...fromRelays, ...fromSearch].filter((e) => !isBlankEvent(e));
  for (const ask of batch.asks) {
    const wanted = new Set(ask.kinds);
    const byId = new Map<string, NostrEvent>();
    for (const event of all) if (wanted.has(event.kind)) byId.set(event.id, event);
    ask.resolve([...byId.values()].sort((a, b) => (b.created_at || 0) - (a.created_at || 0)).slice(0, ask.limit));
  }
}

/**
 * Fetch a profile's NIP-53 live events (kind 30311). Unlike other content these
 * are usually authored by the streaming PLATFORM (zap.stream, etc.) with the
 * streamer referenced via a `p`-tag "host" — so we query BOTH `authors` and
 * `#p`, and add the zap.stream relay where most live events live. De-duped to
 * the latest per addressable coordinate.
 */
export async function fetchLiveStreams(
  pubkey: string,
  opts: { relayHints?: string[]; timeoutMs?: number } = {},
): Promise<NostrEvent[]> {
  const timeoutMs = opts.timeoutMs ?? 8000;
  // Live events are authored by the streaming PLATFORM, so they live on common
  // relays + the streaming relay — NOT (only) the streamer's own outbox. Always
  // include the big shared relays so a platform-hosted stream is found. The
  // streamer's own relays join them (a self-hosted stream IS their event),
  // but nothing here waits on the lookup to find out.
  const relays = dedupeRelays([
    ...outboxRelaysFromDb(pubkey, PROFILE_RELAYS),
    ...(opts.relayHints ?? []).map((r) => r.trim()).filter((r) => r.length > 0),
    "wss://relay.zap.stream/",
    "wss://relay.nostr.band/",
  ]);

  // Two filters rather than one, because a platform-hosted stream names the
  // streamer in a `p` tag while a self-hosted one authors it. They share the
  // window: both start now, and neither waits on the other.
  // The search relay's corpus is wider than the content relays' (probed:
  // a bridged Owncast channel's live event lived only there) — ask it too,
  // for both shapes.
  const shapes = [
    { kinds: [30311], authors: [pubkey], limit: 8 },
    { kinds: [30311], "#p": [pubkey], limit: 8 },
  ];
  const [fromRelays, fromSearch] = await Promise.all([
    askAuthorRelays(pubkey, relays, shapes, timeoutMs),
    fetchFromSearchRelayByFilters(shapes, timeoutMs),
  ]);

  // Keep the latest version per addressable coordinate (kind:pubkey:d).
  const byCoord = new Map<string, NostrEvent>();
  for (const event of [...fromRelays, ...fromSearch]) {
    const d = event.tags.find((tag) => tag[0] === "d")?.[1] || "";
    const coord = `${event.kind}:${event.pubkey}:${d}`;
    if (isNewerVersion(event, byCoord.get(coord))) byCoord.set(coord, event);
  }
  return Array.from(byCoord.values())
    .sort((a, b) => (b.created_at || 0) - (a.created_at || 0))
    .slice(0, 8);
}

/**
 * Fetch events by id (referenced/quoted/reposted notes for the share page's
 * rich note rendering). De-dupes across relays; resolves once all relays
 * complete or the timeout fires.
 *
 * Calls made in the same turn to the same relays, with the same deadline,
 * share one ask: a page mounting a pinned note and a quoted one sent two REQs
 * to each relay a couple of milliseconds apart (1 id, then 3). Each caller
 * gets the events for its own ids. The store is still read first, at once, so
 * nothing held waits for a turn.
 */
export function fetchEventsByIds(
  ids: string[],
  relays: string[] = PROFILE_RELAYS,
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const unique = Array.from(new Set(ids.filter((id) => /^[0-9a-f]{64}$/i.test(id))));
  if (!unique.length) return Promise.resolve([]);
  const held = unique.map((id) => eventStore.getEvent(id)).filter((e): e is NostrEvent => !!e);
  if (held.length === unique.length) return Promise.resolve(held);

  const relaysKey = [...new Set(relays.length ? relays : PROFILE_RELAYS)].sort().join(" ");
  const key = `${timeoutMs}|${relaysKey}`;
  let batch = idBatches.get(key);
  if (!batch) {
    const fresh: IdBatch = { ids: new Set(), relays, timeoutMs, answer: null };
    fresh.answer = new Promise<NostrEvent[]>((resolve, reject) =>
      queueMicrotask(() => {
        idBatches.delete(key);
        askEventsByIds([...fresh.ids], fresh.relays, fresh.timeoutMs).then(resolve, reject);
      }),
    );
    idBatches.set(key, fresh);
    batch = fresh;
  }
  for (const id of unique) batch.ids.add(id);
  const mine = new Set(unique.map((id) => id.toLowerCase()));
  return batch.answer!.then((events) => events.filter((e) => mine.has(e.id.toLowerCase())));
}

interface IdBatch {
  ids: Set<string>;
  relays: string[];
  timeoutMs: number;
  answer: Promise<NostrEvent[]> | null;
}

/** The asks gathering this turn, by deadline and relay set. */
const idBatches = new Map<string, IdBatch>();

async function askEventsByIds(
  ids: string[],
  relays: string[] = PROFILE_RELAYS,
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const unique = Array.from(new Set(ids.filter((id) => /^[0-9a-f]{64}$/i.test(id))));
  if (!unique.length) return [];

  // The store first: search results are stored on arrival, so an event found
  // through search opens instantly — no network, no relay-coverage roulette.
  const found = new Map<string, NostrEvent>();
  for (const id of unique) {
    const known = eventStore.getEvent(id);
    if (known) found.set(id, known);
  }
  let missing = unique.filter((id) => !found.has(id));
  if (!missing.length) return [...found.values()];
  // The device's copy, for the page to show while these are asked for (lib/openedCache).
  void showOpened(
    missing.map((id) => `e:${id.toLowerCase()}`),
    relays,
  );
  const sent: NostrEvent[] = [];

  const targetRelays = relays.length ? relays : PROFILE_RELAYS;
  // The SEARCH relay's corpus is wider than the content relays' — an id found
  // by search may exist nowhere else we ask. Its reads need a lens;
  // include:spam is the "any event, unranked" one. When the relays asked
  // include it (the default set does), it is asked BESIDE them, on its own
  // leg with its own deadline, rather than through the pool and then again
  // after them: the same question to the same socket, in series, put up to
  // five seconds in front of every "not found" (refBatch, for every dead
  // reference on a page).
  const searchBeside = targetRelays.includes(SEARCH_RELAY);
  const asking = missing;
  const searched = new Map<string, NostrEvent>();
  let pooled = new Map<string, NostrEvent>();
  const allFound = () => asking.every((id) => found.has(id) || searched.has(id) || pooled.has(id));
  const done = new Subject<void>();
  // The search leg's events are the store's kept copies already (lib/searchOnce).
  const fromSearch = (events: Iterable<NostrEvent>, into: Map<string, NostrEvent>) => {
    for (const event of events) into.set(event.id, event);
  };
  const others = searchBeside ? besidesSearchRelay(targetRelays) : targetRelays;
  const [fetched] = await Promise.all([
    // Asking by id means the answer set is known up front: once every one has
    // arrived — from either leg — there is nothing left to wait for.
    // (`enough` ends this leg itself; the search leg is ended once it has.)
    others.length
      ? requestAll(others, { ids: asking }, timeoutMs, {
          enough: (collected) => {
            pooled = collected;
            return allFound();
          },
          stop: done,
        }).then((events) => {
          for (const event of events) pooled.set(event.id, event);
          if (allFound()) done.next();
          return events;
        })
      : Promise.resolve([] as NostrEvent[]),
    searchBeside
      ? fetchFromSearchRelay(asking, Math.min(timeoutMs, 5000), {
          stop: done,
          onEvent: (event) => {
            fromSearch([event], searched);
            if (allFound()) done.next();
          },
        })
      : Promise.resolve([] as NostrEvent[]),
  ]);
  for (const event of [...fetched, ...searched.values()]) {
    found.set(event.id, event);
    sent.push(event);
  }
  missing = missing.filter((id) => !found.has(id));

  if (missing.length && !searchBeside) {
    // The caller named relays without it: the search relay is the last resort.
    const last = new Map<string, NostrEvent>();
    fromSearch(await fetchFromSearchRelay(missing, Math.min(timeoutMs, 5000)), last);
    for (const [id, event] of last) found.set(id, event);
    sent.push(...last.values());
  }

  keepOpened(sent);
  return [...found.values()];
}

/**
 * A product and its options, asked for by name: the parent listing at
 * `parentAddress` (`30402:<pubkey>:<d>`) and every listing of the same seller
 * that points at it. The seller's newest listings usually hold them all; a
 * big shop's do not, and a product page must not show half its sizes. Asked
 * of the search relay and the seller's own relays together; never rejects.
 */
export async function fetchListingFamily(
  pubkey: string,
  parentAddress: string,
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const [kind, author, ...rest] = parentAddress.split(":");
  const d = rest.join(":");
  if (author !== pubkey || !d || !Number.isFinite(Number(kind))) return [];
  const filters = [
    { kinds: [Number(kind)], authors: [pubkey], "#d": [d] },
    { kinds: [Number(kind)], authors: [pubkey], "#a": [parentAddress], limit: 200 },
  ];
  // The search relay needs no routing: it is asked while the outbox is looked up.
  const searched = fetchFromSearchRelayByFilters(filters, timeoutMs).catch(() => [] as NostrEvent[]);
  const relays = besidesSearchRelay(await outboxRelays(pubkey, PROFILE_RELAYS).catch(() => PROFILE_RELAYS));
  const answers = await Promise.all([
    searched,
    ...filters.map((f) => fetchEventsByFilter(f, relays, timeoutMs).catch(() => [] as NostrEvent[])),
  ]);
  // One version per listing: a lagging relay may still serve an older one.
  return newestPerAddress(answers.flat());
}

/**
 * The listings a seller filed under one of their own collections
 * (`30405:<pubkey>:<d>`): Open Markets products name their collections with
 * an `a` tag, and the collections published so far name no products of their
 * own. Only the collection's own seller's listings — anyone may tag a
 * collection, but only its seller can say what is in it. Asked of the search
 * relay and the seller's own relays together; never rejects.
 */
export async function fetchCollectionProducts(
  pubkey: string,
  collectionAddress: string,
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const [kind, author] = collectionAddress.split(":");
  if (kind !== "30405" || author !== pubkey) return [];
  const filter = { kinds: [30402], authors: [pubkey], "#a": [collectionAddress], limit: 200 };
  // The search relay needs no routing: it is asked while the outbox is looked up.
  const searched = fetchFromSearchRelayByFilters([filter], timeoutMs).catch(() => [] as NostrEvent[]);
  const relays = besidesSearchRelay(await outboxRelays(pubkey, PROFILE_RELAYS).catch(() => PROFILE_RELAYS));
  const answers = await Promise.all([
    searched,
    fetchEventsByFilter(filter, relays, timeoutMs).catch(() => [] as NostrEvent[]),
  ]);
  // One version per listing: a lagging relay may still serve an older one.
  return newestPerAddress(answers.flat());
}

/**
 * The NKBIP-01 publication indexes (kind 30040) that list `coordinate` among
 * their contents: a section's book, or a part's. Most sections name no book
 * of their own, so their book is whoever lists them. With `kind` 30045, the
 * bookshelves a shelf sits on. Asked of the search relay and the author's
 * own relays together; never rejects.
 */
export async function fetchIndexesListing(
  coordinate: string,
  pubkey: string,
  hints: string[] = [],
  kind = PUBLICATION_INDEX_KIND,
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const filter = { kinds: [kind], "#a": [coordinate], limit: 20 };
  const searched = fetchFromSearchRelayByFilters([filter], timeoutMs).catch(() => [] as NostrEvent[]);
  // The address's own hints beside the author's outbox, never instead of it.
  const outbox = await outboxRelays(pubkey, PROFILE_RELAYS).catch(() => PROFILE_RELAYS);
  const relays = besidesSearchRelay(dedupeRelays([...hints, ...outbox]));
  const answers = await Promise.all([
    searched,
    fetchEventsByFilter(filter, relays, timeoutMs).catch(() => [] as NostrEvent[]),
  ]);
  return newestPerAddress(answers.flat());
}

/** Any filter against the search relay, with the lens it requires; EOSE or
 *  timeout resolves, never rejects. */
export function fetchFromSearchRelayByFilters(
  filters: Record<string, unknown>[],
  timeoutMs: number,
  {
    relay,
    onAnswered,
  }: {
    /** The socket to ask on, when not the search's own (lib/searchOnce). */
    relay?: SearchOnceOptions["relay"];
    /** Called when the relay finished its answer (EOSE), before this resolves. */
    onAnswered?: () => void;
  } = {},
): Promise<NostrEvent[]> {
  return querySearchRelay(filters, timeoutMs, { relay }).then((r) => {
    if (r.answered) onAnswered?.();
    return r.events;
  });
}

/**
 * `fetchFromSearchRelayByFilters`, saying whether the search relay actually
 * answered. `answered` is true only on EOSE: a refusal (CLOSED), a timeout or
 * no relay at all leaves it false, so an empty result there means "not asked",
 * never "search does not have it" — which is what deciding to push an event
 * into search (services/searchSeed) has to tell apart.
 */
export function querySearchRelay(
  filters: Record<string, unknown>[],
  timeoutMs: number,
  {
    stop,
    onEvent,
    relay,
  }: {
    /** Ends the ask early, keeping what arrived: for an answer found elsewhere first. */
    stop?: Observable<unknown>;
    /** Each event as it arrives (and is stored), before the ask ends. */
    onEvent?: (event: NostrEvent) => void;
    /** The socket to ask on, when not the search's own. */
    relay?: SearchOnceOptions["relay"];
  } = {},
): Promise<{ events: NostrEvent[]; answered: boolean }> {
  // One filter goes on the wire as one filter: only a batch needs the array.
  // The lens joins a filter's own search words ("Austin") rather than replacing them.
  const asked = filters.map((f) => ({
    ...f,
    search: typeof f.search === "string" && f.search.trim() ? `${f.search.trim()} include:spam` : "include:spam",
  })) as NostrFilter[];
  // Each event through the store; what comes back is the store's kept copy (lib/searchOnce).
  return searchOnce(asked.length === 1 ? asked[0] : asked, { timeoutMs, stop, onEvent, relay });
}

/** Events by id from the search relay, as the store kept them (lib/searchOnce). */
function fetchFromSearchRelay(
  ids: string[],
  timeoutMs: number,
  {
    stop,
    onEvent,
  }: {
    /** Ends the ask early, keeping what arrived: for an answer found elsewhere first. */
    stop?: Observable<unknown>;
    /** Each event as it arrives, before the ask ends. */
    onEvent?: (event: NostrEvent) => void;
  } = {},
): Promise<NostrEvent[]> {
  return searchOnce({ ids, search: "include:spam", limit: ids.length }, { timeoutMs, stop, onEvent }).then(
    (r) => r.events,
  );
}

/**
 * Generic relay query: collect events matching an arbitrary Nostr filter until
 * EOSE or timeout, deduped by id. Used to fetch a post's reply thread
 * (`{ "#e": [id], kinds: [1] }`) and, later, engagement (kinds 7/9735).
 */
export async function fetchEventsByFilter(
  filter: Record<string, unknown>,
  relays: string[] = PROFILE_RELAYS,
  timeoutMs = 6000,
): Promise<NostrEvent[]> {
  const targetRelays = relays.length ? relays : PROFILE_RELAYS;
  const events = await requestAll(targetRelays, filter as Parameters<typeof pool.request>[1], timeoutMs);
  return events.filter((e) => !isBlankEvent(e));
}

/**
 * Events from MANY known authors, each relay asked only about the authors it
 * actually serves.
 *
 * The plain `fetchEventsByFilter(…, CONTENT_RELAYS)` shape this replaces sent
 * one filter naming every author to a fixed handful of relays — the pre-outbox
 * answer, and the one place the model had no effect at all. Here the authors'
 * own relays are loaded, a bounded set is chosen to cover as many of them as
 * possible, and each connection gets a filter naming only its own.
 *
 * `fallback` is where an author with no relay list is looked for, and the floor
 * for anyone the connection budget could not otherwise cover.
 */
export async function fetchEventsByAuthors(
  pubkeys: string[],
  filter: Omit<Record<string, unknown>, "authors">,
  {
    fallback = CONTENT_RELAYS,
    timeoutMs = 8000,
    maxConnections,
  }: { fallback?: string[]; timeoutMs?: number; maxConnections?: number } = {},
): Promise<NostrEvent[]> {
  if (!pubkeys.length) return [];
  const plan = await planOutboxReads(pubkeys, fallback, { maxConnections });
  const events = await requestAllByRelay(plan, filter as Parameters<typeof requestAllByRelay>[1], timeoutMs);
  return events.filter((e) => !isBlankEvent(e));
}

/**
 * Fetch notes, long-form articles and publications (NKBIP-01 books: their
 * topics are on the book, not its chapters) carrying a `#t` hashtag tag, newest first.
 * Powers the `/t/:hashtag` content feed. Queries content relays only (not the
 * profile-only relay). The tag is lowercased — Nostr `t` tags are lowercase by
 * convention.
 */
export async function fetchNotesByHashtag(
  tag: string,
  opts: { limit?: number; timeoutMs?: number } = {},
): Promise<NostrEvent[]> {
  const t = tag.toLowerCase().replace(/^#/, "").trim();
  if (!t) return [];
  const events = await fetchEventsByFilter(
    { kinds: [1, 30023, PUBLICATION_INDEX_KIND], "#t": [t], limit: opts.limit ?? 100 },
    CONTENT_RELAYS,
    opts.timeoutMs ?? 6000,
  );
  return events.filter((e) => !isBlankEvent(e)).sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0));
}

/**
 * Fetch addressable/replaceable events (kind-30000+, e.g. NIP-23 articles) by
 * coordinate — what an `naddr` or `a` tag points to. For each
 * `{kind, pubkey, identifier}` queries `{kinds, authors, "#d"}` (a single
 * combined filter), keeps the NEWEST version per coordinate, and returns a
 * `Map` keyed by `kind:pubkey:identifier`. Used by the share page to resolve
 * articles referenced inside notes into rich cards.
 */
export async function fetchAddressableEvents(
  coords: { kind: number; pubkey: string; identifier: string; relays?: string[] }[],
  relays: string[] = PROFILE_RELAYS,
  timeoutMs = 6000,
  {
    askSearch = true,
    newest = false,
  }: {
    /** false when the caller asks the search relay itself, alongside (services/eventPageLoad). */
    askSearch?: boolean;
    /** Wait out every relay rather than stopping at the first copy of each
     *  address: for a caller that must know whether a hint holds a newer version. */
    newest?: boolean;
  } = {},
): Promise<Map<string, NostrEvent>> {
  const result = new Map<string, NostrEvent>();
  const valid = coords.filter((c) => c && Number.isFinite(c.kind) && /^[0-9a-f]{64}$/i.test(c.pubkey));
  if (!valid.length) return result;
  const coordKey = (c: { kind: number; pubkey: string; identifier: string }) => `${c.kind}:${c.pubkey}:${c.identifier}`;
  const wanted = new Set(valid.map(coordKey));
  // The filter is a cross-product of the requested kinds, authors and d-tags, so
  // it matches coordinates nobody asked for; `wanted` is what narrows it back.
  const keep = (event: NostrEvent) => {
    const d = event.tags.find((tag) => tag[0] === "d")?.[1] ?? "";
    const key = `${event.kind}:${event.pubkey}:${d}`;
    if (!wanted.has(key)) return;
    // NIP-01: newer wins, a tie goes to the lower id — not to the first relay.
    if (isNewerVersion(event, result.get(key))) result.set(key, event);
  };
  // What the store already holds is an answer too — the relays below can only
  // replace it with something newer. It is also why a held copy never sends
  // this on to the search relay as "missing".
  for (const c of valid) {
    const held = eventStore.getReplaceable(c.kind, c.pubkey, c.identifier);
    if (held) keep(held);
  }

  const kinds = Array.from(new Set(valid.map((c) => c.kind)));
  const authors = Array.from(new Set(valid.map((c) => c.pubkey)));
  const identifiers = Array.from(new Set(valid.map((c) => c.identifier)));
  const filter = { kinds, authors, "#d": identifiers };

  // The caller's relays and the pointers' own hints are asked at once. The
  // author's outbox — where an `naddr` that names no relay most likely lives —
  // is asked as soon as it is known, rather than holding up the rest: a
  // relay-list lookup used to sit in front of every read.
  //
  // Planned rather than unioned, for the connection budget alone: a page like
  // `useNoteRefs` resolves every coordinate a note references, and twenty
  // authors at four relays each is eighty sockets opened at once for one render.
  const direct = dedupeRelays([...relays, ...valid.flatMap((c) => c.relays ?? [])]);
  const asked = direct.length ? direct : PROFILE_RELAYS;
  // The device's copy goes to the store for the page to show meanwhile. It is never this
  // read's answer: that is the relays'.
  void showOpened(
    [...wanted].filter((key) => !result.has(key)),
    direct,
  );
  // Done the moment every wanted address has a copy — the page does not wait
  // for the remaining relays to say "nothing else" (an article took 5.5s
  // behind an author's dead relay, 2026-09-24). A newer version on a slower
  // relay reaches the store on later reads; the reader has the article now.
  const wantedKey = (event: NostrEvent) =>
    `${event.kind}:${event.pubkey}:${event.tags.find((tag) => tag[0] === "d")?.[1] ?? ""}`;

  // The SEARCH relay, whose corpus is wider than the content relays'.
  // GitCitadel's wiki articles (kind 30818) were listed by search and
  // unopenable — their naddr names no relay, and the content relays never had
  // them (Benjamin, 2026-09-05). When the relays asked include it (the default
  // set does), it is asked beside them on a leg of its own, as fetchEventsByIds
  // does: through the pool and then again after it was the same question to
  // the same socket, in series, before an address could be called missing.
  const searchBeside = askSearch && asked.includes(SEARCH_RELAY);
  const searchedKeys = new Set<string>();
  const done = new Subject<void>();
  const coveredBy = (keys: Iterable<string>) => {
    const seen = new Set(keys);
    for (const k of searchedKeys) seen.add(k);
    return [...wanted].every((k) => seen.has(k));
  };
  const enough = {
    enough: (collected: Map<string, NostrEvent>) => !newest && coveredBy([...collected.values()].map(wantedKey)),
    stop: done,
  };
  const firstRelays = searchBeside ? besidesSearchRelay(asked) : asked;
  const [events, routed, searched] = await Promise.all([
    (firstRelays.length
      ? requestAll(firstRelays, filter, timeoutMs, enough)
      : Promise.resolve([] as NostrEvent[])
    ).then((found) => {
      // Every address has a copy: the search leg has nothing left to add.
      if (!newest && coveredBy(found.map(wantedKey))) done.next();
      return found;
    }),
    planOutboxReads(authors, [])
      .then((plan) => dedupeRelays(plan.relays).filter((relay) => !asked.includes(relay)))
      .catch(() => [] as string[])
      .then((extra) => (extra.length ? requestAll(extra, filter, timeoutMs, enough) : [])),
    searchBeside
      ? querySearchRelay([filter], Math.min(timeoutMs, 5000), {
          stop: done,
          onEvent: (event) => {
            if (wanted.has(wantedKey(event))) searchedKeys.add(wantedKey(event));
            if (!newest && coveredBy([])) done.next();
          },
        }).then((r) => r.events)
      : Promise.resolve([] as NostrEvent[]),
  ]);
  const sent = [...events, ...routed, ...searched];
  for (const event of sent) keep(event);

  // The last resort, when the caller named relays without the search relay.
  const missing = askSearch && !searchBeside ? valid.filter((c) => !result.has(coordKey(c))) : [];
  if (missing.length) {
    const found = await fetchFromSearchRelayByFilters(
      [
        {
          kinds: Array.from(new Set(missing.map((c) => c.kind))),
          authors: Array.from(new Set(missing.map((c) => c.pubkey))),
          "#d": Array.from(new Set(missing.map((c) => c.identifier))),
        },
      ],
      Math.min(timeoutMs, 5000),
    );
    for (const event of found) keep(event);
    sent.push(...found);
  }
  const fromRelays = new Set(sent.map((event) => event.id));
  keepOpened([...result.values()].filter((event) => fromRelays.has(event.id)));
  return result;
}

/**
 * Fetch kind-0 profiles for many pubkeys, returning a pubkey→content map.
 *
 * The shared author queue answers first: it asks the search relay, whose socket
 * is already open and whose corpus holds kind-0s for everyone the results can
 * name, and it answers from the device's own copy without asking at all. Anyone
 * it cannot place falls back to the profile relays, which is where a person the
 * search relay has never indexed still lives.
 */
export async function fetchProfileMap(
  pubkeys: string[],
  timeoutMs = 6000,
  { warm = true }: { warm?: boolean } = {},
): Promise<Map<string, ProfileContent>> {
  const unique = Array.from(new Set(pubkeys.filter((pk) => /^[0-9a-f]{64}$/i.test(pk))));
  const map = new Map<string, ProfileContent>();
  if (!unique.length) return map;
  // A page of people, or the authors of a page of notes — either way these are
  // on screen now, so their routing starts loading now. Not for names alone (a
  // mention, a face pile): nothing of theirs is fetched next.
  if (warm) warmRelayLists(unique);
  await streamProfiles(unique, timeoutMs, (event, content) => map.set(event.pubkey, content));
  return map;
}

/**
 * Cache a fetched kind-0 on the Account it belongs to. The Account's metadata is
 * what the header reads, so this is what makes an avatar appear moments after
 * login — and it persists, so the next load renders it before any relay answers.
 */
export function cacheProfile(content: ProfileContent, pubkey?: string): void {
  const account = activeAccount();
  // A switch mid-fetch means this profile belongs to whoever we were before.
  if (!account || (pubkey !== undefined && account.pubkey !== pubkey)) return;
  rememberProfile(account, {
    name: nameIn(content, { legacy: true }),
    picture: getProfilePicture(content) || content.picture || content.image,
    nip05: content.nip05,
  });
}

/**
 * Kinds we do NOT deliver to the inboxes of the people they name.
 *
 * Two reasons, and they are different. Some of these `p`-tag a membership list
 * rather than an address book: a kind-3 names everyone you follow and is
 * addressed to none of them, so routing it to their inboxes would be a
 * broadcast nobody asked for.
 *
 * The rest are CLAIMS ABOUT a person rather than messages TO them. A report or
 * a disputed tag is a signal for the reader's own network to weigh; pushing it
 * into its subject's inbox is not a notification they asked for, and an inbox
 * you can write to with an accusation is a harassment vector. Those stay on the
 * author's own relays (and, for tags, the hub), where a reader looking for them
 * will find them.
 */
const NOT_ADDRESSED_TO_P_TAGS = new Set([
  0, // profile metadata
  3, // follows
  1984, // NIP-56 report — a claim about them, not a message to them
  9998, // tagging: dispute
  9999, // tagging: assertion
  10000, // mute list — its `p` tags are people you are muting
  10002, // relay list
  10040, // NIP-85 provider declaration
  30078, // app data
  39998, // tagging: addressable dispute
  39999, // tagging: tag element
]);

const HEX64 = /^[0-9a-f]{64}$/;

/**
 * Everyone an event is addressed to — not just its `p` tags.
 *
 * A `p` tag names a person directly, but two other tags name one indirectly,
 * and both were being missed:
 *
 * - **`a`** is `kind:pubkey:d`, so the author is sitting in the middle of the
 *   value. Reacting to, commenting on or RSVPing to somebody's addressable
 *   event should reach them whether or not the client also `p`-tagged them.
 * - **`e`** and **`q`** name an event, not a person. NIP-10 and NIP-18 both
 *   allow the referenced author's pubkey in a later position of the tag, so
 *   that is read first; failing that, the store may already hold the event and
 *   know who wrote it. A hint we have neither way is simply not an addressee —
 *   this never goes to the relays to find out, because a publish must not
 *   block on resolving a reference.
 *
 * Today most of our own events happen to `p`-tag the same person the `a`/`e`
 * points at, so this changes little in practice. It matters for the next kind
 * that doesn't: a reply or reaction carrying only an `e` would have reached
 * nobody's inbox, silently.
 */
function addressees(signedEvent: NostrEvent): string[] {
  if (NOT_ADDRESSED_TO_P_TAGS.has(signedEvent.kind)) return [];
  const self = signedEvent.pubkey.toLowerCase();
  const out = new Set<string>();
  const add = (candidate: string | undefined) => {
    const pubkey = (candidate ?? "").toLowerCase();
    if (HEX64.test(pubkey) && pubkey !== self) out.add(pubkey);
  };

  for (const tag of signedEvent.tags || []) {
    const name = tag[0];
    const value = typeof tag[1] === "string" ? tag[1] : "";

    if (name === "p" || name === "P") add(value);
    else if (name === "a" || name === "A") add(value.split(":")[1]);
    else if (name === "e" || name === "E" || name === "q") {
      // A relay URL or a marker like "reply" can never look like a pubkey, so
      // scanning the rest of the tag is safe for both the NIP-10 shape
      // (`e, id, relay, marker, pubkey`) and the NIP-18 one (`q, id, relay, pubkey`).
      const hinted = tag.slice(2).find((entry) => typeof entry === "string" && HEX64.test(entry.toLowerCase()));
      if (hinted) add(hinted);
      else if (HEX64.test(value.toLowerCase())) add(eventStore.getEvent(value)?.pubkey);
    }
  }
  return Array.from(out);
}

/**
 * Where a signed event goes: the author's own write relays, the READ relays of
 * everyone it names, anything the caller adds, and our defaults as a floor.
 *
 * The inbox half is the part that was missing. A reply, a report, an RSVP or a
 * vouch that only lands on the author's relays never reaches the person it is
 * about — they are reading somewhere else, which is the whole point of them
 * having published a relay list.
 *
 * The recipient lookups are best-effort on a short deadline: a publish must not
 * hang because a stranger's kind-10002 is slow, and losing the inbox half is a
 * missed notification, not a lost event.
 */
/**
 * The NIP-85 relay when the build has one — a publish must never fail for its
 * absence. A kind-10040 points other apps AT this relay, so it has to hold the
 * declaration too; the author's outboxes alone are not enough.
 */
function nip85RelaySeed(): string[] {
  try {
    return [getNip85RelayUrl()];
  } catch {
    return [];
  }
}

/**
 * Where a signed event goes: the author's own write relays, the READ relays of
 * everyone it names, anything the caller adds, and our defaults as a floor.
 *
 * The inbox half is the part that was missing. A reply, a report, an RSVP or a
 * vouch that only lands on the author's relays never reaches the person it is
 * about — they are reading somewhere else, which is the whole point of them
 * having published a relay list.
 *
 * The recipient lookups are best-effort on a short deadline: a publish must not
 * hang because a stranger's kind-10002 is slow, and losing the inbox half is a
 * missed notification, not a lost event.
 */
export async function publishRelaysFor(signedEvent: NostrEvent, extraRelays: string[] = []): Promise<string[]> {
  const [own, inboxes] = await Promise.all([
    outboxRelays(signedEvent.pubkey, PROFILE_RELAYS).catch(() => PROFILE_RELAYS),
    inboxRelays(addressees(signedEvent), []).catch(() => [] as string[]),
  ]);
  // Seeded here rather than at the call sites: activate, update, republish and
  // deactivate all publish through this one function.
  const seed = signedEvent.kind === 10040 ? nip85RelaySeed() : [];
  // The search relay rides in PROFILE_RELAYS as a read fallback; it is an index, not a publish target.
  return dedupeRelays([...own, ...inboxes, ...seed, ...extraRelays]).filter((url) => url !== SEARCH_RELAY);
}

/**
 * Publish a signed event to everywhere it belongs.
 *
 * `extraRelays` is genuinely extra — it is UNIONED with the routed set, never a
 * replacement for it. (This argument used to be named `relays` and was silently
 * ignored, which is why `services/tags.ts` had to hand-roll `pool.publish`.)
 *
 * A published event lands in the EventStore, after the publish so routing above
 * still reads the old copy; store-first reads then see our own write.
 */
export async function publishToRelays(
  signedEvent: NostrEvent,
  extraRelays: string[] = [],
  /**
   * Answers once `need` relays accept (2 by default), and after 8 s with one: one that is down
   * or silent must not hold the button (lib/publishQuorum). The rest are still sent it, in the
   * background. While none has accepted it waits on, up to 30 s: called a failure any sooner, a
   * post that then lands is written twice. A caller that gives its own `timeoutMs` hears by then,
   * accepted or not. One that counts every answer asks for them all (`need: Infinity`).
   */
  { need = 2, timeoutMs }: { need?: number; timeoutMs?: number } = {},
): Promise<{
  success: boolean;
  relay?: string;
  error?: string;
  accepted?: number;
  total?: number;
  /** None accepted it, and one that was sent it never answered. It may be out all the same. */
  unanswered?: boolean;
}> {
  const writeRelays = await publishRelaysFor(signedEvent, extraRelays);

  const refused = new Set<string>();
  const { accepted, failed, total } = await publishUntilEnough(
    writeRelays,
    (url) =>
      pool
        .relay(url)
        .publish(signedEvent, { timeout: LAST_WAIT_MS })
        .then((r) => {
          if (!r.ok && !saidNothing({ ...r, from: url })) refused.add(url);
          return { ok: r.ok, from: url, message: r.message };
        }),
    { need, timeoutMs: timeoutMs ?? 8000, giveUpMs: timeoutMs ?? LAST_WAIT_MS },
  );
  if (accepted.length) {
    eventStore.add(signedEvent);
    return { success: true, relay: accepted[0], accepted: accepted.length, total };
  }
  const unanswered = failed.some((f) => !refused.has(f.from) && !refusesForGood(f));
  // A relay that said why speaks first; silence alone is not a no, and the send is still going.
  const said = failed.find((f) => f.message && !saidNothing(f));
  const error =
    said?.message ??
    (unanswered
      ? "The relays haven't answered yet. It may still go through, so check before you try again."
      : "All relays failed");
  return { success: false, error, accepted: 0, total, unanswered };
}

// ─── Native account creation + first-run auto-setup ──────────────────────────

// The NosFabrica/GrapeRank "seed" account. New users are no longer auto-followed
// to it; instead it's offered as a (preselected, removable) suggestion in the
// /welcome "Build your network" step so their trust calc has something to anchor
// on if they choose to keep it.
export const SEED_FOLLOW_NPUB = "npub1healthsx3swcgtknff7zwpg8aj2q7h49zecul5rz490f6z2zp59qnfvp8p";
export let SEED_FOLLOW_HEX = "";
try {
  const decoded = nip19.decode(SEED_FOLLOW_NPUB);
  if (decoded.type === "npub") SEED_FOLLOW_HEX = decoded.data as string;
} catch {}

/**
 * Publish the user's profile metadata (kind 0) and reflect it in the header.
 * Retries while propagation is thin (only 0-1 relays accepted) so the avatar/bio
 * actually reach the relays other clients read from, and (re)publishes the NIP-65
 * outbox list so outbox-model clients can find this kind-0. Resolves failure only
 * when zero relays accept after retries — so callers surface a real error instead
 * of the local cache masking a publish that never landed.
 */
const PROFILE_PUBLISH_BACKOFF_MS = [800, 2000];
export async function publishProfile(content: Record<string, unknown>, tags: string[][] = []): Promise<PublishOutcome> {
  // Pinned. The backoff below runs for seconds, which is long enough for an
  // account switch, and re-reading the Active Account per attempt would sign and
  // cache A's profile as B. `runInitialSetup` leans on this: it announces no relay
  // list of its own, since this one is pinned.
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };

  // Signed once, published up to three times. The retry is for thin propagation,
  // which is the relays' problem and not the signature's; kind 0 is replaceable,
  // so rebroadcasting the same event is idempotent. Re-signing meant a profile
  // save against an unresponsive bunker cost three approval prompts and three
  // 30-second deadlines before it gave up.
  let signed: Awaited<ReturnType<typeof signAs>>;
  try {
    signed = await signAs(account, { kind: 0, tags, content: JSON.stringify(content) });
    if (signed.kind !== 0) return { success: false, error: "Signer returned an unexpected event kind" };
  } catch (e) {
    return signingFailure(e);
  }

  let res = await publishToRelays(signed);
  for (let attempt = 0; attempt < PROFILE_PUBLISH_BACKOFF_MS.length; attempt++) {
    if ((res.accepted ?? (res.success ? 1 : 0)) >= 2) break; // broad enough
    await new Promise((r) => setTimeout(r, PROFILE_PUBLISH_BACKOFF_MS[attempt]));
    res = await publishToRelays(signed);
  }
  if (res.success) {
    try {
      cacheProfile(content as unknown as ProfileContent, account.pubkey);
    } catch {}
    // Pinned to the same Account, for the reason the profile publish above is:
    // this fires after the backoff, and `announceRelayListAs` would otherwise
    // re-read the Active one and stamp A's outbox list with B's key.
    void announceRelayListAs(account).catch(() => {});
  }
  // No `cancelled` here: signing already succeeded, so what's left is the relays'
  // answer. A declined unlock leaves above, through `signingFailure`.
  return { success: res.success, error: res.error };
}

/**
 * Publish a NIP-65 relay list (kind 10002) as the Active Account.
 *
 * This REPLACES whatever list the user has — kind 10002 is replaceable — so it
 * is only for a caller that means to set the list. Anything that merely wants
 * the user to be discoverable wants `announceRelayList`.
 */
export async function publishRelayList(relays: string[]): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  return publishRelayListAs(account, relays);
}

/** The same, for a caller that has already pinned which Account is publishing. */
async function publishRelayListAs(account: BrainstormAccount, relays: string[]): Promise<PublishOutcome> {
  const tags = relays.filter(Boolean).map((r) => ["r", r]);
  try {
    const signed = await signAs(account, { kind: 10002, tags, content: "" });
    if (signed.kind !== 10002) return { success: false, error: "Signer returned an unexpected event kind" };
    return await publishToRelays(signed);
  } catch (e) {
    return signingFailure(e);
  }
}

/**
 * Make sure this Account HAS a discoverable NIP-65 list — without overwriting
 * the one it already has.
 *
 * This used to sign a fresh kind-10002 carrying our five defaults every time a
 * profile was saved. Kind 10002 is replaceable, so a user who had curated their
 * relays in another client lost that list the first time they edited their bio
 * here, and every outbox-model client then routed them to our defaults instead
 * of to their own relays.
 *
 * So: if a list exists, re-broadcast that exact event (idempotent — same id,
 * same signature, no signer prompt) so it is present on the relays we read
 * from. Only a user who has never published one gets ours, and only as a
 * starting point they are free to change.
 */
async function announceRelayListAs(account: BrainstormAccount): Promise<PublishOutcome> {
  // Asked for before deciding, not just read from the store: "we have not
  // loaded it" and "it does not exist" are the same shape locally, and acting
  // on the first as if it were the second is exactly how the list got clobbered.
  const existing =
    (eventStore.getReplaceable(10002, account.pubkey) as NostrEvent | undefined) ??
    (await fetchOutboxRelayList(account.pubkey, 6000));

  if (existing) {
    const relays = dedupeRelays([...parseRelayList(existing).write, ...PROFILE_RELAYS]);
    try {
      const responses = await pool.publish(relays, existing);
      const accepted = responses.filter((r) => r.ok).length;
      return accepted
        ? { success: true, relay: responses.find((r) => r.ok)?.from }
        : { success: false, error: "All relays failed" };
    } catch {
      return { success: false, error: "All relays failed" };
    }
  }

  return publishRelayListAs(account, PROFILE_RELAYS);
}

/** `announceRelayListAs` for the Active Account. */
export async function announceRelayList(): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Not logged in" };
  return announceRelayListAs(account);
}

/**
 * The user's kind-10040 naming Brainstorm: every signal the Assistant publishes
 * (`signalRows`), plus every Trusted List kind when they have lists — merged
 * into the tags they already have (`existing`), so another provider's rows
 * survive. It used to be rebuilt from our two rows alone, dropping everything
 * else; and until #313 it named rank and followers only.
 */
export async function signNip85(
  serviceKey: string,
  relayHint: string,
  opts: { lists?: ListDesignation | null; existing?: string[][]; take?: readonly MapCategory[] } = {},
): Promise<NostrEvent> {
  const ours = [...signalRows(serviceKey, relayHint), ...(opts.lists ? listRows(opts.lists) : [])];
  return signAs(requireActiveAccount(), {
    kind: 10040,
    // Fill empty, never take: another Assistant's slots move only in the categories the caller chose.
    tags: planDesignation(opts.existing ?? [], ours, { self: serviceKey, take: opts.take }),
    content: "",
  });
}

export async function signNip85Deactivation(serviceKey: string, existing: string[][]): Promise<NostrEvent> {
  return signAs(requireActiveAccount(), {
    kind: 10040,
    tags: withoutProvider(existing, serviceKey),
    content: "",
  });
}

export interface ReportMetadata {
  reporterPubkey: string;
  targetPubkey: string;
  reportType: string;
  timestamp: number;
  reason: string;
}

export interface MuteMetadata {
  muterPubkey: string;
  timestamp: number;
}

/** A kind-1984 event as a report about `targetPubkey`. */
export function reportAbout(event: NostrEvent, targetPubkey: string): ReportMetadata {
  return {
    reporterPubkey: event.pubkey,
    targetPubkey,
    // The `p` tag naming the target carries the NIP-56 report type.
    reportType: event.tags.find((tag) => tag[0] === "p" && tag[1] === targetPubkey && tag[2])?.[2] ?? "other",
    timestamp: event.created_at,
    reason: event.content || "",
  };
}

export async function fetchReportsForPubkey(targetPubkey: string, timeoutMs = 12000): Promise<ReportMetadata[]> {
  const events = await requestAll(PROFILE_RELAYS, { kinds: [1984], "#p": [targetPubkey] }, timeoutMs);
  return events.map((event) => reportAbout(event, targetPubkey));
}

export async function fetchReportsByPubkey(reporterPubkey: string, timeoutMs = 12000): Promise<ReportMetadata[]> {
  const relays = await outboxRelays(reporterPubkey, PROFILE_RELAYS);
  const events = await requestAll(relays, { kinds: [1984], authors: [reporterPubkey] }, timeoutMs);
  return events.flatMap((event) =>
    event.tags
      .filter((tag) => tag[0] === "p" && tag[1])
      .map((tag) => ({
        reporterPubkey: event.pubkey,
        targetPubkey: tag[1],
        reportType: tag[2] || "other",
        timestamp: event.created_at,
        reason: event.content || "",
      })),
  );
}

export async function fetchMuteListTimestamp(
  muterPubkey: string,
  timeoutMs = 10000,
): Promise<MuteMetadata | undefined> {
  try {
    const relays = await outboxRelays(muterPubkey, PROFILE_RELAYS);
    const event = await requestOne(relays, { kinds: [10000], authors: [muterPubkey] }, timeoutMs);

    if (!event) return undefined;

    return {
      muterPubkey,
      timestamp: event.created_at,
    };
  } catch {}
  return undefined;
}

export interface NostrSearchResult {
  pubkey: string;
  npub: string;
  name?: string;
  displayName?: string;
  picture?: string;
  about?: string;
  nip05?: string;
}

export async function searchNostrProfiles(
  query: string,
  options: { limit?: number; timeoutMs?: number } = {},
): Promise<NostrSearchResult[]> {
  const { limit = 10, timeoutMs = 5000 } = options;
  const relay = searchRelay();
  if (!relay) return [];
  // The relay refuses a read naming no observer (`auth-required:`).
  const observer = await resolveHouseObserver().catch(() => null);
  const ask = (search: string) => requestAll([relay.url], { kinds: [0], search, limit }, timeoutMs);
  const ranked = withObserver(query, observer);
  const unranked = withObserver(query, null);
  let events = await ask(ranked);
  // Newcomers sit below the house trust floor; an admin still needs to find them.
  if (!events.some((e) => e.kind === 0) && ranked !== unranked) events = await ask(unranked);
  const seen = new Set<string>();
  const results: NostrSearchResult[] = [];
  for (const event of events) {
    if (event.kind !== 0 || seen.has(event.pubkey)) continue;
    seen.add(event.pubkey);
    const content = getProfileContent(event);
    results.push({
      pubkey: event.pubkey,
      npub: nip19.npubEncode(event.pubkey),
      name: content?.name || undefined,
      displayName: nameIn({ display_name: content?.display_name, displayName: content?.displayName }, { legacy: true }),
      picture: content?.picture || undefined,
      about: content?.about || undefined,
      nip05: content?.nip05 || undefined,
    });
  }
  return results;
}

export { eventStore, pool };
