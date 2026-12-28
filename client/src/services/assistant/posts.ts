/**
 * How the chat finds what a post it drafts is for, and who it names, in the browser
 * (lib/assistant/posts `Answering`): a post the conversation has shown already, by the start of its
 * id; any other by a link to it, read as its page reads it (services/eventPageLoad). Reads only.
 */
import { nip19, type NostrEvent } from "nostr-tools";
import type { FoundPerson } from "@/lib/assistant/posts/posts";
import { nameIn, nameOf, shortNpub } from "@/lib/displayName";
import type { PostOn } from "@/lib/postTemplate";
import { publicOrigin } from "@/lib/publicOrigin";
import { apiClient } from "@/services/api";
import { runAssistantSearch } from "@/services/assistant/search";
import { loadAddressForPage, loadEventForPage } from "@/services/eventPageLoad";
import { fetchProfileMap } from "@/services/nostr";
import { fetchContactList, getFollowedPubkeys } from "@/services/socialActions";

/** The code of one of this Brainstorm's own short links. Another's codes are another server's to read. */
function shortCodeOf(ref: string): string | null {
  try {
    const { origin, pathname } = new URL(ref);
    if (origin !== publicOrigin() && origin !== window.location.origin) return null;
    return /^\/s\/([^/]+)\/?$/i.exec(pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Loads what a link or a whole id names; nothing for words. */
async function load(ref: string): Promise<NostrEvent[]> {
  const named = /(?:note1|nevent1|naddr1)[02-9ac-hj-np-z]+/i.exec(ref)?.[0].toLowerCase();
  if (named) {
    const { type, data } = nip19.decode(named);
    if (type === "note") return loadEventForPage({ id: data });
    if (type === "nevent") return loadEventForPage({ id: data.id, relays: data.relays });
    if (type === "naddr") return loadAddressForPage(data);
  }
  if (/^[0-9a-f]{64}$/i.test(ref)) return loadEventForPage({ id: ref.toLowerCase() });
  return [];
}

/**
 * A post the conversation has shown, and its author's name where that was read. One kept from an
 * earlier turn has lost its signature (components/items/assistant/kept): it is read again by its id.
 */
export type SeenPost = { event: NostrEvent; author?: string };

/** The post `ref` means: one of those `seen` in the conversation by the start of its id, or what a link names. */
export async function findPost(ref: string, seen: Iterable<SeenPost>): Promise<PostOn | null> {
  const asked = ref.trim().replace(/^nostr:/i, "");
  const alike = /^[0-9a-f]{8,64}$/i.test(asked)
    ? [...seen].filter((s) => s.event.id.startsWith(asked.toLowerCase()))
    : [];
  const one = new Set(alike.map((s) => s.event.id)).size === 1;
  const held = one ? (alike.find((s) => s.event.sig && s.author) ?? alike.find((s) => s.event.sig)) : undefined;
  const code = shortCodeOf(asked);
  const event =
    held?.event ??
    (await load(one ? alike[0].event.id : code ? (await apiClient.resolveShortUrl(code)).path : asked))[0];
  if (!event) return null;
  if (held?.author) return { event, author: held.author };
  const profiles = await fetchProfileMap([event.pubkey], 4000).catch(() => new Map());
  return { event, author: nameOf(event.pubkey, profiles) };
}

/** People looked at for a name: more than are shown, as some only have the letters somewhere. */
const LOOKED_AT = 20;
const wordsOf = (name: unknown) =>
  (typeof name === "string" ? name : "")
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean);

/** What a profile (kind 0) says; nothing where it can't be read. */
function profileIn(event: NostrEvent): { name?: unknown; display_name?: unknown } {
  try {
    return (JSON.parse(event.content) as object | null) ?? {};
  } catch {
    return {};
  }
}

/** A follow list as it is read; null where it wasn't. */
export type Contacts = Awaited<ReturnType<typeof fetchContactList>>;

/**
 * Who goes by `name`, those the person follows first, then in the order their trust ranks them.
 * Rejects where the search couldn't be made: that is not nobody having the name.
 */
export async function findPeople(
  name: string,
  me: string,
  pov: Parameters<typeof runAssistantSearch>[1]["pov"],
  /** Reads their follow list: handed in by one asking for several names in a row, to read it once for all of them. */
  follows: () => Promise<Contacts> = () => fetchContactList(me).catch(() => null),
): Promise<FoundPerson[]> {
  const asked = wordsOf(name);
  if (!asked.length) return [];
  const [people, contacts] = await Promise.all([
    runAssistantSearch({ query: name, tab: "people", limit: LOOKED_AT }, { pov, userPubkey: me }),
    follows(),
  ]);
  const followed = getFollowedPubkeys(contacts);
  return people.found
    .flatMap(({ event }): FoundPerson[] => {
      const profile = profileIn(event);
      const called = nameIn(profile);
      // Their name has each word of it whole: "Marian" is no "Maria".
      const theirs = new Set([...wordsOf(profile.display_name), ...wordsOf(profile.name)]);
      if (!called || event.pubkey === me || !asked.every((w) => theirs.has(w))) return [];
      const follows = followed.has(event.pubkey);
      const why = follows ? "You follow them" : shortNpub(event.pubkey);
      return [{ pubkey: event.pubkey, name: called, follows, why }];
    })
    .sort((a, b) => Number(b.follows) - Number(a.follows));
}
