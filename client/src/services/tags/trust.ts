/** Whose taggings count: one trust source per observer, built from the relay their own kind 10040 names. */
import { resolveHouseObserver, resolveTrustSource } from "@/services/trustSource";
import { createHouseTrustSource, trustEveryone, type TrustPredicate } from "@/lib/tagging-sdk/trust.js";
import { TRUST_SETTINGS } from "@/config/tagging";
import { fetchAnswered } from "./answered";
import { cameBeforeCut, chunksOf, eachLimit, tagValue, type NostrEvent } from "./shared";
import { withReadLens } from "@/lib/trustReadLens";

/**
 * How many trust assertions have come back so far. Read as a delta around an
 * `ensure()` to tell "the house scored these people" from "we learned nothing
 * about them".
 *
 * Since the policy flipped to "unscored does not count" (issue #41 B1), those
 * two cases are no longer indistinguishable in the counts — they're
 * indistinguishable in the EMPTINESS. A dead trust relay and a person nobody
 * reputable has tagged both render as no tags, and only this counter can tell
 * them apart.
 */
let trustEventsSeen = 0;

/** What one scorer has said so far, about whom, beside the SDK source that turns it into a predicate. */
interface HeldTrust {
  source: ReturnType<typeof createHouseTrustSource>;
  /** Everyone asked about and answered for, whether or not they are scored. */
  answered: Set<string>;
  /** Those with a published score. */
  scored: Set<string>;
  /** Ask about these, a filter's worth. */
  ask: (pubkeys: string[]) => Promise<void>;
}

/**
 * Trust reads go to the relay the OBSERVER'S OWN kind-10040 names — not to a
 * relay this module picked. Pointing it anywhere else means the fetch succeeds,
 * finds nothing, and every asserter fails the predicate, so every tag on the
 * site disappears. Silent and total, which is why `trustEventsSeen` exists.
 *
 * Only a read the relay finished says who has no score. One it never answered, or
 * cut short, leaves everyone it didn't name unasked, for a later read to ask
 * again: the SDK would file them as unscored for the session.
 */
function holdTrust(taPubkey: string, relay: string): HeldTrust {
  const answered = new Set<string>();
  const scored = new Set<string>();
  // Read by `ask`, handed to the SDK for the people the relay spoke about.
  const read = new Map<string, NostrEvent[]>();
  const source = createHouseTrustSource({
    fetchEvents: async (filter: Record<string, unknown>) =>
      (filter["#d"] as string[]).flatMap((pk) => read.get(pk) ?? []),
    assertionAuthorPubkeys: [taPubkey],
    minRank: TRUST_SETTINGS.minRank,
    maxHops: TRUST_SETTINGS.maxHops,
    unknownPolicy: TRUST_SETTINGS.unknownPolicy,
  });
  const ask = async (pubkeys: string[]) => {
    const filter = await withReadLens({ kinds: [30382], authors: [taPubkey], "#d": pubkeys }, relay);
    let finished = true;
    const events = await fetchAnswered(filter, [relay], [relay], { toTheEnd: true }).catch((err) => {
      finished = false;
      return cameBeforeCut(err);
    });
    trustEventsSeen += events.length;
    for (const ev of events) {
      const d = tagValue(ev, "d");
      if (!d) continue;
      scored.add(d);
      read.set(d, [...(read.get(d) ?? []), ev]);
    }
    const told = finished ? pubkeys : pubkeys.filter((pk) => read.has(pk));
    await source.ensure(told);
    for (const pk of told) {
      answered.add(pk);
      read.delete(pk);
    }
  };
  return { source, answered, scored, ask };
}

/**
 * One trust source per OBSERVER, cached for the session.
 *
 * Keyed by observer because the answer genuinely differs per perspective — that
 * is the entire point of NIP-85 and of the Brainstorm / My-perspective toggle.
 * The same asserter can be rank 100 to one observer's assistant and unknown to
 * another's; measured on the live corpus, one account is rated 11, 26 and 100 by
 * three different assistants.
 *
 * Each entry keeps the SDK's own 30382 cache alive across profile views, so we
 * only ever fetch the asserters we actually encountered.
 */
export const trustSources = new Map<string, HeldTrust>();

/** The trust source for one observer, built from the relay + TA their own kind-10040 names; undefined without one. */
async function heldTrust(observerPubkey: string | undefined): Promise<HeldTrust | undefined> {
  if (!observerPubkey) return undefined;
  const cached = trustSources.get(observerPubkey);
  if (cached) return cached;

  const ref = await resolveTrustSource(observerPubkey);
  if (!ref) return undefined;
  // Another read may have built it while this one looked it up: one cache, not two.
  const built = trustSources.get(observerPubkey) ?? holdTrust(ref.taPubkey.toLowerCase(), ref.relay);
  trustSources.set(observerPubkey, built);
  return built;
}

const HEX64 = /^[0-9a-f]{64}$/;
/** Pubkeys one filter names, and how many such filters are out at once. */
const SCORE_BATCH = 100;
const SCORE_BATCHES_AT_ONCE = 5;

/**
 * Ask the scorer about everyone in `pubkeys` it hasn't answered for, several
 * filters at once. One that fails leaves its people unasked, for a later read to
 * ask again, and takes nothing from the others.
 */
async function askScores(held: HeldTrust, pubkeys: string[]): Promise<void> {
  const missing = Array.from(new Set(pubkeys)).filter((pk) => HEX64.test(pk) && !held.answered.has(pk));
  await eachLimit(chunksOf(missing, SCORE_BATCH), SCORE_BATCHES_AT_ONCE, held.ask);
}

/** Whether there is nothing left to learn about `pubkey`. */
const answeredFor = (held: HeldTrust, pubkey: string): boolean => held.answered.has(pubkey) || !HEX64.test(pubkey);

/**
 * Which observer's perspective a read runs from.
 *
 * `"house"` is the logged-out / Brainstorm view — the deployment's house observer
 * (`resolveHouseObserver`: `VITE_HOUSE_OBSERVER`), never hardcoded here. A hex pubkey is a specific
 * observer, normally the signed-in viewer in personalized mode.
 */
export type TrustObserver = "house" | string;

async function observerPubkeyFor(observer: TrustObserver): Promise<string | undefined> {
  if (observer !== "house") return observer;
  return (await resolveHouseObserver()) ?? undefined;
}

/** A POV predicate, plus whether the house actually had anything to say. */
export interface ResolvedTrust {
  predicate: TrustPredicate;
  /**
   * True when we asked about asserters and learned nothing about any of them —
   * unreachable trust relays, or a POV with no published scores.
   *
   * Under the current policy that means everything got filtered out, so the
   * surface goes EMPTY. An empty tag list reads as a fact about the person
   * ("nobody has tagged them"), which is why this flag has to reach the empty
   * states: silence and "we couldn't check" must not look the same. C7 asks
   * that this degrade quietly rather than error; it does not ask that we imply
   * the filter ran.
   */
  unverified: boolean;
  /** The scorer answered for every one of them: nobody is left out for want of an answer. */
  whole: boolean;
}

/**
 * Whose scores a reader's tags are read through: the observer's own, else the
 * house's. A signed-in viewer who has never activated has no assistant, so no
 * perspective to compute from. They get the HOUSE view rather than "count
 * everyone" — a missing declaration is not a reason to trust strangers, and
 * it's the difference between "we don't know you yet" and "the filter is off".
 */
async function trustFor(observer: TrustObserver): Promise<HeldTrust | undefined> {
  const own = await heldTrust(await observerPubkeyFor(observer));
  if (own || observer === "house") return own;
  return heldTrust(await observerPubkeyFor("house"));
}

/**
 * Start finding where the observer's scores live, ahead of knowing whom to ask
 * about: two lookups that depend on nothing the tags say. `resolveTrust` joins it.
 */
export function warmTrust(observer: TrustObserver): void {
  if (TRUST_SETTINGS.mode === "house-ta") void trustFor(observer).catch(() => undefined);
}

/**
 * Resolve the POV predicate for a set of asserters, from `observer`'s point of
 * view. Never throws: an unreachable relay leaves those pubkeys uncached in the
 * SDK, and they then fail the predicate rather than passing it — so the caller
 * gets an empty result and has to say why, via `unverified`.
 */
export async function resolveTrust(asserters: string[], observer: TrustObserver = "house"): Promise<ResolvedTrust> {
  // "Everyone counts" is a POV the operator chose, not a degraded one.
  if (TRUST_SETTINGS.mode !== "house-ta") return { predicate: trustEveryone(), unverified: false, whole: true };

  const held = await trustFor(observer);
  // Nobody left to ask. Trust nothing, and set the flag so the surface says
  // "couldn't check" instead of rendering an empty list as a fact.
  if (!held) return { predicate: () => false, unverified: true, whole: false };

  // Read through the house's scores for want of the observer's own: they have none, or theirs couldn't be read.
  const borrowed = observer !== "house" && held !== trustSources.get(observer);
  await askScores(held, asserters);
  // The predicate alone can't distinguish "checked, and none of them qualify"
  // from "never got an answer" — both are just `false`. What it can't hide is
  // that the trust source handed us nothing at all this session, which happens
  // when the resolved relay is unreachable, or when a 10040 points somewhere
  // that carries no kind-30382.
  return {
    predicate: held.source.predicate,
    unverified: asserters.length > 0 && trustEventsSeen === 0,
    whole: !borrowed && asserters.every((pk) => answeredFor(held, pk)),
  };
}

/**
 * Which of these pubkeys have a PUBLISHED trust score?
 *
 * Related to the trust predicate but not the same question, and it stays
 * separate now that the predicate rejects unscored keys too. The predicate
 * answers "does this asserter's vote count"; this answers "has the house said
 * anything at all about this key" — which is what BROWSE needs, because a tag
 * whose creator nobody has heard of should be findable-but-labelled rather than
 * silently promoted. Keeping them apart is also what lets a tag survive an
 * unknown creator when reputable people have applied it.
 *
 * Used to gate what appears in BROWSE surfaces. See `fetchTagIndex`.
 *
 * Reads the same resolved source as the predicate, so "known" and "counts" are
 * answers from ONE perspective. Asking two different scoreboards would let a tag
 * be labelled "unknown creator" while that creator's assertions were counting.
 */
export async function fetchScoredPubkeys(pubkeys: string[], observer: TrustObserver = "house"): Promise<Set<string>> {
  return (await readScored(pubkeys, observer)).scored;
}

/** `fetchScoredPubkeys`, saying whether the scorer answered about all of them. */
export async function readScored(
  pubkeys: string[],
  observer: TrustObserver = "house",
): Promise<{ scored: Set<string>; whole: boolean }> {
  const unique = Array.from(new Set(pubkeys.filter(Boolean)));
  if (!unique.length) return { scored: new Set(), whole: true };

  const held = await heldTrust(await observerPubkeyFor(observer));
  // No resolvable source → nobody is "known". Browse falls back to labelling
  // creators as unverified, which is the honest read when we can't check.
  if (!held) return { scored: new Set(), whole: false };

  await askScores(held, unique);
  // Can't tell → don't hide anyone. A trust relay outage must not empty the
  // catalogue; the failure mode is a noisier page, not a blank one.
  if (!unique.every((pk) => answeredFor(held, pk))) return { scored: new Set(unique), whole: false };
  return { scored: new Set(unique.filter((pk) => held.scored.has(pk))), whole: true };
}
