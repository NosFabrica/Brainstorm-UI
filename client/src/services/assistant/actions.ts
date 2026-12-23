/**
 * The browser's side of what the chat and its screens can do to people and posts (lib/assistant/actions,
 * docs/adr/0017). Finding whom an act is for is reads only (`findWho`, `threadPeople`, `standingOf`).
 * Doing it (`runAct`) and undoing it (`undoAct`) sign as the person, and are called only from the
 * press of its card (components/acts/ActCard): nothing a model or a program says reaches them.
 */
import { nip19, type NostrEvent } from "nostr-tools";
import { activeAccount, signingFailure, type PublishOutcome } from "@/accounts/signing";
import type { PersonSeen, Standing } from "@/lib/assistant/actions/actions";
import type { ActRan, Does, HeldAct } from "@/lib/assistant/actions/act";
import type { FoundPerson } from "@/lib/assistant/posts/posts";
import { coordinateOf } from "@/lib/dlistFields";
import { nameOf } from "@/lib/displayName";
import { eventStore } from "@/lib/eventStore";
import { withListEdit } from "@/lib/listEdits";
import { addrCoord, replyRefs } from "@/lib/noteRefs";
import type { PostOn } from "@/lib/postTemplate";
import { LIKE } from "@/lib/reactionTemplate";
import { PROFILE_RELAYS } from "@/lib/relays";
import { probeReplaceable } from "@/lib/replaceableDraft";
import { askAnswer } from "@/lib/askOnce";
import { readRanks, type searchPovNow } from "@/services/assistant/search";
import { loadAddressForPage, loadEventForPage } from "@/services/eventPageLoad";
import { deletePosts, publishReaction, publishRepost, sendSigned, Unconfirmed } from "@/services/notes";
import { fetchEventsByAuthors, fetchProfileMap } from "@/services/nostr";
import {
  fetchContactList,
  fetchMuteList,
  followPubkeys,
  getFollowedPubkeys,
  getMutedPubkeys,
  mutePubkeys,
  reportUser,
  unfollowPubkeys,
  unmutePubkeys,
  type FollowOptions,
  type FollowOutcome,
} from "@/services/socialActions";
import { askReplies, REPLIES_WINDOW, repliesKey } from "@/services/threadReplies";

type Lens = { me: string; pov: ReturnType<typeof searchPovNow> };
const HEX64 = /^[0-9a-f]{64}$/;

const profilesOf = (pubkeys: string[]) =>
  fetchProfileMap(pubkeys, 4000, { warm: false }).catch(() => new Map() as Awaited<ReturnType<typeof fetchProfileMap>>);

/** The pubkey an npub, an nprofile or a whole hex key names; null for anything else. */
function keyIn(ref: string): string | null {
  const hex = ref.toLowerCase();
  if (HEX64.test(hex)) return hex;
  const code = /(?:npub1|nprofile1)[02-9ac-hj-np-z]+/i.exec(ref)?.[0].toLowerCase();
  if (!code) return null;
  try {
    const { type, data } = nip19.decode(code);
    return type === "npub" ? data : type === "nprofile" ? data.pubkey : null;
  } catch {
    return null;
  }
}

/**
 * Whom `ref` means: someone the conversation has met, by their short id; a whole key; whoever wrote a
 * post, by the post's id or a link; else everyone going by that name.
 */
export async function findWho(
  ref: string,
  {
    known,
    post,
    names,
  }: {
    /** Those the conversation has met, pubkey to name. */
    known: ReadonlyMap<string, string>;
    post: (ref: string) => Promise<PostOn | null>;
    names: (name: string) => Promise<FoundPerson[]>;
  },
): Promise<FoundPerson[]> {
  const asked = ref.trim().replace(/^(?:nostr:|@)/i, "");
  const met = /^person-([0-9a-f]{12,64})$/i.exec(asked)?.[1].toLowerCase();
  if (met) return [...known].filter(([pubkey]) => pubkey.startsWith(met)).map(([pubkey, name]) => ({ pubkey, name }));
  const key = keyIn(asked);
  // A whole hex could be a post's id as well as a key: one it is known to be is taken for that.
  const maybe = looksLikePost(asked) && (!key || (HEX64.test(asked) && !known.has(key)));
  const on = maybe ? await post(asked).catch((e) => (key ? null : Promise.reject(e))) : null;
  if (on) return [{ pubkey: on.event.pubkey, name: on.author }];
  if (key) return [{ pubkey: key, name: known.get(key) ?? nameOf(key, await profilesOf([key])) }];
  return looksLikePost(asked) ? [] : names(asked);
}
const looksLikePost = (ref: string) =>
  /^[0-9a-f]{8,64}$/i.test(ref) || /(?:note1|nevent1|naddr1)/i.test(ref) || /^https?:\/\//i.test(ref);

/** A list of theirs; null where the relays say there is none, and undefined where they didn't answer. */
async function ownList(
  kind: 3 | 10000,
  me: string,
): Promise<ReturnType<typeof fetchContactList> extends Promise<infer L> ? L | undefined : never> {
  const held = await (kind === 3 ? fetchContactList(me) : fetchMuteList(me)).catch(() => null);
  if (held) return held;
  const { event, provenAbsent } = await probeReplaceable(kind, me);
  return event ?? (provenAbsent ? null : undefined);
}

/** People with the person's own lists and trust beside them. A list or rank that can't be read is left out, not guessed. */
export async function seePeople(people: { pubkey: string; name: string; said?: string }[], { me, pov }: Lens) {
  const keys = people.map((p) => p.pubkey);
  const [contacts, mutes, ranks] = await Promise.all([
    ownList(3, me),
    ownList(10000, me),
    readRanks(keys, { pov, userPubkey: me }).catch(() => new Map<string, number>()),
  ]);
  const follows = contacts === undefined ? null : getFollowedPubkeys(contacts);
  const muted = mutes === undefined ? null : getMutedPubkeys(mutes);
  return people.map(({ pubkey, name, said }): PersonSeen => {
    const trust = ranks.get(pubkey);
    return {
      pubkey,
      name,
      ...(said !== undefined && { said }),
      ...(trust !== undefined && { trust: Math.round(trust) }),
      ...(follows && { follows: follows.has(pubkey) }),
      ...(muted && { muted: muted.has(pubkey) }),
    };
  });
}

/** Everyone who wrote in a post's conversation, from its first post down, each once with the first thing they said. */
export async function threadPeople({ event }: PostOn, lens: Lens): Promise<PersonSeen[]> {
  const refs = replyRefs(event);
  // A comment names an article by its address; and a reply may name only what it answers.
  const above = refs.rootId ?? (refs.rootAddr ? undefined : refs.parentId);
  const root = above
    ? (eventStore.getEvent(above) ?? (await loadEventForPage({ id: above }).catch(() => []))[0])
    : refs.rootAddr
      ? (await loadAddressForPage(refs.rootAddr).catch(() => []))[0]
      : event;
  const coord = refs.rootAddr
    ? addrCoord(refs.rootAddr)
    : root && root.kind >= 30_000 && root.kind < 40_000
      ? (coordinateOf(root) ?? undefined)
      : undefined;
  const id = above ?? root?.id ?? event.id;
  const replies = await askAnswer(repliesKey(id, coord), REPLIES_WINDOW, () => askReplies(id, coord, PROFILE_RELAYS));
  if (!replies) throw new Error("the relays didn't answer");
  const said = [...(root ? [root] : []), event, ...(replies as NostrEvent[])].sort(
    (a, b) => a.created_at - b.created_at,
  );
  const first = new Map<string, NostrEvent>();
  for (const e of said) if (!first.has(e.pubkey)) first.set(e.pubkey, e);
  const profiles = await profilesOf([...first.keys()]);
  return seePeople(
    [...first].map(([pubkey, e]) => ({ pubkey, name: nameOf(pubkey, profiles), said: e.content })),
    lens,
  );
}

const NOT_READ = { follow: "Their follow list couldn't be read", mute: "Their mute list couldn't be read" };

/** A reaction as it counts: an empty one is a like (NIP-25). */
const reactionIn = (content: string) => content.trim() || LIKE;

/** Which of these it is that way for already (lib/assistant/actions `Standing`); for a reaction, with this same `emoji`. */
export async function standingOf(does: Does, keys: string[], me: string, emoji = LIKE): Promise<Standing> {
  if (!keys.length) return { already: new Set() };
  const those = (is: (key: string) => boolean) => new Set(keys.filter(is));
  switch (does) {
    case "follow":
    case "unfollow": {
      const list = await fetchContactList(me).catch(() => null);
      // A follow is added to the list as it is read again when it is signed: this only saves a line on the card.
      if (!list && does === "unfollow") throw new Error(NOT_READ.follow);
      const follows = getFollowedPubkeys(list);
      return { already: those((k) => follows.has(k) === (does === "follow")) };
    }
    case "mute":
    case "unmute": {
      const list = await fetchMuteList(me).catch(() => null);
      if (!list && does === "unmute") throw new Error(NOT_READ.mute);
      const muted = getMutedPubkeys(list);
      if (does === "mute") return { already: those((k) => muted.has(k)) };
      // Its content is its private part (NIP-51), which only their signer opens.
      const absent = those((k) => !muted.has(k));
      return list?.content.trim() ? { already: new Set(), unseen: absent } : { already: absent };
    }
    case "report": {
      const mine = await fetchEventsByAuthors([me], { kinds: [1984], "#p": keys, limit: 200 }).catch(() => []);
      return {
        already: those((k) => mine.some((e) => e.pubkey === me && e.tags.some((t) => t[0] === "p" && t[1] === k))),
      };
    }
    case "repost":
    case "react": {
      const kinds = does === "repost" ? [6, 16] : [7];
      const mine = await fetchEventsByAuthors([me], { kinds, "#e": keys, limit: 200 }).catch(() => []);
      const same = mine.filter((e) => e.pubkey === me && (does === "repost" || reactionIn(e.content) === emoji));
      // The last `e` is what it is for (NIP-25): some apps put the whole thread's before it.
      const on = new Set(same.map((e) => e.tags.findLast((t) => t[0] === "e")?.[1]));
      return { already: those((k) => on.has(k)) };
    }
  }
}

/** Of several signed one after another, each waits for this many relays: one dead relay would hold up them all. */
const ENOUGH = { need: 2, timeoutMs: 6000 };

const OTHER_ACCOUNT = "This was proposed to another of your accounts. Switch to it first.";
const nothing = (keys: string[], error: string): ActRan => ({ done: [], left: keys, made: [], error });

type ListAct = "follow" | "unfollow" | "mute" | "unmute";
const OPPOSITE: Record<ListAct, ListAct> = { follow: "unfollow", unfollow: "follow", mute: "unmute", unmute: "mute" };
const onList = (does: Does): does is ListAct => does in OPPOSITE;

/** A list signed once for all of them, shown at once wherever the list is read. */
async function editList(does: ListAct, keys: string[], me: string, options?: FollowOptions): Promise<ActRan> {
  const write = {
    follow: () => followPubkeys(keys, options),
    unfollow: () => unfollowPubkeys(keys),
    mute: () => mutePubkeys(keys),
    unmute: () => unmutePubkeys(keys),
  }[does];
  const kind = does === "follow" || does === "unfollow" ? 3 : 10000;
  const how = does === "follow" || does === "mute" ? "add" : "remove";
  const sent: FollowOutcome = await withListEdit(kind, me, keys, how, write);
  if (!sent.success)
    return {
      ...nothing(keys, sent.error ?? "It couldn't be published."),
      cancelled: sent.cancelled,
      noList: sent.needsBaseConfirmation,
    };
  // Whom it changed: undoing it is for them alone.
  const done = sent.changed ?? keys;
  return {
    done,
    left: [],
    made: [],
    ...(does === "unfollow" && { tags: sent.removed }),
    ...(!done.length && { error: "It was that way already" }),
  };
}

/** An event for each, signed one after another: the first that isn't stops the rest. */
async function oneByOne(
  keys: string[],
  me: string,
  send: (key: string) => Promise<{ event?: NostrEvent; outcome: PublishOutcome }>,
): Promise<ActRan> {
  const ran: ActRan = { done: [], left: [], made: [] };
  for (const [i, key] of keys.entries()) {
    const stop = (outcome: PublishOutcome): ActRan => ({
      ...ran,
      left: keys.slice(i),
      cancelled: outcome.cancelled,
      ...(!outcome.cancelled && { error: outcome.error ?? "It couldn't be published." }),
    });
    // Each is their signature: an account switched to meanwhile isn't asked for it.
    if (activeAccount()?.pubkey !== me) return stop({ success: false, error: OTHER_ACCOUNT });
    let sent: Awaited<ReturnType<typeof send>>;
    try {
      sent = await send(key);
    } catch (e) {
      // Maybe out: kept as it is signed, so that trying again can't put a second beside it.
      if (e instanceof Unconfirmed)
        return { ...stop({ success: false, error: e.message }), unsure: { [key]: e.event } };
      return stop(signingFailure(e));
    }
    if (!sent.outcome.success) return stop(sent.outcome);
    ran.done.push(key);
    if (sent.event) ran.made.push(sent.event);
  }
  return ran;
}

/** A post as its author signed it: one kept with a conversation, or shown by a screen, has lost its signature. */
async function whole(event: NostrEvent): Promise<NostrEvent> {
  if (event.sig) return event;
  const found = eventStore.getEvent(event.id) ?? (await loadEventForPage({ id: event.id }).catch(() => []))[0];
  if (!found) throw new Error("That post couldn't be found again just now.");
  return found;
}

/** Does an act for those of its keys the person left ticked. Called from their press, and signed by them. */
export async function runAct(act: HeldAct, keys: string[], me: string, options?: FollowOptions): Promise<ActRan> {
  if (activeAccount()?.pubkey !== me) return nothing(keys, OTHER_ACCOUNT);
  const sent = (event: NostrEvent) => ({ event, outcome: { success: true } });
  const post = async (id: string) => {
    const on = act.posts.find((p) => p.event.id === id);
    if (!on) throw new Error("That post couldn't be found again just now.");
    return whole(on.event);
  };
  if (onList(act.does)) return editList(act.does, keys, me, options);
  const { does } = act;
  return oneByOne(keys, me, async (key) => {
    // Signed the last time, and not known to be out: that one, not another.
    const before = act.unsure?.[key];
    if (before) return sent(await sendSigned(before, ENOUGH));
    if (does === "repost") return sent(await publishRepost(await post(key), ENOUGH));
    if (does === "react") return sent(await publishReaction(await post(key), act.emoji ?? LIKE, ENOUGH));
    const { event, ...outcome } = await reportUser(key, act.reason ?? "other", act.note, ENOUGH);
    if (event && outcome.unanswered) throw new Unconfirmed(event as NostrEvent);
    return { event: event as NostrEvent | undefined, outcome };
  });
}

/** Undoes what an act did, with one signature: the list put back for them, or relays asked to delete what was published. */
export async function undoAct(act: HeldAct, me: string): Promise<ActRan> {
  if (activeAccount()?.pubkey !== me) return nothing(act.done, OTHER_ACCOUNT);
  if (onList(act.does)) {
    const ran = await editList(OPPOSITE[act.does], act.done, me, { tags: act.tags });
    // Put back already, here or elsewhere, is put back.
    return ran.left.length ? ran : { ...ran, done: act.done, error: undefined };
  }
  try {
    await deletePosts([...act.made, ...Object.values(act.unsure ?? {})], ENOUGH);
    return { done: act.done, left: [], made: [] };
  } catch (e) {
    const { cancelled, error } = signingFailure(e);
    return { ...nothing(act.done, error ?? "No relay took the request."), cancelled };
  }
}
