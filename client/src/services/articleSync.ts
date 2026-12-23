/**
 * The articles a person is writing, on every device they sign in on: this device's (lib/articles/drafts)
 * met with the ones their relays hold for them, each locked to their own key (NIP-37). What comes of two
 * copies is lib/articles/sync; here are the relays, the signer and the times it runs.
 *
 * With a key kept in this browser it runs by itself. An outside signer (an extension, a phone) shows its
 * owner a prompt for each article it opens or locks, so it is asked only once they have said to
 * (`SyncRow.on`), and then as an article is opened and left, never while they type; a no turns it off.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { NostrEvent } from "nostr-tools";
import {
  activeAccount,
  canSignSilently,
  hasExternalSigner,
  signAs,
  signerFailure,
  type PublishOutcome,
} from "@/accounts/signing";
import type { BrainstormAccount } from "@/accounts/metadata";
import {
  articleDraft,
  articleDrafts,
  keepSyncRow,
  newArticleId,
  onArticleDrafts,
  replaceArticles,
  syncRow,
} from "@/lib/articles/drafts";
import { DRAFT_KIND, HELD_FOR, meet, unwrapped, wordsOf, wrapped, type Held } from "@/lib/articles/sync";
import { ARTICLE_KIND, writtenHere } from "@/lib/articles/template";
import { PROFILE_RELAYS } from "@/lib/relays";
import { beats, requestAllWithReach } from "@/lib/relayRequest";
import { outboxRelays } from "@/lib/relayRouting";
import { publishToRelays } from "@/services/nostr";

export type SyncState =
  /** Not asked for yet: an outside signer, or a key that is locked. */
  | "off"
  | "syncing"
  | "synced"
  /** Kept here; the relays, or the signer, didn't answer. */
  | "waiting"
  /** The signer can't lock anything (NIP-44). */
  | "unable";

export interface ArticleSync {
  state: SyncState;
  /** Those over what one event can hold, kept on this device only. */
  long: string[];
}

/** The most NIP-44 locks at once, in bytes. */
const MOST_BYTES = 65_535;
const READ_MS = 6000;
/** How long after the last change they are sent. */
const PAUSE_MS = 10_000;
/** Coming back to the page asks again only after this long. */
const FRESH_MS = 30_000;

const states = new Map<string, ArticleSync>();
const watchers = new Set<() => void>();
const OFF: ArticleSync = { state: "off", long: [] };
const LOOKING: ArticleSync = { state: "syncing", long: [] };

/** Whether it may run with nobody asked, as far as can be told at once: a locked key says later. */
function runsAlone(me: string): boolean {
  const account = activeAccount();
  return !!account && account.pubkey === me && (!hasExternalSigner(account) || !!syncRow(me).on);
}

export const articleSync = (me: string): ArticleSync => states.get(me) ?? (runsAlone(me) ? LOOKING : OFF);

function say(me: string, part: Partial<ArticleSync>): void {
  states.set(me, { ...articleSync(me), ...part });
  watchers.forEach((changed) => changed());
}

/** Whether syncing asks an extension or a phone, which may show its owner a prompt. */
export function asksOutside(): boolean {
  const account = activeAccount();
  return !!account && hasExternalSigner(account);
}

/** Pages with words typed and not yet kept, which are kept before two copies are met. */
const typing = new Set<() => void>();
export function beforeMeeting(keep: () => void): () => void {
  typing.add(keep);
  return () => void typing.delete(keep);
}

let queue: Promise<unknown> = Promise.resolve();

/** Meets the shared copies and sends what is new here. One at a time. `asked`: the person pressed for it. */
export function syncArticles(me: string, { asked = false } = {}): Promise<void> {
  const run = queue.then(() => sync(me, asked));
  queue = run.catch(() => {});
  return run;
}

const mine = (me: string): BrainstormAccount | undefined => {
  const account = activeAccount();
  return account?.pubkey === me ? account : undefined;
};

async function sync(me: string, asked: boolean): Promise<void> {
  const account = mine(me);
  if (!account) return;
  if (!asked && !(hasExternalSigner(account) ? syncRow(me).on : await canSignSilently(account)))
    return say(me, { state: "off" });
  if (!account.nip44) return say(me, { state: "unable" });
  if (asked) keepSyncRow(me, { on: true });
  say(me, { state: "syncing" });
  try {
    say(me, await exchange(me, account));
  } catch (error) {
    const failure = signerFailure(error, { heldHere: !hasExternalSigner(account) });
    const no = failure === "cancelled" || failure === "refused" || failure === "wrong-account";
    if (no) keepSyncRow(me, { on: false });
    say(me, { state: no ? "off" : "waiting" });
  }
}

/** The shared copies this device hasn't met, opened. */
async function readShared(
  me: string,
  account: BrainstormAccount,
): Promise<{ shared: Record<string, Held>; sure: boolean }> {
  const relays = await outboxRelays(me, PROFILE_RELAYS);
  const { events, reach } = await requestAllWithReach(
    relays,
    { kinds: [DRAFT_KIND], authors: [me], "#k": [String(ARTICLE_KIND)], limit: 200 },
    READ_MS,
  );
  const newest = new Map<string, NostrEvent>();
  for (const event of events) {
    const id = event.tags.find((t) => t[0] === "d")?.[1];
    if (id && writtenHere(event) && beats(event, newest.get(id))) newest.set(id, event);
  }
  const met = syncRow(me).drafts;
  const shared: Record<string, Held> = {};
  for (const [id, { id: event, created_at: at, content }] of newest) {
    if (met[id] && (met[id].event === event || at <= met[id].at)) continue;
    if (!content) {
      shared[id] = { event, at, draft: null };
      continue;
    }
    let plain: string;
    try {
      plain = await account.nip44!.decrypt(me, content);
    } catch (error) {
      // One this key doesn't open never will: the others go on without it.
      if (signerFailure(error, { heldHere: !hasExternalSigner(account) }) === "broken") continue;
      throw error;
    }
    const draft = unwrapped(plain, id);
    if (draft) shared[id] = { event, at, draft };
  }
  // Too few answered to know what is there: nothing of theirs is written over.
  return { shared, sure: reach.answered.length * 2 > reach.asked.length };
}

async function exchange(me: string, account: BrainstormAccount): Promise<ArticleSync> {
  const { shared, sure } = await readShared(me, account);
  if (!mine(me)) return OFF;
  typing.forEach((keep) => keep());
  const row = syncRow(me);
  const met = meet({
    drafts: articleDrafts(me),
    synced: row.drafts,
    gone: row.gone,
    shared,
    now: Math.floor(Date.now() / 1000),
    newId: newArticleId,
  });
  // Not remembered as met where the browser had no room for what came.
  if (Object.keys(shared).length && !replaceArticles(me, met.drafts)) return { state: "waiting", long: [] };
  keepSyncRow(me, { drafts: met.synced, gone: met.clear, ...(sure && { met: Date.now() }) });

  const long: string[] = [];
  let all = sure;
  for (const id of met.send) {
    if (!sure && met.synced[id]) continue;
    const draft = articleDraft(me, id);
    if (!draft) continue;
    const plain = wrapped(me, draft);
    if (new TextEncoder().encode(plain).length > MOST_BYTES) long.push(id);
    else all = (await send(me, account, id, await account.nip44!.encrypt(me, plain), wordsOf(draft))) && all;
  }
  if (sure) for (const id of met.clear) all = (await send(me, account, id, "", "")) && all;
  return { state: all ? "synced" : "waiting", long };
}

/** Whether a relay took it. */
async function send(
  me: string,
  account: BrainstormAccount,
  id: string,
  content: string,
  words: string,
): Promise<boolean> {
  if (!mine(me)) return false;
  const now = Math.floor(Date.now() / 1000);
  const signed = await signAs(account, {
    kind: DRAFT_KIND,
    content,
    tags: [
      ["d", id],
      ["k", String(ARTICLE_KIND)],
      ["expiration", String(now + HELD_FOR)],
    ],
    // Past the copy met, so relays keep this one where this device's clock is behind.
    created_at: Math.max(now, (syncRow(me).drafts[id]?.at ?? 0) + 1),
  });
  const { success }: PublishOutcome = await publishToRelays(signed, [], { need: 2 });
  if (!success) return false;
  const row = syncRow(me);
  keepSyncRow(me, {
    drafts: { ...row.drafts, [id]: { event: signed.id, at: signed.created_at, words } },
    ...(!words && { gone: row.gone.filter((other) => other !== id) }),
  });
  return true;
}

/** Whether this device has anything the others don't. */
function ahead(me: string): boolean {
  const { drafts, gone } = syncRow(me);
  const { send: sends, clear } = meet({
    drafts: articleDrafts(me),
    synced: drafts,
    gone,
    shared: {},
    now: Math.floor(Date.now() / 1000),
    newId: () => "",
  });
  const { long } = articleSync(me);
  return clear.length > 0 || sends.some((id) => !long.includes(id));
}

const soon = new Map<string, ReturnType<typeof setTimeout>>();

/** Sends what is written once it has been left a while. Only with a key kept here: nothing prompts. */
export function syncSoon(me: string): void {
  const account = mine(me);
  if (!account || hasExternalSigner(account) || !ahead(me)) return;
  clearTimeout(soon.get(me));
  soon.set(
    me,
    setTimeout(() => void syncArticles(me), PAUSE_MS),
  );
}

/** Sends what is new here now, not in the next pause: an article is left. */
export function sendOnLeaving(me: string): void {
  if (!runsAlone(me) || !ahead(me)) return;
  clearTimeout(soon.get(me));
  void syncArticles(me);
}

/** While a page of the writer's articles is open: met as it opens, sent in the pauses and as it is left. */
export function useArticleSync(me: string | undefined): ArticleSync {
  useEffect(() => {
    if (!me) return;
    void syncArticles(me);
    let last = Date.now();
    const stop = onArticleDrafts(() => syncSoon(me));
    // Not for an outside signer: closing its prompt brings the page back, which would open the next.
    const turned = () => {
      const account = mine(me);
      if (!account || hasExternalSigner(account)) return;
      if (document.visibilityState === "hidden") return sendOnLeaving(me);
      if (Date.now() - last < FRESH_MS) return;
      last = Date.now();
      void syncArticles(me);
    };
    document.addEventListener("visibilitychange", turned);
    window.addEventListener("online", turned);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", turned);
      window.removeEventListener("online", turned);
      sendOnLeaving(me);
    };
  }, [me]);
  return useSyncExternalStore(
    (changed) => {
      watchers.add(changed);
      return () => void watchers.delete(changed);
    },
    () => (me ? articleSync(me) : OFF),
  );
}
