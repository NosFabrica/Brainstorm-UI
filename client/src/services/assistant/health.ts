/**
 * The person's account, checked for the chat (lib/assistant/health `check_account`) and its card:
 * read from Brainstorm's server and their relays, then judged by lib/accountHealth.
 *
 * Every read here must be able to say "I couldn't tell": it is `undefined`, never a guess, and shows
 * as not checked. So this asks the ones that keep "no" and "no answer" apart (`probeReplaceable`,
 * `askCompromised`), and not the ones that settle a failure as "fine".
 */
import type { NostrEvent } from "nostr-tools";
import { backupNeed, canBackUp } from "@/accounts/backup";
import type { BrainstormAccount } from "@/accounts/metadata";
import { activeAccount, signAs } from "@/accounts/signing";
import {
  accountChecks,
  markDeadLists,
  withTested,
  worstFirst,
  type AccountReadings,
  type CheckedList,
  type HealthCheck,
  type HealthRead,
} from "@/lib/accountHealth";
import { BLOSSOM_SERVER_LIST_KIND, parseBlossomServers } from "@/lib/blossomServers";
import { DM_RELAY_LIST_KIND, parseDmRelays } from "@/lib/dm/inboxRelays";
import { runOf } from "@/lib/graperankRun";
import { verifyNip05 } from "@/lib/nip05";
import { activationOf, missingSignals, trustProviderStatusOf } from "@/lib/nip85Declaration";
import { profileContentOf } from "@/lib/profileContent";
import { unlessOffline } from "@/lib/relayHealth";
import { parseRelayList, RELAY_LIST_KIND } from "@/lib/relayList";
import { inTurn } from "@/lib/inTurn";
import { requestAllWithReach } from "@/lib/relayRequest";
import { dedupeRelays, loadRelayLists } from "@/lib/relayRouting";
import { probeReplaceable } from "@/lib/replaceableDraft";
import { apiClient } from "@/services/api";
import { askCompromised } from "@/services/compromised";
import { getNip85RelayUrl } from "@/services/nostr";
import { fetchNotices } from "@/services/notices";
import { serverMs } from "@/services/queries/graperank";
import { getFollowedPubkeys } from "@/services/socialActions";
import { checkServers } from "./healthFiles";
import { checkRelays } from "./healthRelays";

const PROFILE_KIND = 0;
const FOLLOWS_KIND = 3;
const TREASURE_MAP_KIND = 10040;
const READ_MS = 12_000;
/** How long what a test of sending found stands in for a later look that can't tell. */
const TESTED_FOR_MS = 15 * 60_000;

/** The answer, or undefined: too late, or none. */
async function orUnknown<T>(ask: Promise<T>, ms = READ_MS): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), ms)));
  try {
    return await Promise.race([ask, late]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** The newest of one of their own; null: they have none; undefined: nobody could say. */
const ownEvent = (kind: number, me: string): Promise<NostrEvent | null | undefined> =>
  orUnknown(probeReplaceable(kind, me)).then((p) => p?.event ?? (p?.provenAbsent ? null : undefined));

/** Asked now, not of services/trustSignals: that remembers an answer for as long as the page is open. */
async function flagged(me: string): Promise<boolean | undefined> {
  const found = await orUnknown(apiClient.getTrustSignals([me]));
  return found ? (found.get(me)?.flagged ?? false) : undefined;
}

/**
 * Whether its author deleted it. "No" only where every relay they post to said so: one that didn't
 * answer may be the one that holds the deletion.
 */
async function deleted(event: NostrEvent): Promise<boolean | undefined> {
  const theirs = dedupeRelays((await loadRelayLists([event.pubkey])).get(event.pubkey)?.write ?? []);
  const filter = { kinds: [5], authors: [event.pubkey], "#e": [event.id], limit: 1 };
  const { events, reach } = await requestAllWithReach(theirs, filter, 5_000);
  if (events.length) return true;
  return theirs.length && reach.answered.length === theirs.length ? false : undefined;
}

async function latestRun(): Promise<AccountReadings["run"]> {
  const raw = await orUnknown(apiClient.getGrapeRankResult());
  const run = runOf<Record<string, unknown>>(raw);
  return run ? { ...run, updatedAt: serverMs(run.updated_at) ?? serverMs(run.created_at) } : run;
}

async function whoScores(me: string): Promise<AccountReadings["scores"]> {
  const [map, history] = await Promise.all([ownEvent(TREASURE_MAP_KIND, me), orUnknown(apiClient.getUserHistory())]);
  if (map === undefined) return undefined;
  if (map === null) return "none";
  let relay: string;
  try {
    relay = getNip85RelayUrl();
  } catch {
    return undefined;
  }
  const mine = (history as { data?: { ta_pubkey?: string | null } } | undefined)?.data?.ta_pubkey;
  const status = trustProviderStatusOf(map, mine, relay);
  // Someone else's, or ours? Only the server knows which is theirs.
  if (status === "other" && !mine) return undefined;
  return activationOf(status, missingSignals(map, mine, relay));
}

async function profileOf(event: NostrEvent | null | undefined, me: string): Promise<AccountReadings["profile"]> {
  if (!event) return event;
  const { name, display_name, picture, nip05 } = profileContentOf(event) ?? {};
  const has = (v: unknown) => typeof v === "string" && !!v.trim();
  return {
    name: has(name) || has(display_name),
    picture: has(picture),
    ...(has(nip05) && { nip05, nip05Status: (await orUnknown(verifyNip05(nip05, me))) ?? "unknown" }),
  };
}

const lastTested = new Map<string, HealthRead>();

/** For tests. */
export const forgetTested = () => lastTested.clear();

async function look(me: string, send: ReadonlySet<CheckedList>): Promise<HealthRead> {
  const account: BrainstormAccount | undefined = activeAccount();
  if (!account || account.pubkey !== me) throw new Error("this account isn't the one signed in");
  // A signer shows one question at a time, whichever relay or server it is for.
  const signing = inTurn(1);
  const own = [PROFILE_KIND, FOLLOWS_KIND, RELAY_LIST_KIND, DM_RELAY_LIST_KIND, BLOSSOM_SERVER_LIST_KIND];
  const [profile, contacts, relays, inbox, files] = own.map((kind) => ownEvent(kind, me));

  // Each starts once what it needs is in: a slow answer about scores holds no relay up.
  const askRelays = async () => {
    const [theProfile, theContacts, list, inboxes] = await Promise.all([profile, contacts, relays, inbox]);
    const { read, write } = list ? parseRelayList(list) : { read: [], write: [] };
    return checkRelays({
      me,
      read,
      write,
      inbox: parseDmRelays(inboxes),
      known: [theProfile, theContacts, list].filter((e): e is NostrEvent => !!e),
      follows: followsOf(theContacts),
      send: send.has("relays"),
      sendInbox: send.has("dm-inbox-relays"),
      signAsMe: (template, declined) =>
        signing(async () => {
          if (declined()) throw new Error("declined");
          if (activeAccount()?.pubkey !== me) throw new Error("this account isn't the one signed in");
          return signAs(account, template);
        }),
      replies: () => fetchNotices(me) as Promise<NostrEvent[]>,
      deleted,
    });
  };
  const askServers = async () =>
    checkServers({ servers: parseBlossomServers(await files), send: send.has("file-servers"), account, signing });

  const [ofRelays, ofServers, theProfile, theContacts, list, inboxes, servers, compromised, isFlagged, run, scores] =
    await Promise.all([
      askRelays(),
      askServers(),
      profile.then((event) => profileOf(event, me)),
      contacts,
      relays,
      inbox,
      files,
      orUnknown(askCompromised(me)),
      flagged(me),
      latestRun(),
      whoScores(me),
    ]);
  const count = (event: NostrEvent | null | undefined, n: number) => (event === undefined ? undefined : n);
  const { read, write } = list ? parseRelayList(list) : { read: [], write: [] };
  // Any answer shows the connection is there, and so whatever didn't answer is down.
  const online =
    ofRelays.reached || ofServers.reached || [compromised, isFlagged, run].some((answer) => answer !== undefined);
  const checks: HealthCheck[] = [
    ...accountChecks({
      compromised,
      flagged: isFlagged,
      backup: canBackUp(account) ? (backupNeed(account) ?? "done") : "elsewhere",
      profile: theProfile,
      follows: count(theContacts, followsOf(theContacts).size),
      run,
      scores,
      lists: {
        relays: count(list, read.length + write.length),
        "dm-inbox-relays": count(inboxes, parseDmRelays(inboxes).length),
        "file-servers": count(servers, parseBlossomServers(servers).length),
      },
    }),
    ...unlessOffline([...ofRelays.rows, ...ofServers.rows], online),
  ];
  return { checks: worstFirst(markDeadLists(checks)), at: Date.now(), ...(send.size && { testedAt: Date.now() }) };
}

const followsOf = (contacts: NostrEvent | null | undefined) =>
  contacts ? getFollowedPubkeys(contacts as never) : new Set<string>();

/** Looks, and sends nothing. What a test found lately still stands where looking can't tell. */
export async function checkAccount(me: string): Promise<HealthRead> {
  const found = await look(me, new Set());
  const tested = lastTested.get(me);
  if (!tested?.testedAt || Date.now() - tested.testedAt > TESTED_FOR_MS) return found;
  const checks = worstFirst(markDeadLists(withTested(found.checks, tested.checks)));
  return { ...found, checks, testedAt: tested.testedAt };
}

const testing = new Map<string, Promise<HealthRead>>();

/**
 * The same look, and sends to each relay and server of `lists`, those the person was told of: only
 * ever on their press. Pressed again while it runs, it is the same test.
 */
export function testSending(me: string, lists: readonly CheckedList[]): Promise<HealthRead> {
  const running = testing.get(me);
  if (running) return running;
  const test = look(me, new Set(lists))
    .then((found) => {
      lastTested.set(me, found);
      return found;
    })
    .finally(() => testing.delete(me));
  testing.set(me, test);
  return test;
}
