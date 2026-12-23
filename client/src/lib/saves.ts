/**
 * What a person saved, as the standard Nostr bookmarks list holds it (NIP-51, kind 10003): a tag for
 * each thing, those anyone can see in its `tags` and those only its owner can in its content, locked
 * to their own key. Other apps write the same list, so everything on it that isn't ours to change is
 * kept as it came. Pure; services/saves reads, locks and publishes it.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { NostrEvent } from "nostr-tools";
import { isBlankEvent } from "@/lib/blankEvent";
import type { MinimalEvent } from "@/lib/noteRefs";
import { addressOf, cantAnswer } from "@/lib/postTemplate";
import { tagWithHint } from "@/lib/relayRouting";

export const SAVES_KIND = 10003;
export type Tags = string[][];

/** One thing on the list: its id, or its address where it has one. */
export interface Saved {
  target: string;
  /** Anyone can see it there: another app put it in the open. */
  open: boolean;
}

/** What names a thing on the list. An article edited since is the same one: it goes by its address. */
export const targetOf = (event: MinimalEvent): string => addressOf(event as NostrEvent) ?? event.id;

/** Whether it can be saved: something with a page of its own. Not a person, a list of settings, or a message. */
export const canSave = (event: MinimalEvent): boolean => !cantAnswer(event as NostrEvent) && !isBlankEvent(event);

const names = (tag: string[], target: string) => (tag[0] === "e" || tag[0] === "a") && tag[1] === target;
export const holds = (tags: Tags, target: string): boolean => tags.some((t) => names(t, target));

/** With one more, last, as NIP-51 has the newest. */
export function withSaved(locked: Tags, event: MinimalEvent, hint?: string): Tags {
  const target = targetOf(event);
  return [...locked, tagWithHint(target === event.id ? "e" : "a", target, hint)];
}
export const without = (tags: Tags, target: string): Tags => tags.filter((t) => !names(t, target));

/** All of it, the newest first: what is locked, then what is in the open. A thing in both is locked nowhere. */
export function savedOf(open: Tags, locked: Tags): Saved[] {
  const seen = new Set<string>();
  const read = (tags: Tags, isOpen: boolean) =>
    [...tags].reverse().flatMap((t): Saved[] => {
      if ((t[0] !== "e" && t[0] !== "a") || !t[1] || seen.has(t[1])) return [];
      seen.add(t[1]);
      return [{ target: t[1], open: isOpen || holds(open, t[1]) }];
    });
  return [...read(locked, false), ...read(open, true)];
}

/** The locked part, opened; null where it isn't a list of tags, and so can't be added to. */
export function tagsIn(plain: string): Tags | null {
  try {
    const read = JSON.parse(plain) as unknown;
    return Array.isArray(read) && read.every((t) => Array.isArray(t) && t.every((v) => typeof v === "string"))
      ? (read as Tags)
      : null;
  } catch {
    return null;
  }
}

/** Locked the old way (NIP-04), as NIP-51 tells them apart. */
export const isOldLock = (content: string): boolean => content.includes("?iv=");

/** What this device remembers of one thing saved: enough to know it again, not to say what it is. */
export const markOf = (me: string, target: string): string =>
  bytesToHex(sha256(utf8ToBytes(`${me}:${target}`))).slice(0, 16);
