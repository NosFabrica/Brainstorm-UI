/**
 * The person's own relays, asked whether they answer and hold what they should, and, only when the
 * person pressed for it (`send`), sent something to see whether they take it (lib/relayHealth judges).
 *
 * What is sent is never written for the test in the person's name:
 * - to a relay they post to: their own latest profile, lists or post, already signed and public, where
 *   that relay lacks it;
 * - to a relay they are answered on: a public reply to them by someone they follow, as an outbox
 *   client would pass it on;
 * - to an inbox relay: a message from a key made for this and forgotten after. It is of a kind no app
 *   shows, and expires within the hour.
 *
 * On sockets of its own (services/assistant/relayLab), outside the pool and the EventStore: what is
 * asked is what THIS relay has, and no relay but it is asked. ADR 0005 has this as the relay probe.
 */
import type { NostrEvent } from "nostr-tools";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import * as nip44 from "nostr-tools/nip44";
import { GIFT_WRAP_KIND, makeRumor, wrapRumor } from "@/lib/dm/giftWrap";
import type { HealthCheck } from "@/lib/accountHealth";
import { inTurn } from "@/lib/inTurn";
import { relayLimits, type RelayLimits } from "@/lib/relayLimits";
import {
  inboxRow,
  mayBeSent,
  missingFrom,
  newestOwn,
  relayRow,
  tooBigFor,
  type Answer,
  type InboxSent,
  type OwnEvents,
  type OwnWhat,
  type ReadReading,
  type Took,
  type WriteReading,
} from "@/lib/relayHealth";
import { LabRefusal, labRelayUrl, RelayLab, sameRelay, type LabEnv, type LabIdentity, type LabRead } from "./relayLab";

/** Asked at once: a browser opens only so many sockets, and a phone fewer. */
const AT_ONCE = 6;
const WAIT_MS = 6_000;
const LIMITS = { relays: 200, requests: 2_000, publishes: 1_000 };
const REPLY_KINDS = [1, 1111];
/** A kind no app shows, so a test is never a message in anyone's inbox. */
export const TEST_RUMOR_KIND = 29_014;
const TEST_LIVES_S = 3_600;
const STRANGER = "test:health";

export interface RelaysAsked {
  me: string;
  write: string[];
  read: string[];
  inbox: string[];
  /** Versions of the person's own already read elsewhere: the newest may be on none of these relays. */
  known: NostrEvent[];
  follows: ReadonlySet<string>;
  /** Whether to send to their relay list, and to their inbox: where not said, as to the list. */
  send: boolean;
  sendInbox?: boolean;
  /** `declined`: asked again as its turn comes, where others were waiting to sign before it. */
  signAsMe?: (
    template: Parameters<NonNullable<LabEnv["signAsMe"]>>[0],
    declined: () => boolean,
  ) => ReturnType<NonNullable<LabEnv["signAsMe"]>>;
  /** Public replies to the person from elsewhere, for when their relays hold none. */
  replies?: () => Promise<NostrEvent[]>;
  /** Whether its author has deleted it since; undefined where that can't be told, and then it isn't sent. */
  deleted?: (event: NostrEvent) => Promise<boolean | undefined>;
  /** Test seams. */
  socket?: LabEnv["socket"];
  limitsOf?: (relays: string[]) => Promise<RelayLimits[]>;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

const reachable = (url: string) => {
  try {
    return !new URL(labRelayUrl(url)).hostname.endsWith(".onion");
  } catch (e) {
    if (e instanceof LabRefusal) return false;
    throw e;
  }
};

/** What a sign-in the person's signer didn't give fails with. */
const NOT_SIGNED = "not signed";

class Bench {
  /** The person's signer said no, or didn't answer: it isn't asked again, relay after relay. */
  private declined = false;
  readonly lab: RelayLab;

  constructor(private ask: RelaysAsked) {
    const { signAsMe } = ask;
    this.lab = new RelayLab({
      me: ask.me,
      keys: new Map(),
      socket: ask.socket,
      limits: LIMITS,
      ownRelays: async () => [...ask.write, ...ask.read, ...ask.inbox],
      signAsMe: async (template) => {
        try {
          if (this.declined || !signAsMe) throw new Error(NOT_SIGNED);
          return await signAsMe(template, () => this.declined);
        } catch {
          this.declined = true;
          throw new Error(NOT_SIGNED);
        }
      },
    });
  }

  /** A question to one relay, once more where nothing came of it: no answer, or a connection that dropped. */
  async question(relay: string, filters: Record<string, unknown>[], as: LabIdentity): Promise<LabRead> {
    const once = () => this.lab.request(relay, filters, { as, waitMs: WAIT_MS });
    const got = await once();
    const nothing = !got.events.length && (got.ended === "timeout" || (got.ended === "error" && got.opened));
    return nothing ? once() : got;
  }

  /** Asked as nobody; and as the person only when they pressed for the test. */
  async read(relay: string, filters: Record<string, unknown>[]): Promise<{ answer: Answer; events: NostrEvent[] }> {
    if (!reachable(relay)) return { answer: { is: "elsewhere" }, events: [] };
    let got = await this.question(relay, filters, "none");
    if (got.ended === "closed" && wantsAuth(got.message)) {
      if (!this.ask.send) return { answer: { is: "auth" }, events: got.events };
      got = await this.question(relay, filters, "me");
      if (unsigned(got)) return { answer: { is: "auth" }, events: [] };
    }
    const { ended, events, message = "" } = got;
    if (ended === "eose") return { answer: { is: "answered" }, events };
    // Some send what they hold and never say it was all.
    if (ended === "timeout" && events.length) return { answer: { is: "answered" }, events };
    return { answer: ended === "closed" ? { is: "refused", why: message } : { is: "down" }, events };
  }

  /** As nobody, and as `as` where the relay asks who is sending. */
  async send(relay: string, event: NostrEvent, as: LabIdentity): Promise<Took> {
    const once = (who: LabIdentity) => this.lab.publish(relay, event, { as: who, waitMs: WAIT_MS });
    let got = await once("none");
    if (!got.replied) got = await once("none");
    if (got.replied && !got.accepted && wantsAuth(got.message)) {
      // Tried though the signer said no to another relay: this one may have been signed in to already.
      got = await once(as);
      if (!got.replied && got.message === NOT_SIGNED) return { is: "unsigned" };
    }
    if (got.accepted || /^duplicate:/.test(got.message)) return { is: "yes" };
    if (!got.replied) return { is: "silent" };
    return /^rate-limited:/.test(got.message) ? { is: "later" } : { is: "no", why: got.message };
  }
}

const unsigned = (got: LabRead) => got.ended === "error" && got.message === NOT_SIGNED;
const wantsAuth = (message = "") => /^(auth-required|restricted):/.test(message);

/** What of the person's a relay they post to should hold. */
const ownFilters = (me: string) => [
  { kinds: [0, 3, 10002], authors: [me] },
  { kinds: [1], authors: [me], limit: 10 },
  { kinds: [5], authors: [me], limit: 50 },
];
const repliesFilter = (me: string) => [{ kinds: REPLY_KINDS, "#p": [me], limit: 20 }];

async function sendMissing(
  bench: Bench,
  url: string,
  own: OwnEvents,
  missing: OwnWhat[],
  unsure: ReadonlySet<OwnWhat>,
) {
  const sent: Partial<Record<OwnWhat, Took>> = {};
  // One at a time: several at once is what a relay slows people down for.
  for (const what of missing) {
    const took = unsure.has(what) ? ({ is: "unsure" } as const) : await bench.send(url, own[what]!, "me");
    sent[what] = took;
    // No sign-in, no answer, or asked to wait: so it would be with the rest.
    if (took.is === "unsigned" || took.is === "silent" || took.is === "later") {
      for (const rest of missing) sent[rest] ??= took;
      break;
    }
  }
  return sent;
}

/** Not known to stand is not sent: whoever wrote it may have taken it back. */
const isDeleted = async (ask: RelaysAsked, e: NostrEvent) => ask.deleted?.(e).catch(() => undefined);

/** A public reply to them by someone they follow, still up: what to send to a relay they are answered on. */
async function replyToSend(ask: RelaysAsked, held: NostrEvent[]): Promise<NostrEvent | null> {
  const fits = (e: NostrEvent) =>
    REPLY_KINDS.includes(e.kind) && ask.follows.has(e.pubkey) && e.pubkey !== ask.me && mayBeSent(e);
  let found = held.filter(fits);
  if (!found.length) found = ((await ask.replies?.().catch(() => [])) ?? []).filter(fits);
  const newest = [...new Map(found.map((e) => [e.id, e])).values()].sort((a, b) => b.created_at - a.created_at);
  for (const e of newest.slice(0, 3)) {
    if ((await isDeleted(ask, e)) === false) return e;
  }
  return null;
}

async function relayList(ask: RelaysAsked, bench: Bench): Promise<{ rows: HealthCheck[]; reached: boolean }> {
  const urls: string[] = [];
  for (const url of [...ask.write, ...ask.read]) if (!urls.some((u) => sameRelay(u, url))) urls.push(url);
  const on = (list: string[], url: string) => list.some((u) => sameRelay(u, url));
  const turn = inTurn(AT_ONCE);
  // What a relay says it takes matters only where nothing is sent to find out.
  const [limits, read] = await Promise.all([
    ask.send ? null : (ask.limitsOf ?? relayLimits)(urls),
    Promise.all(
      urls.map((url) =>
        turn(async () => {
          const [mine, theirs] = await Promise.all([
            on(ask.write, url) ? bench.read(url, ownFilters(ask.me)) : null,
            on(ask.read, url) ? bench.read(url, repliesFilter(ask.me)) : null,
          ]);
          return { url, mine, theirs };
        }),
      ),
    ),
  ]);
  const own = newestOwn([...ask.known, ...read.flatMap((r) => r.mine?.events ?? [])], ask.me);
  const lacking = () => read.map((r) => (r.mine ? missingFrom(own, r.mine.events) : []));
  // Their latest post may be deleted where it wasn't seen here: on a relay that didn't answer just now.
  const unsure = new Set<OwnWhat>();
  if (ask.send && lacking().some((m) => m.includes("post"))) {
    const gone = await isDeleted(ask, own.post!);
    if (gone) delete own.post;
    else if (gone === undefined) unsure.add("post");
  }
  const missing = lacking();
  const ups = (a: Answer | undefined) => a?.is === "answered" || a?.is === "auth";
  const reply =
    ask.send && read.some((r) => ups(r.theirs?.answer) && !holdsReplies(r.theirs!.events, ask.me))
      ? await replyToSend(
          ask,
          read.flatMap((r) => r.theirs?.events ?? []),
        )
      : null;

  const rows = await Promise.all(
    read.map(({ url, mine, theirs }, i) =>
      turn(async () => {
        const parts: { write?: WriteReading; read?: ReadReading } = {};
        if (mine) {
          const sent =
            ask.send && ups(mine.answer) ? await sendMissing(bench, url, own, missing[i], unsure) : undefined;
          parts.write = {
            answer: mine.answer,
            missing: missing[i],
            tooBig: limits && tooBigFor(pick(own, missing[i]), limits[i]),
            ...(sent && { sent }),
          };
        }
        if (theirs) {
          const holds = holdsReplies(theirs.events, ask.me);
          parts.read = {
            answer: theirs.answer,
            holds,
            ...(ask.send &&
              !holds &&
              ups(theirs.answer) && { sent: reply ? await bench.send(url, reply, "me") : "none" }),
          };
        }
        return relayRow(url, parts, ask.send ? Object.values(own).map((e) => e.id) : missing[i].map((w) => own[w]!.id));
      }),
    ),
  );
  return { rows, reached: read.some((r) => reached(r.mine?.answer) || reached(r.theirs?.answer)) };
}

const reached = (a: Answer | undefined) => !!a && a.is !== "down" && a.is !== "elsewhere";
const holdsReplies = (events: NostrEvent[], me: string) => events.some((e) => e.pubkey !== me);
const pick = (own: OwnEvents, which: OwnWhat[]): OwnEvents => Object.fromEntries(which.map((w) => [w, own[w]]));

/** The message an inbox relay is tested with: from a key made here, and kept nowhere. */
export async function testWrap(me: string, now = Math.floor(Date.now() / 1000)): Promise<NostrEvent> {
  const key = generateSecretKey();
  const pubkey = getPublicKey(key);
  const rumor = makeRumor({
    pubkey,
    kind: TEST_RUMOR_KIND,
    tags: [["p", me]],
    content: "A test of this inbox relay, sent from Brainstorm by its owner. There is nothing to answer.",
    created_at: now,
  });
  return wrapRumor(
    rumor,
    me,
    {
      pubkey,
      encrypt: async (to, text) => nip44.encrypt(text, nip44.getConversationKey(key, to)),
      signSeal: async (template) => finalizeEvent(template, key),
    },
    { expiration: now + TEST_LIVES_S, at: now },
  );
}

async function sendToInbox(bench: Bench, url: string, me: string, wrap: NostrEvent): Promise<InboxSent> {
  const took = await bench.send(url, wrap, STRANGER);
  if (took.is !== "yes") return { took };
  const filters = [{ kinds: [GIFT_WRAP_KIND], "#p": [me], ids: [wrap.id] }];
  const has = (events: NostrEvent[]) => events.some((e) => e.id === wrap.id);
  const open = await bench.lab.request(url, filters, { as: "none", waitMs: WAIT_MS });
  if (has(open.events)) return { took, read: "anyone" };
  for (let attempt = 0; ; attempt++) {
    const mine = await bench.lab.request(url, filters, { as: "me", waitMs: WAIT_MS });
    if (has(mine.events)) return { took, read: "you" };
    if (unsigned(mine)) return { took, read: "unsigned" };
    if (mine.ended === "closed" || mine.auth?.accepted === false) return { took, read: "refused" };
    // Taken a moment ago: some write it down a little later.
    if (attempt >= 1) return { took, read: "missing" };
    await pause(1_000);
  }
}

async function inboxList(ask: RelaysAsked, bench: Bench): Promise<{ rows: HealthCheck[]; reached: boolean }> {
  const wrap = (ask.sendInbox ?? ask.send) && ask.inbox.length ? await testWrap(ask.me) : null;
  const turn = inTurn(AT_ONCE);
  const read = await Promise.all(
    ask.inbox.map((url) =>
      turn(async () => {
        if (!reachable(url)) return { answer: { is: "elsewhere" } as Answer, row: inboxRow(url, { is: "elsewhere" }) };
        // Always as nobody: whether it asks who is asking is part of the answer.
        const filters = [{ kinds: [GIFT_WRAP_KIND], "#p": [ask.me], limit: 1 }];
        const got = await bench.question(url, filters, "none");
        const answer: Answer =
          got.ended === "eose" || got.events.length
            ? { is: "answered" }
            : got.ended === "closed"
              ? wantsAuth(got.message)
                ? { is: "auth" }
                : { is: "refused", why: got.message ?? "" }
              : { is: "down" };
        const testable = wrap && answer.is !== "down";
        return {
          answer,
          row: inboxRow(url, answer, testable ? await sendToInbox(bench, url, ask.me, wrap) : undefined),
        };
      }),
    ),
  );
  return { rows: read.map((r) => r.row), reached: read.some((r) => reached(r.answer)) };
}

/**
 * A row for each relay of their relay list and their inbox. `reached`: whether any of them answered.
 * Whether the rest are down, or this device is offline, is for who asked others too.
 */
export async function checkRelays(ask: RelaysAsked): Promise<{ rows: HealthCheck[]; reached: boolean }> {
  const bench = new Bench(ask);
  try {
    const [lists, inbox] = await Promise.all([relayList(ask, bench), inboxList(ask, bench)]);
    return { rows: [...lists.rows, ...inbox.rows], reached: lists.reached || inbox.reached };
  } finally {
    bench.lab.close();
  }
}
