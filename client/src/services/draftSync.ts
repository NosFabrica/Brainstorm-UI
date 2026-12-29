/**
 * What a person is writing, on every device they sign in on: this device's articles and posts
 * (lib/articles/drafts, lib/postDrafts) met with the ones their relays hold for them, each locked to
 * their own key (NIP-37). What comes of two copies is lib/draftMeet; here are the relays, the signer
 * and the times it runs.
 *
 * With a key kept in this browser it runs by itself. An outside signer (an extension, a phone) shows its
 * owner a prompt for each draft it opens or locks, so it is asked only once they have said to
 * (`SyncRow.on`), and then as a draft is opened and left, never while they type; a no turns it off.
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
  articleDrafts,
  keepSyncRow,
  newArticleId,
  onArticleDrafts,
  replaceArticles,
  syncRow,
} from "@/lib/articles/drafts";
import { ARTICLE_RULES, unwrapped, wrapped } from "@/lib/articles/sync";
import { ARTICLE_KIND, writtenHere } from "@/lib/articles/template";
import type { ArticleDraft } from "@/lib/articles/article";
import { DRAFT_KIND, HELD_FOR, meetDrafts, type DraftRules, type Held, type Met } from "@/lib/draftMeet";
import { keepPostsMet, onPostDrafts, postDrafts, postsMet, replacePosts, type PostDraft } from "@/lib/postDrafts";
import { POST_KIND, POST_RULES, unwrappedPost, wrappedPost } from "@/lib/postSync";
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

export interface DraftSync {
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

/** Where one kind of draft is kept here, and how it is sent. */
interface Shelf<D> {
  kind: number;
  all: (me: string) => D[];
  replace: (me: string, drafts: D[]) => boolean;
  met: (me: string) => Met;
  keepMet: (me: string, part: Partial<Met>) => void;
  rules: DraftRules<D>;
  wrapped: (me: string, draft: D) => string;
  unwrapped: (plain: string, id: string) => D | null;
}

const ARTICLES: Shelf<ArticleDraft> = {
  kind: ARTICLE_KIND,
  all: articleDrafts,
  replace: replaceArticles,
  met: syncRow,
  keepMet: keepSyncRow,
  rules: ARTICLE_RULES,
  wrapped,
  unwrapped,
};
const POSTS: Shelf<PostDraft> = {
  kind: POST_KIND,
  all: postDrafts,
  replace: replacePosts,
  met: postsMet,
  keepMet: keepPostsMet,
  rules: POST_RULES,
  wrapped: wrappedPost,
  unwrapped: unwrappedPost,
};

const states = new Map<string, DraftSync>();
const watchers = new Set<() => void>();
const OFF: DraftSync = { state: "off", long: [] };
const LOOKING: DraftSync = { state: "syncing", long: [] };

/** Whether it may run with nobody asked, as far as can be told at once: a locked key says later. */
function runsAlone(me: string): boolean {
  const account = activeAccount();
  return !!account && account.pubkey === me && (!hasExternalSigner(account) || !!syncRow(me).on);
}

export const draftSync = (me: string): DraftSync => states.get(me) ?? (runsAlone(me) ? LOOKING : OFF);

function say(me: string, part: Partial<DraftSync>): void {
  states.set(me, { ...draftSync(me), ...part });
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
export function syncDrafts(me: string, { asked = false } = {}): Promise<void> {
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

const tagOf = (event: NostrEvent, name: string) => event.tags.find((t) => t[0] === name)?.[1];

/** The shared copies of one kind that this device hasn't met, opened. */
async function openShared<D>(
  me: string,
  account: BrainstormAccount,
  shelf: Shelf<D>,
  events: NostrEvent[],
): Promise<Record<string, Held<D>>> {
  const newest = new Map<string, NostrEvent>();
  for (const event of events) {
    const id = tagOf(event, "d");
    if (id && tagOf(event, "k") === String(shelf.kind) && writtenHere(event) && beats(event, newest.get(id)))
      newest.set(id, event);
  }
  const met = shelf.met(me).drafts;
  const shared: Record<string, Held<D>> = {};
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
    const draft = shelf.unwrapped(plain, id);
    if (draft) shared[id] = { event, at, draft };
  }
  return shared;
}

async function exchange(me: string, account: BrainstormAccount): Promise<DraftSync> {
  const relays = await outboxRelays(me, PROFILE_RELAYS);
  const { events, reach } = await requestAllWithReach(
    relays,
    { kinds: [DRAFT_KIND], authors: [me], "#k": [String(ARTICLE_KIND), String(POST_KIND)], limit: 400 },
    READ_MS,
  );
  // Too few answered to know what is there: nothing of theirs is written over.
  const sure = reach.answered.length * 2 > reach.asked.length;
  const articles = await exchangeShelf(me, account, ARTICLES, events, sure);
  if (articles.state === "off") return articles;
  const posts = await exchangeShelf(me, account, POSTS, events, sure);
  if (posts.state === "off") return posts;
  const all = articles.state === "synced" && posts.state === "synced";
  // Each kind's, so a device that has met the articles alone hasn't met them all.
  if (sure) keepSyncRow(me, { met: Date.now() });
  return { state: all ? "synced" : "waiting", long: [...articles.long, ...posts.long] };
}

async function exchangeShelf<D extends { id: string; at: number }>(
  me: string,
  account: BrainstormAccount,
  shelf: Shelf<D>,
  events: NostrEvent[],
  sure: boolean,
): Promise<DraftSync> {
  const shared = await openShared(me, account, shelf, events);
  if (!mine(me)) return OFF;
  typing.forEach((keep) => keep());
  const { drafts: synced, gone } = shelf.met(me);
  const now = Math.floor(Date.now() / 1000);
  const met = meetDrafts({ drafts: shelf.all(me), synced, gone, shared, now, newId: newArticleId }, shelf.rules);
  // Not remembered as met where the browser had no room for what came.
  if (Object.keys(shared).length && !shelf.replace(me, met.drafts)) return { state: "waiting", long: [] };
  shelf.keepMet(me, { drafts: met.synced, gone: met.clear.filter((id) => gone.includes(id)) });

  const long: string[] = [];
  let all = sure;
  for (const id of met.send) {
    if (!sure && met.synced[id]) continue;
    const draft = shelf.all(me).find((d) => d.id === id);
    if (!draft) continue;
    const plain = shelf.wrapped(me, draft);
    if (new TextEncoder().encode(plain).length > MOST_BYTES) long.push(id);
    else {
      const locked = await account.nip44!.encrypt(me, plain);
      all = (await send(me, account, shelf, id, locked, shelf.rules.wordsOf(draft))) && all;
    }
  }
  if (sure) for (const id of met.clear) all = (await send(me, account, shelf, id, "", "")) && all;
  return { state: all ? "synced" : "waiting", long };
}

/** Whether a relay took it. */
async function send<D>(
  me: string,
  account: BrainstormAccount,
  shelf: Shelf<D>,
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
      ["k", String(shelf.kind)],
      ["expiration", String(now + HELD_FOR)],
    ],
    // Past the copy met, so relays keep this one where this device's clock is behind.
    created_at: Math.max(now, (shelf.met(me).drafts[id]?.at ?? 0) + 1),
  });
  const { success }: PublishOutcome = await publishToRelays(signed, [], { need: 2 });
  if (!success) return false;
  const { drafts, gone } = shelf.met(me);
  shelf.keepMet(me, {
    drafts: { ...drafts, [id]: { event: signed.id, at: signed.created_at, words } },
    ...(!words && { gone: gone.filter((other) => other !== id) }),
  });
  return true;
}

/** Whether this device has anything the others don't. */
function ahead(me: string): boolean {
  const { long } = draftSync(me);
  const now = Math.floor(Date.now() / 1000);
  const has = <D extends { id: string; at: number }>(shelf: Shelf<D>) => {
    const { drafts: synced, gone } = shelf.met(me);
    const { send: sends, clear } = meetDrafts(
      { drafts: shelf.all(me), synced, gone, shared: {}, now, newId: () => "" },
      shelf.rules,
    );
    return clear.length > 0 || sends.some((id) => !long.includes(id));
  };
  return has(ARTICLES) || has(POSTS);
}

const soon = new Map<string, ReturnType<typeof setTimeout>>();

/** Sends what is written once it has been left a while. Only with a key kept here: nothing prompts. */
export function syncSoon(me: string): void {
  const account = mine(me);
  if (!account || hasExternalSigner(account) || !ahead(me)) return;
  clearTimeout(soon.get(me));
  soon.set(
    me,
    setTimeout(() => void syncDrafts(me), PAUSE_MS),
  );
}

/** Sends what is new here now, not in the next pause: a draft is left. */
export function sendOnLeaving(me: string): void {
  if (!runsAlone(me) || !ahead(me)) return;
  clearTimeout(soon.get(me));
  void syncDrafts(me);
}

/** While a page of the writer's drafts is open: met as it opens, sent in the pauses and as it is left. */
export function useDraftSync(me: string | undefined): DraftSync {
  useEffect(() => {
    if (!me) return;
    void syncDrafts(me);
    let last = Date.now();
    const stops = [onArticleDrafts, onPostDrafts].map((on) => on(() => syncSoon(me)));
    // Not for an outside signer: closing its prompt brings the page back, which would open the next.
    const turned = () => {
      const account = mine(me);
      if (!account || hasExternalSigner(account)) return;
      if (document.visibilityState === "hidden") return sendOnLeaving(me);
      if (Date.now() - last < FRESH_MS) return;
      last = Date.now();
      void syncDrafts(me);
    };
    document.addEventListener("visibilitychange", turned);
    window.addEventListener("online", turned);
    return () => {
      stops.forEach((stop) => stop());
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
    () => (me ? draftSync(me) : OFF),
  );
}
