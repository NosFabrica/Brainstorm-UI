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
  withTested,
  worstFirst,
  type AccountReadings,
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
import { probeReplaceable } from "@/lib/replaceableDraft";
import { apiClient } from "@/services/api";
import { askCompromised } from "@/services/compromised";
import { fetchEventsByAuthors, getNip85RelayUrl } from "@/services/nostr";
import { fetchNotices } from "@/services/notices";
import { serverMs } from "@/services/queries/graperank";
import { getFollowedPubkeys } from "@/services/socialActions";
import { hasSettledTrustSignals, lookupTrustSignals } from "@/services/trustSignals";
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

async function flagged(me: string): Promise<boolean | undefined> {
  const signals = await orUnknown(lookupTrustSignals(me, { now: true }));
  // A failed request answers "not flagged" too, and remembers nothing.
  return signals && hasSettledTrustSignals(me) ? signals.flagged : undefined;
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

async function look(me: string, send: boolean): Promise<HealthRead> {
  const account: BrainstormAccount | undefined = activeAccount();
  if (!account || account.pubkey !== me) throw new Error("this account isn't the one signed in");
  const [profile, contacts, relays, inbox, files, compromised, isFlagged, run, scores] = await Promise.all([
    ownEvent(PROFILE_KIND, me),
    ownEvent(FOLLOWS_KIND, me),
    ownEvent(RELAY_LIST_KIND, me),
    ownEvent(DM_RELAY_LIST_KIND, me),
    ownEvent(BLOSSOM_SERVER_LIST_KIND, me),
    orUnknown(askCompromised(me)),
    flagged(me),
    latestRun(),
    whoScores(me),
  ]);
  const { read, write } = relays ? parseRelayList(relays) : { read: [], write: [] };
  const inboxes = parseDmRelays(inbox);
  const servers = parseBlossomServers(files);
  const follows = contacts ? getFollowedPubkeys(contacts as never) : new Set<string>();
  const count = (event: NostrEvent | null | undefined, n: number) => (event === undefined ? undefined : n);

  const [ofRelays, ofServers, theProfile] = await Promise.all([
    checkRelays({
      me,
      read,
      write,
      inbox: inboxes,
      known: [profile, contacts, relays].filter((e): e is NostrEvent => !!e),
      follows,
      send,
      signAsMe: (template) => {
        if (activeAccount()?.pubkey !== me) throw new Error("this account isn't the one signed in");
        return signAs(account, template);
      },
      replies: () => fetchNotices(me) as Promise<NostrEvent[]>,
      deleted: async (e) =>
        ((await fetchEventsByAuthors([e.pubkey], { kinds: [5], "#e": [e.id], limit: 1 })) as NostrEvent[]).length > 0,
    }),
    checkServers({ servers, send, account }),
    profileOf(profile, me),
  ]);
  // Relays that answered show the connection is there, and so a server that didn't is down.
  const online = ofRelays.reached || ofServers.reached;
  const checks: HealthCheck[] = [
    ...accountChecks({
      compromised,
      flagged: isFlagged,
      backup: canBackUp(account) ? (backupNeed(account) ?? "done") : "elsewhere",
      profile: theProfile,
      follows: count(contacts, follows.size),
      run,
      scores,
      lists: {
        relays: count(relays, read.length + write.length),
        "dm-inbox-relays": count(inbox, inboxes.length),
        "file-servers": count(files, servers.length),
      },
    }),
    ...ofRelays.rows,
    ...unlessOffline(ofServers.rows, online),
  ];
  return { checks: worstFirst(checks), at: Date.now(), ...(send && { testedAt: Date.now() }) };
}

/** Looks, and sends nothing. What a test found lately still stands where looking can't tell. */
export async function checkAccount(me: string): Promise<HealthRead> {
  const found = await look(me, false);
  const tested = lastTested.get(me);
  if (!tested?.testedAt || Date.now() - tested.testedAt > TESTED_FOR_MS) return found;
  return { ...found, checks: worstFirst(withTested(found.checks, tested.checks)), testedAt: tested.testedAt };
}

/** The same look, and sends to each relay and server: only ever on the person's press. */
export async function testSending(me: string): Promise<HealthRead> {
  const found = await look(me, true);
  lastTested.set(me, found);
  return found;
}
