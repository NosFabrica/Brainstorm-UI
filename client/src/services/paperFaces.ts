/**
 * Who a paper quotes, what they look like and what is known of them: what `dressPaper`
 * needs to set a face beside a quotation, with a card or a sheet behind it
 * (lib/frontPage/skin/faces.ts).
 *
 * A printed paper names the note a quotation is from, not its author, so the notes are
 * asked for by id (the store first, then the relays) and their authors' profiles after
 * them. Each picture is then tried here, in the app: the frame runs no script, so a
 * picture that fails there could not be taken away again. How each person stands with the
 * reader is asked of the app in the same pass, in one call for all of them, and written
 * into the page in words: the frame cannot ask.
 *
 * This is a reading taken once per paper, not a subscription (docs/adr/0005 asks for the
 * second everywhere else): the frame's document is set whole, and setting it again when a
 * profile changes would turn the reader back to the top of the page. The asks are the
 * app's own, so what they find still lands in the store.
 */
import type { ProfileContent } from "applesauce-core/helpers/profile";
import { activePubkey } from "@/accounts/display";
import { avatarSrc } from "@/lib/avatarSrc";
import { nameIn } from "@/lib/displayName";
import { eventStore } from "@/lib/eventStore";
import { quotedSources, type PaperFaces } from "@/lib/frontPage/skin";
import { bucketFor, rungFor } from "@/lib/trustLadder";
import { apiClient } from "@/services/api";
import { fetchEventsByIds, fetchProfileMap } from "@/services/nostr";
import { getFollowedPubkeys } from "@/services/socialActions";

/** Where the faces are read from. The app's own relays and image proxy, or a test's stand-ins. */
export interface FaceSources {
  /** The notes with these ids that could be found. */
  events(ids: string[]): Promise<{ id: string; pubkey: string }[]>;
  /** The profiles of these people that could be found. */
  profiles(
    pubkeys: string[],
  ): Promise<ReadonlyMap<string, Pick<ProfileContent, "name" | "display_name" | "picture" | "about">>>;
  /** How each of these people stands with the reader, in words; nobody of whom there is nothing to say. */
  standing(pubkeys: string[]): Promise<ReadonlyMap<string, string[]>>;
  /** The address the frame should ask for a picture at: a smaller copy when the app can make one. */
  address(picture: string): string;
  /** Whether a picture at this address loads. */
  shows(src: string): Promise<boolean>;
}

/**
 * How long a paper is held for its faces before it is shown with the ones found by then.
 * A paper printed or opened here before has them in the store, on the device and in the
 * browser's cache, and waits for nothing; a first opening asks the relays for some thirty
 * notes, then their authors, then tries each picture, which measured two to three seconds.
 */
export const PAPER_FACES_WAIT_MS = 3000;

const NO_FACES: PaperFaces = { authors: {}, people: {} };
const ASK_MS = 4000;
const PICTURE_MS = 2500;
const HTTPS = /^https:\/\//i;

function pictureShows(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    const timer = setTimeout(() => resolve(false), PICTURE_MS);
    const settle = (ok: boolean) => {
      clearTimeout(timer);
      resolve(ok);
    };
    img.referrerPolicy = "no-referrer";
    img.onload = () => settle(img.naturalWidth > 0);
    img.onerror = () => settle(false);
    img.src = src;
  });
}

/**
 * The reader's own follows, as the store has them (the app loads them at sign-in), and the
 * Trust signals from their Perspective: one call for everyone. Said in the app's own words
 * (lib/interactionSummary, lib/trustLadder). An account with no verdict is said nothing of.
 */
async function standingWithReader(pubkeys: string[]): Promise<Map<string, string[]>> {
  const me = activePubkey();
  const follows = getFollowedPubkeys(me ? (eventStore.getReplaceable(3, me) ?? null) : null);
  const signals = await apiClient.getMyTrustSignals(pubkeys, ASK_MS);
  const said = new Map<string, string[]>();
  for (const pubkey of pubkeys) {
    const lines: string[] = [];
    if (follows.has(pubkey)) lines.push("You follow them");
    const signal = signals?.get(pubkey);
    if (signal && bucketFor(signal.influence, signal.flagged) !== "unknown") {
      lines.push(rungFor(signal.influence, signal.flagged, "simple").label);
    }
    if (lines.length) said.set(pubkey, lines);
  }
  return said;
}

const LIVE: FaceSources = {
  events: (ids) => fetchEventsByIds(ids, undefined, ASK_MS),
  // Names and pictures only: nothing else of theirs is read next, so no relay lists are warmed.
  profiles: (pubkeys) => fetchProfileMap(pubkeys, ASK_MS, { warm: false }),
  standing: standingWithReader,
  address: (picture) => new URL(avatarSrc(picture, "lg"), window.location.origin).href,
  shows: pictureShows,
};

/** The first of a picture's addresses that is https and loads: the smaller copy, then the person's own. */
async function shownAt(picture: string, sources: FaceSources): Promise<string | null> {
  if (!HTTPS.test(picture)) return null;
  for (const src of new Set([sources.address(picture), picture])) {
    if (HTTPS.test(src) && (await sources.shows(src).catch(() => false))) return src;
  }
  return null;
}

/**
 * The faces of the people [html] quotes. Never rejects: what could not be found is left
 * out. They are written into [into] as they are found, so a reader of it part-way sees
 * the faces there are so far.
 */
export async function findPaperFaces(
  html: string,
  sources: FaceSources = LIVE,
  into: PaperFaces = { authors: {}, people: {} },
): Promise<PaperFaces> {
  const quoted = quotedSources(html);
  if (!quoted.events.length && !quoted.people.length) return NO_FACES;

  const { authors, people } = into;
  if (quoted.events.length) {
    const asked = new Set(quoted.events);
    for (const event of await sources.events(quoted.events).catch(() => [])) {
      if (asked.has(event.id.toLowerCase())) authors[event.id.toLowerCase()] = event.pubkey.toLowerCase();
    }
  }

  const pubkeys = Array.from(new Set([...quoted.people, ...Object.values(authors)]));
  if (!pubkeys.length) return into;
  // Asked alongside the profiles: neither waits for the other.
  const standing = Promise.resolve()
    .then(() => sources.standing(pubkeys))
    .catch(() => new Map<string, string[]>());
  const profiles = await sources.profiles(pubkeys).catch(() => new Map<string, never>());
  await Promise.all(
    pubkeys.map(async (pubkey) => {
      const profile = profiles.get(pubkey);
      const name = nameIn(profile);
      const picture = name && profile?.picture ? await shownAt(profile.picture.trim(), sources) : null;
      if (!name || !picture) return;
      const about = profile?.about?.trim();
      // The face is there as soon as it can be shown; what is said of the person follows it.
      people[pubkey] = { name, picture, ...(about ? { about } : {}) };
      const lines = (await standing).get(pubkey);
      if (lines?.length) people[pubkey] = { ...people[pubkey], standing: lines };
    }),
  );
  return into;
}

// --- one reading per paper -----------------------------------------------------

/** The last few papers read, by their text: turning back to a day shows its faces at once. */
const KEPT = 6;
const found = new Map<string, PaperFaces>();
const finding = new Map<string, { ask: Promise<PaperFaces>; soFar: PaperFaces }>();

/** The faces for [html], found once however often it is asked for. */
export function loadPaperFaces(html: string): Promise<PaperFaces> {
  const known = found.get(html);
  if (known) return Promise.resolve(known);
  const out = finding.get(html);
  if (out) return out.ask;
  const soFar: PaperFaces = { authors: {}, people: {} };
  const ask = findPaperFaces(html, LIVE, soFar).then((faces) => {
    finding.delete(html);
    found.set(html, faces);
    for (const key of found.keys()) {
      if (found.size <= KEPT) break;
      found.delete(key);
    }
    return faces;
  });
  finding.set(html, { ask, soFar });
  return ask;
}

/** The faces for [html] if they have all been found, without waiting. */
export function paperFacesNow(html: string): PaperFaces | undefined {
  return found.get(html);
}

/** The faces found for [html] up to now, while the rest are still being looked for: a copy, which later finds do not change. */
export function paperFacesSoFar(html: string): PaperFaces | undefined {
  const soFar = found.get(html) ?? finding.get(html)?.soFar;
  return soFar && { authors: { ...soFar.authors }, people: { ...soFar.people } };
}

/** The faces for [html], or those found once a paper has waited long enough for them. */
export function paperFacesSoon(html: string, waitMs = PAPER_FACES_WAIT_MS): Promise<PaperFaces> {
  const known = paperFacesNow(html);
  if (known) return Promise.resolve(known);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(paperFacesSoFar(html) ?? { authors: {}, people: {} }), waitMs);
    void loadPaperFaces(html).then((faces) => {
      clearTimeout(timer);
      resolve(faces);
    });
  });
}
