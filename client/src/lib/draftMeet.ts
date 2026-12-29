/**
 * What comes of two devices' copies of what a person is writing, whatever it is they write: an article
 * (lib/articles/sync) or a post (lib/postSync). Pure; services/draftSync reads and writes the relays.
 *
 * Each draft is one kind-31234 event (NIP-37), what is written NIP-44 encrypted to the writer's own
 * key. An empty one says the draft is gone: published, or discarded.
 *
 * Nothing written is lost to a sync. A device remembers the shared copy it last met (`Known`), so it can
 * tell what was written here since from what was written elsewhere; where both were, both are kept.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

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

/** What a device remembers of the shared copies of one kind of draft. */
export interface Met {
  drafts: Record<string, Known>;
  /** Dropped here, and not yet said to be. */
  gone: string[];
}

/** A shared copy as read now. `draft` is null where it says the draft is gone. */
export interface Held<D> {
  event: string;
  at: number;
  draft: D | null;
}

/** What tells one kind of draft from another, to a meeting. */
export interface DraftRules<D> {
  /** A hash of all its writer wrote: two copies that say the same have the same one. */
  wordsOf: (draft: D) => string;
  /** Whether there is anything of it to send. */
  sends: (draft: D) => boolean;
  /** Its publishing has begun here: it is this device's alone from then on, and no other's to change. */
  begunHere?: (draft: D) => boolean;
  /** A second one, beside the one it can't be made one with. */
  copyOf: (draft: D, id: string) => D;
}

export interface Meeting<D> {
  /** This device's drafts, as they are to be kept. */
  drafts: D[];
  synced: Record<string, Known>;
  /** Those to send as they now stand. */
  send: string[];
  /** Those to say are gone. */
  clear: string[];
}

export interface Meets<D> {
  drafts: D[];
  synced: Record<string, Known>;
  /** Published, discarded or emptied here since the last meeting. */
  gone: string[];
  /** The shared copies read now, by id. One that couldn't be read is left out. */
  shared: Record<string, Held<D>>;
  /** In seconds. */
  now: number;
  newId: () => string;
}

export const hashOf = (words: unknown): string => bytesToHex(sha256(utf8ToBytes(JSON.stringify(words))));

/** This device's drafts met with the shared ones. */
export function meetDrafts<D extends { id: string; at: number }>(
  { drafts, synced, gone, shared, now, newId }: Meets<D>,
  { wordsOf, sends, begunHere = () => false, copyOf }: DraftRules<D>,
): Meeting<D> {
  const kept = new Map(drafts.map((d) => [d.id, d]));
  const known = { ...synced };
  const copies: D[] = [];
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
    } else if (wordsOf(mine) === before?.words && !begunHere(mine)) {
      if (theirs) kept.set(id, theirs);
      else kept.delete(id);
    } else if (theirs && wordsOf(mine) !== words) {
      copies.push(copyOf(theirs, newId()));
    }
  }
  const all = [...kept.values(), ...copies].sort((a, b) => b.at - a.at);
  return {
    drafts: all,
    synced: known,
    send: all
      .filter((d) => sends(d) && !begunHere(d))
      .filter((d) => known[d.id]?.words !== wordsOf(d) || now - known[d.id].at > AGAIN_AFTER)
      .map((d) => d.id),
    clear: [...gone.filter((id) => !back.has(id) && !kept.has(id)), ...all.filter(begunHere).map((d) => d.id)].filter(
      (id) => known[id]?.words,
    ),
  };
}
