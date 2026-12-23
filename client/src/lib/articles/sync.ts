/**
 * An article being written, on every device its writer signs in on: what is sent of it, and what comes
 * of two devices' copies. Pure; services/articleSync reads and writes the relays.
 *
 * Each article is one kind-31234 event (NIP-37), its unsigned article NIP-44 encrypted to the writer's
 * own key. An empty one says the draft is gone: published, or discarded.
 *
 * Nothing written is lost to a sync. A device remembers the shared copy it last met (`Known`), so it can
 * tell what was written here since from what was written elsewhere; where both were, both are kept.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { hasWords, type ArticleDraft } from "@/lib/articles/article";
import { photoTags } from "@/lib/articles/photos";
import { ARTICLE_KIND, draftOf } from "@/lib/articles/template";

export const DRAFT_KIND = 31234;
const DAY = 24 * 60 * 60;
/** How long relays are asked to hold a draft nobody touches (NIP-37 advises it). The device's own stays. */
export const HELD_FOR = 90 * DAY;
/** One not sent for this long is sent again, well before the relays let it go. */
const AGAIN_AFTER = 45 * DAY;

/** The shared copy a device last met: which event, when (seconds), and a hash of its words, "" where it was empty. */
export interface Known {
  event: string;
  at: number;
  words: string;
}

/** A shared copy as read now. `draft` is null where it says the draft is gone. */
export interface Held {
  event: string;
  at: number;
  draft: ArticleDraft | null;
}

/** A hash of all its writer wrote: two copies that say the same have the same one. */
export const wordsOf = ({ title, subtitle, body, topics, published, cover, photos }: ArticleDraft): string =>
  bytesToHex(
    sha256(
      utf8ToBytes(
        JSON.stringify([
          title,
          subtitle,
          body,
          topics,
          published ? [published.d, published.at, published.tags] : null,
          // Only where there are any: an article with none has the hash it had before there could be.
          ...(cover || photos?.length ? [photoTags({ body, cover, photos })] : []),
        ]),
      ),
    ),
  );

/** What is encrypted: the article as it stands, unsigned. */
export function wrapped(me: string, draft: ArticleDraft): string {
  const { published } = draft;
  return JSON.stringify({
    kind: ARTICLE_KIND,
    pubkey: me,
    created_at: Math.floor(draft.at / 1000),
    content: draft.body,
    tags: [
      ["d", published?.d ?? draft.id],
      ["title", draft.title],
      ["summary", draft.subtitle],
      ...draft.topics.map((t) => ["t", t]),
      ...photoTags(draft),
      // Only one published before has it: how a change to an article is told from a new one.
      ...(published ? [["published_at", String(published.at)], ...published.tags] : []),
    ],
  });
}

/** The article again; null where it holds none. */
export function unwrapped(plain: string, id: string): ArticleDraft | null {
  try {
    const event = JSON.parse(plain) as { kind: number; content: string; tags: string[][]; created_at: number };
    if (event?.kind !== ARTICLE_KIND || typeof event.content !== "string" || !Array.isArray(event.tags)) return null;
    if (!event.tags.every((t) => Array.isArray(t) && t.every((v) => typeof v === "string"))) return null;
    const { published, ...draft } = draftOf(event, id);
    const before = event.tags.some((t) => t[0] === "published_at");
    return { ...draft, at: (Number(event.created_at) || 0) * 1000, ...(before && { published }) };
  } catch {
    return null;
  }
}

export interface Meeting {
  /** This device's articles, as they are to be kept. */
  drafts: ArticleDraft[];
  synced: Record<string, Known>;
  /** Those to send as they now stand. */
  send: string[];
  /** Those to say are gone. */
  clear: string[];
}

/** This device's articles met with the shared ones. */
export function meet({
  drafts,
  synced,
  gone,
  shared,
  now,
  newId,
}: {
  drafts: ArticleDraft[];
  synced: Record<string, Known>;
  /** Published, discarded or emptied here since the last meeting. */
  gone: string[];
  /** The shared copies read now, by id. One that couldn't be read is left out. */
  shared: Record<string, Held>;
  /** In seconds. */
  now: number;
  newId: () => string;
}): Meeting {
  const kept = new Map(drafts.map((d) => [d.id, d]));
  const known = { ...synced };
  const copies: ArticleDraft[] = [];
  const back = new Set<string>();
  for (const [id, { event, at, draft: theirs }] of Object.entries(shared)) {
    const before = known[id];
    if (before && (before.event === event || at <= before.at)) continue;
    const mine = kept.get(id);
    const words = theirs ? wordsOf(theirs) : "";
    known[id] = { event, at, words };
    if (!mine) {
      if (!theirs) continue;
      kept.set(id, theirs);
      back.add(id);
    } else if (wordsOf(mine) === before?.words) {
      if (theirs) kept.set(id, theirs);
      else kept.delete(id);
    } else if (theirs && wordsOf(mine) !== words) {
      copies.push({ ...theirs, id: newId(), copy: true });
    }
  }
  const all = [...kept.values(), ...copies].sort((a, b) => b.at - a.at);
  return {
    drafts: all,
    synced: known,
    send: all
      .filter((d) => !d.untouched && hasWords(d))
      .filter((d) => known[d.id]?.words !== wordsOf(d) || now - known[d.id].at > AGAIN_AFTER)
      .map((d) => d.id),
    clear: gone.filter((id) => !back.has(id) && !kept.has(id) && known[id]?.words),
  };
}
