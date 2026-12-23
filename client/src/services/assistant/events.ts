/**
 * The browser's side of the chat's own reads and proposals of Nostr events (lib/assistant/events). Reads
 * go through the turn's relay bench (./relayLab), on its own sockets, so each relay's answer is told apart
 * and nothing asked to check something lands in the app's EventStore.
 *
 * `signEvent` and `deleteEvent` sign as the person. They are called only from the press of an event's
 * card (components/items/assistant/events/EventCard): nothing a model says reaches them (docs/adr/0018).
 */
import type { NostrEvent } from "nostr-tools";
import { activeDisplay } from "@/accounts/display";
import { activeAccount, signAs, signingFailure } from "@/accounts/signing";
import { FEATURES } from "@/config/featureFlags";
import type { EventBench } from "@/lib/assistant/events/events";
import { cantSign, dOf, isAddressable, isReplaced } from "@/lib/assistant/events/kinds";
import type { HeldEvent } from "@/lib/assistant/events/propose";
import type { Who } from "@/lib/assistant/events/who";
import { eventStore } from "@/lib/eventStore";
import { CONTENT_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { outboxRelays } from "@/lib/relayRouting";
import { createdAtPast, probeReplaceable } from "@/lib/replaceableDraft";
import { deletePosts } from "@/services/notes";
import { publishToRelays } from "@/services/nostr";
import { labRelayUrl, type RelayLab } from "./relayLab";

/** Relays asked where none is named, and past how many authors their own are too many to ask. */
const ASKED = 6;
const AUTHORS = 3;
/** One dead relay would hold up the press: this many taking it is enough to say so. */
const ENOUGH = { need: 2, timeoutMs: 6000 };

async function readFrom(authors: string[]): Promise<string[]> {
  const own =
    authors.length && authors.length <= AUTHORS
      ? await outboxRelays(authors, [], { timeoutMs: 4000 }).catch(() => [] as string[])
      : [];
  return [...new Set([SEARCH_RELAY, ...own, ...CONTENT_RELAYS])].slice(0, ASKED);
}

/** Their newest version; null where relays say there is none. Not read is an error: a new one could take its place unseen. */
async function newestOf(me: string, kind: number, d?: string): Promise<NostrEvent | null> {
  const { event, provenAbsent } = await probeReplaceable(kind, me, isAddressable(kind) ? (d ?? "") : undefined);
  if (!event && !provenAbsent)
    throw new Error(
      "their current version couldn't be read just now, and a new one could replace it unseen. Try again",
    );
  return event ?? null;
}

/** The person as the app already holds them: asked of no relay, so no turn waits for it. */
function whoIs(me: string): Who {
  const shown = activeDisplay();
  return {
    profile: eventStore.getReplaceable(0, me) as NostrEvent | undefined,
    ...(shown?.pubkey === me && { name: shown.displayName }),
  };
}

export const eventsOn = (me: string, lab: RelayLab, held: (id: string) => HeldEvent | undefined): EventBench => ({
  me,
  who: whoIs(me),
  read: { request: (...asked) => lab.request(...asked), from: readFrom },
  ...(FEATURES.chatSigning && {
    write: { newest: (kind, d) => newestOf(me, kind, d), relay: labRelayUrl, held },
  }),
});

const OTHER_ACCOUNT = "This was proposed to another of your accounts. Switch to it first.";
const failed = (event: HeldEvent, error: string): HeldEvent => ({ ...event, state: "failed", error });

/** Signs the event the person pressed and publishes it: how it then stands. A prompt they closed leaves it as it was. */
export async function signEvent(event: HeldEvent, me: string): Promise<HeldEvent> {
  const account = activeAccount();
  if (account?.pubkey !== me) return failed(event, OTHER_ACCOUNT);
  const never = cantSign(event.kind);
  if (never) return failed(event, `Not signed: ${never}.`);
  // Signed the last time, and not known to be out: that one, not another beside it.
  let signed = event.state === "unsure" ? event.signed : undefined;
  try {
    if (!signed) {
      const now = isReplaced(event.kind) ? await newestOf(me, event.kind, dOf(event.tags)) : null;
      // The card shows what goes: with another version there now, that is no longer what would.
      if (now?.id !== event.was?.id)
        return failed(event, "Yours has changed since this was made. Ask for it again, to make it from the newest.");
      const { kind, content, tags } = event;
      signed = (await signAs(account, { kind, content, tags, created_at: createdAtPast(now) })) as NostrEvent;
    }
  } catch (e) {
    const { cancelled, error } = signingFailure(e);
    return cancelled ? event : failed(event, error ?? "It couldn't be signed.");
  }
  const sent = await publishToRelays(signed as never, event.relays, ENOUGH).catch(() => null);
  if (sent?.success) return { ...event, state: "done", signed, error: undefined };
  if (!sent || sent.unanswered)
    return {
      ...event,
      state: "unsure",
      signed,
      error: "No relay confirmed it in time, so it may be out already. Trying again sends the same one.",
    };
  // One that may be out already stays so: made anew, it would stand twice.
  if (event.state === "unsure") return { ...event, error: `Relays didn't take it this time: ${sent.error}` };
  return failed(event, sent.error || "No relay took it.");
}

/** Asks relays to delete one that was published. */
export async function deleteEvent(event: HeldEvent, me: string): Promise<HeldEvent> {
  if (!event.signed) return event;
  if (activeAccount()?.pubkey !== me) return { ...event, error: OTHER_ACCOUNT };
  try {
    await deletePosts([event.signed], ENOUGH);
    return { ...event, state: "undone", error: undefined };
  } catch (e) {
    const { cancelled, error } = signingFailure(e);
    return cancelled ? event : { ...event, error: error ?? "No relay took the request." };
  }
}
