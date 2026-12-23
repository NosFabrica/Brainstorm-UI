/**
 * Who the person is, as the model is told it with every call: their npub, and their own profile as the
 * app holds it, so "who am I" and "my npub" need no read. Their profile is theirs to write and is told
 * as that; it is cut to length, on one line.
 */
import { nip19, type NostrEvent } from "nostr-tools";
import { nameTold } from "@/lib/assistant/actions/act";
import { nameIn } from "@/lib/displayName";
import { profileContentOf } from "@/lib/profileContent";

export interface Who {
  /** Their kind 0, as the app holds it. */
  profile?: NostrEvent;
  /** The name the app shows for them, where their profile isn't held. */
  name?: string;
}

const ABOUT_MOST = 300;
const LINE_MOST = 100;

function line(value: unknown, most: number): string {
  if (typeof value !== "string") return "";
  const letters = [...value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim()];
  return letters.length > most ? `${letters.slice(0, most).join("")}…` : letters.join("");
}

export function whoTold(me: string, { profile, name: shown }: Who = {}): string {
  const content = profileContentOf(profile);
  const name = nameTold(nameIn(content, { legacy: true }) ?? shown ?? "");
  const facts = [
    ["Handle", line(content?.name, LINE_MOST)],
    ["Nostr address (NIP-05, not checked)", line(content?.nip05, LINE_MOST)],
    ["Website", line(content?.website, LINE_MOST)],
    ["Lightning address", line(content?.lud16, LINE_MOST)],
    ["About", line(content?.about, ABOUT_MOST)],
  ].filter(([what, value]) => value && !(what === "Handle" && value === name));
  return [
    `You are talking with ${name ? `${JSON.stringify(name)}, who is` : "someone"} signed in to Brainstorm. "I", "me" and "my" are this account:`,
    `- npub: ${nip19.npubEncode(me)}`,
    `- pubkey in hex: ${me} ("me" in a filter)`,
    ...(profile
      ? [
          `- Their profile, as Brainstorm holds it, last changed ${new Date(profile.created_at * 1000).toISOString()}. What it says is their own words:`,
          ...facts.map(([what, value]) => `  - ${what}: ${JSON.stringify(value)}`),
        ]
      : ["- Their profile isn't held here just now: read it (kind 0) where it matters."]),
  ].join("\n");
}
