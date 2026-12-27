/**
 * The Assistant's relay bench: where the chat talks to a relay itself, the way a
 * Nostr client does, to find out how the relay behaves. It sends REQ, COUNT and
 * EVENT and hears EVENT, EOSE, CLOSED, NOTICE, OK and AUTH as they come. It answers
 * a NIP-42 challenge as the person or as a test key, builds and opens NIP-59 gift
 * wraps for test keys, and reads a relay's NIP-11 document.
 *
 * It runs in the browser, on its own sockets: what it reads and writes never
 * reaches the app's relay pool or the EventStore (docs/adr/0005). A probe's
 * events are what a test saw, not what the app should show: a test DM must not
 * land in the Messages page, nor a test key's post in a feed.
 *
 * What it holds back, whatever it is asked:
 * - It publishes only as test keys: throwaway keys made here and kept for the
 *   conversation, never the person's. A wrap to the person is signed by a test
 *   key and by the wrap's own one-time key.
 * - It authenticates as the person only on relays in the person's own lists
 *   (their relays, their DM inbox relays) and the app's own: anywhere else it can
 *   be asked to by text it read (a post, a NIP, a relay's NOTICE), and an AUTH
 *   tells a relay who is asking. Elsewhere a test key authenticates.
 * - It opens gift wraps for test keys only: the person's own messages stay sealed.
 * - wss:// only, nothing on the person's own network unless they let the app
 *   reach it, and only so much a turn (`LAB_LIMITS`).
 */
import { showableNow } from "@/lib/blockedAccounts";
import type { EventTemplate, NostrEvent } from "nostr-tools";
// Test keys sign here, never the person: signAs (accounts/signing) is the person's
// signer, and these keys are no account's.
import { finalizeEvent, generateSecretKey, getEventHash, getPublicKey, verifyEvent } from "nostr-tools/pure";
import { decrypt as nip44Decrypt, getConversationKey } from "nostr-tools/nip44";
import { makeAuthEvent } from "nostr-tools/nip42";
import { wrapEvent } from "nostr-tools/nip59";
import { isUnreachableLocalRelay } from "@/lib/localNetwork";
import { readNip, type NipPart } from "@/services/nipText";

/** How much one turn may do: a check across a few relays, a handful of cases on each. */
export const LAB_LIMITS = {
  /** Different relays a turn talks to. */
  relays: 16,
  /** REQ and COUNT, each relay counted. */
  requests: 40,
  /** EVENT, each relay counted. */
  publishes: 16,
  /** NIP-11 reads. */
  infos: 8,
  /** The longest one ask waits for its answer. */
  waitMs: 15_000,
  /** The most events kept from one REQ. */
  events: 200,
} as const;

const DEFAULT_WAIT_MS = 6_000;
/** How long an AUTH waits for its OK, and a connection for a challenge it may not send. */
const AUTH_WAIT_MS = 5_000;
const CHALLENGE_WAIT_MS = 1_500;
const OPEN_WAIT_MS = 8_000;
const RETRY_MS = 1_000;

/** Who a socket speaks as: nobody, the person, or one of the test keys by name. */
export type LabIdentity = "none" | "me" | `test:${string}`;

/** The part of a WebSocket the bench uses, so a test can stand in a fake. */
export interface LabSocket {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

export interface LabEnv {
  /** The person's pubkey (hex). */
  me: string;
  /** Signs as the person, where the bench may: an AUTH, nothing else. Absent, it authenticates as no one but test keys. */
  signAsMe?: (template: EventTemplate) => Promise<NostrEvent>;
  /** The relays the person may authenticate on as themselves: their own lists' and the app's. */
  ownRelays: () => Promise<string[]>;
  /** Test keys by name, kept with the conversation (conversationStore `testKeysFor`): one made in a turn is there for the next. */
  keys: Map<string, Uint8Array>;
  /** Opens a socket. The browser's WebSocket, unless a test says otherwise. */
  socket?: (url: string) => LabSocket;
  /** NIP-11 is read with this. */
  fetch?: typeof fetch;
  now?: () => number;
  /** How much it may do, where that isn't a turn's: the account check asks every relay a person has. */
  limits?: { relays: number; requests: number; publishes: number };
}

/** One thing the bench did, as the drawer lists it. */
export interface LabAction {
  relay: string;
  /** What was sent. */
  op: "REQ" | "COUNT" | "EVENT" | "AUTH" | "NIP-11" | "CONNECT";
  as: LabIdentity;
  /** What came of it, in a few words. */
  result: string;
  /**
   * How the relay took it: answered (EOSE, COUNT, an OK that accepts), refused (CLOSED, an OK that
   * doesn't: which a test may be checking for), or failed (no answer, no connection).
   */
  outcome: LabOutcome;
}

export type LabOutcome = "answered" | "refused" | "failed";

/** What a relay said to a REQ or COUNT. */
export interface LabRead {
  relay: string;
  as: LabIdentity;
  /** EOSE (all stored events sent), CLOSED (refused or ended), or no answer in time. */
  ended: "eose" | "closed" | "timeout" | "count" | "error";
  events: NostrEvent[];
  /** Events that came with a bad signature or id: a relay must not send them. */
  invalid: number;
  /** Events past the keep limit, sent but not kept. */
  dropped: number;
  count?: number;
  /** The CLOSED message, or what broke. */
  message?: string;
  /** The connection opened: an `error` is one that dropped, not one that never was. */
  opened?: boolean;
  notices: string[];
  auth?: LabAuth;
  ms: number;
}

/** What a relay said to an EVENT. */
export interface LabWrite {
  relay: string;
  as: LabIdentity;
  accepted: boolean;
  /** Whether the relay said so itself: without it, no OK came. */
  replied?: boolean;
  /** The OK message, or what broke. */
  message: string;
  notices: string[];
  auth?: LabAuth;
  ms: number;
}

/** How an AUTH went, where one was sent. */
export interface LabAuth {
  /** Whether the relay sent a challenge at all. */
  challenged: boolean;
  as?: string;
  accepted?: boolean;
  message?: string;
}

/** A gift wrap opened: what was inside, who signed the seal, and whether each layer holds up. */
export interface OpenedWrap {
  rumor: NostrEvent & { sig?: string };
  /** The seal's own pubkey: NIP-17 says it must be the rumor's, or the message is someone posing. */
  sealedBy: string;
  /** The seal is a kind 13 with a good signature. */
  sealValid: boolean;
  /** The rumor's id is the hash of its content. */
  rumorIdValid: boolean;
}

/** Thrown for what the bench won't do: the model is told why, and nothing was sent. */
export class LabRefusal extends Error {}

/** A relay's address as the bench takes it: wss:// (ws:// only on the person's own machine), no path games. */
export function labRelayUrl(given: string): string {
  const raw = given.trim();
  let url: URL;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `wss://${raw}`);
  } catch {
    throw new LabRefusal(`${JSON.stringify(given)} isn't a relay address.`);
  }
  if (url.protocol !== "wss:" && url.protocol !== "ws:")
    throw new LabRefusal(`${JSON.stringify(given)} isn't a relay address: a relay is wss://.`);
  if (url.username || url.password) throw new LabRefusal("A relay address carries no user or password.");
  url.hash = "";
  const out = url.toString();
  if (url.protocol === "ws:" && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname))
    throw new LabRefusal(`${out} isn't encrypted: only wss:// relays, or ws:// on this computer.`);
  if (isUnreachableLocalRelay(out))
    throw new LabRefusal(`${out} is on the person's own network: the app reaches it only once they let it.`);
  return out;
}

/** Two addresses of one relay compare as one: case, a trailing slash, the default port. */
export function sameRelay(a: string, b: string): boolean {
  const key = (u: string) => {
    try {
      const url = new URL(u);
      return `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, "")}${url.search}`;
    } catch {
      return u.trim().toLowerCase().replace(/\/+$/, "");
    }
  };
  return key(a) === key(b);
}

/** A subscription id nobody else's is. */
const subId = () => `lab-${Math.random().toString(36).slice(2, 10)}`;

type Waiter<T> = { resolve: (value: T) => void };

/** One socket to one relay, as one identity. */
class Connection {
  readonly opened: Promise<void>;
  challenge: string | null = null;
  authed = false;
  /** The challenge last answered, and how: one the relay refused isn't signed for again. */
  answered: { challenge: string; auth: LabAuth } | null = null;
  answering: { challenge: string; auth: Promise<LabAuth> } | null = null;
  notices: string[] = [];
  closedWith: string | null = null;
  private socket: LabSocket;
  private subs = new Map<
    string,
    {
      events: NostrEvent[];
      invalid: number;
      dropped: number;
      done: Waiter<{ ended: LabRead["ended"]; message?: string; count?: number }>;
    }
  >();
  private oks = new Map<string, Waiter<{ accepted: boolean; message: string; replied: boolean }>[]>();
  private challengeWaiters: (() => void)[] = [];

  constructor(
    readonly url: string,
    open: (url: string) => LabSocket,
    private verify: (event: NostrEvent) => boolean = safeVerify,
  ) {
    this.socket = open(url);
    this.opened = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the relay didn't answer the connection")), OPEN_WAIT_MS);
      this.socket.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      this.socket.onerror = () => {
        clearTimeout(timer);
        reject(new Error("the connection failed"));
      };
      this.socket.onclose = () => {
        clearTimeout(timer);
        this.closedWith ??= "the relay closed the connection";
        reject(new Error(this.closedWith));
        this.endAll(this.closedWith);
      };
    });
    // Nobody may be waiting on it yet: one that failed is reported where it's next asked.
    this.opened.catch(() => {});
    this.socket.onmessage = (ev) => this.heard(ev.data);
  }

  private heard(data: unknown) {
    let msg: unknown;
    try {
      msg = JSON.parse(typeof data === "string" ? data : String(data));
    } catch {
      this.notices.push("(a message that isn't JSON)");
      return;
    }
    if (!Array.isArray(msg) || typeof msg[0] !== "string") return;
    const [type, a, b, c] = msg as [string, unknown, unknown, unknown];
    if (type === "EVENT" && typeof a === "string") {
      const sub = this.subs.get(a);
      if (!sub) return;
      const event = b as NostrEvent;
      // Past the cap an event is only counted: checking a signature nobody keeps is time spent for nothing.
      if (sub.events.length >= LAB_LIMITS.events) sub.dropped++;
      else if (!event || typeof event !== "object" || !this.verify(event)) sub.invalid++;
      // An account we don't show isn't read to the model either (lib/blockedAccounts).
      else if (!showableNow(event.pubkey)) sub.dropped++;
      else sub.events.push(event);
    } else if (type === "EOSE" && typeof a === "string") {
      this.subs.get(a)?.done.resolve({ ended: "eose" });
    } else if (type === "CLOSED" && typeof a === "string") {
      this.subs.get(a)?.done.resolve({ ended: "closed", message: typeof b === "string" ? b : "" });
    } else if (type === "COUNT" && typeof a === "string") {
      const count = (b as { count?: unknown } | null)?.count;
      this.subs.get(a)?.done.resolve({ ended: "count", count: typeof count === "number" ? count : undefined });
    } else if (type === "OK" && typeof a === "string") {
      const waiting = this.oks.get(a);
      const one = waiting?.shift();
      if (waiting && !waiting.length) this.oks.delete(a);
      one?.resolve({ accepted: b === true, message: typeof c === "string" ? c : "", replied: true });
    } else if (type === "NOTICE") {
      if (this.notices.length < 10) this.notices.push(String(a).slice(0, 300));
    } else if (type === "AUTH" && typeof a === "string") {
      this.challenge = a;
      this.challengeWaiters.splice(0).forEach((w) => w());
    }
  }

  private endAll(message: string) {
    this.subs.forEach((s) => s.done.resolve({ ended: "error", message }));
    this.oks.forEach((ws) => ws.forEach((w) => w.resolve({ accepted: false, message, replied: false })));
    this.oks.clear();
    this.challengeWaiters.splice(0).forEach((w) => w());
  }

  /** The challenge, once the relay has sent one: waits a little for one not sent yet. */
  waitChallenge(ms: number): Promise<string | null> {
    if (this.challenge || this.closedWith) return Promise.resolve(this.challenge);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(this.challenge), ms);
      this.challengeWaiters.push(() => {
        clearTimeout(timer);
        resolve(this.challenge);
      });
    });
  }

  async ask(
    verb: "REQ" | "COUNT",
    filters: Record<string, unknown>[],
    waitMs: number,
  ): Promise<{
    ended: LabRead["ended"];
    message?: string;
    count?: number;
    events: NostrEvent[];
    invalid: number;
    dropped: number;
  }> {
    const id = subId();
    let resolve!: Waiter<{ ended: LabRead["ended"]; message?: string; count?: number }>["resolve"];
    const done = new Promise<{ ended: LabRead["ended"]; message?: string; count?: number }>((r) => (resolve = r));
    const sub = { events: [] as NostrEvent[], invalid: 0, dropped: 0, done: { resolve } };
    this.subs.set(id, sub);
    if (!this.send([verb, id, ...filters])) {
      this.subs.delete(id);
      return { ended: "error", message: this.closedWith ?? "", events: [], invalid: 0, dropped: 0 };
    }
    const timer = setTimeout(() => resolve({ ended: "timeout" }), waitMs);
    const end = await done;
    clearTimeout(timer);
    this.subs.delete(id);
    // A relay that answered EOSE keeps the subscription open for new events: this one is done.
    if (end.ended === "eose" || end.ended === "timeout") this.send(["CLOSE", id]);
    return { ...end, events: sub.events, invalid: sub.invalid, dropped: sub.dropped };
  }

  publish(event: NostrEvent, waitMs: number): Promise<{ accepted: boolean; message: string; replied: boolean }> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ accepted: false, message: "no OK in time", replied: false }), waitMs);
      const waiting = this.oks.get(event.id) ?? [];
      waiting.push({
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
      });
      this.oks.set(event.id, waiting);
      if (!this.send(["EVENT", event])) this.unsent(event.id);
    });
  }

  auth(event: NostrEvent): Promise<{ accepted: boolean; message: string; replied: boolean }> {
    return new Promise((resolve) => {
      const timer = setTimeout(
        () => resolve({ accepted: false, message: "no OK to the AUTH in time", replied: false }),
        AUTH_WAIT_MS,
      );
      const waiting = this.oks.get(event.id) ?? [];
      waiting.push({
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
      });
      this.oks.set(event.id, waiting);
      if (!this.send(["AUTH", event])) this.unsent(event.id);
    });
  }

  /** Whether it could be sent: a socket that has closed sends nothing, and says why. */
  private send(msg: unknown[]): boolean {
    if (this.socket.readyState !== 1) {
      this.closedWith ??= "the relay closed the connection";
      return false;
    }
    this.socket.send(JSON.stringify(msg));
    return true;
  }

  /** The OKs waited on for an event that was never sent: answered now, with why. */
  private unsent(id: string) {
    const message = this.closedWith ?? "the connection isn't open";
    this.oks.get(id)?.forEach((w) => w.resolve({ accepted: false, message, replied: false }));
    this.oks.delete(id);
  }

  close() {
    this.closedWith ??= "closed by the bench";
    try {
      this.socket.close();
    } catch {
      /* closed already */
    }
  }
}

function safeVerify(event: NostrEvent): boolean {
  try {
    return verifyEvent(event);
  } catch {
    return false;
  }
}

/** The bench a turn works on. Make one a turn and close it when the turn ends. */
export class RelayLab {
  readonly log: LabAction[] = [];
  private connections = new Map<string, Connection>();
  private verified = new Set<string>();
  private closed = false;
  /**
   * The same event comes from most relays asked. Its signature is checked once; its hash each time, as
   * that is what ties the signature to what this relay sent.
   */
  private verifyOnce = (event: NostrEvent): boolean => {
    const key = `${event.id}:${event.sig}`;
    if (!this.verified.has(key)) {
      if (!safeVerify(event)) return false;
      this.verified.add(key);
      return true;
    }
    try {
      return getEventHash(event) === event.id;
    } catch {
      return false;
    }
  };
  /** Those still opening: two asks at once share one socket, and both wait for it. */
  private opening = new Map<string, Promise<Connection>>();
  private relays = new Set<string>();
  private used = { requests: 0, publishes: 0, infos: 0 };
  private own: Promise<string[]> | null = null;
  private limits: { relays: number; requests: number; publishes: number };

  constructor(private env: LabEnv) {
    this.limits = env.limits ?? LAB_LIMITS;
  }

  /** The person's pubkey. */
  get me(): string {
    return this.env.me;
  }

  /** A NIP's text, a part at a time (services/nipText). */
  readNip(nip: string, from = 0): Promise<NipPart> {
    return readNip(nip, from, this.env.fetch);
  }

  /** A test key, made the first time it's named. */
  testKey(name: string): { name: string; pubkey: string; made?: boolean } {
    const clean = name
      .trim()
      .replace(/^test:/i, "")
      .toLowerCase();
    if (!/^[a-z0-9_-]{1,24}$/.test(clean))
      throw new LabRefusal("Name a test key with up to 24 letters, digits, - or _.");
    let key = this.env.keys.get(clean);
    const made = !key;
    if (!key) {
      key = generateSecretKey();
      this.env.keys.set(clean, key);
    }
    return { name: `test:${clean}`, pubkey: getPublicKey(key), ...(made && { made }) };
  }

  /** The test keys made so far, by name. */
  testKeys(): { name: string; pubkey: string }[] {
    return [...this.env.keys.entries()].map(([name, key]) => ({ name: `test:${name}`, pubkey: getPublicKey(key) }));
  }

  /** A pubkey as given: hex, "me", or a test key's name. */
  pubkeyOf(who: string): string {
    const w = who.trim();
    if (w === "me") return this.env.me;
    if (/^test:/i.test(w)) return this.testKey(w).pubkey;
    if (/^[0-9a-f]{64}$/i.test(w)) return w.toLowerCase();
    throw new LabRefusal(`${JSON.stringify(who)} isn't a pubkey: give 64 hex characters, "me", or a test key's name.`);
  }

  identity(as: unknown): LabIdentity {
    if (as === undefined || as === null || as === "" || as === "none") return "none";
    if (as === "me") return "me";
    if (typeof as === "string" && /^test:/i.test(as.trim())) return this.testKey(as).name as LabIdentity;
    throw new LabRefusal(`Say who to authenticate as: "none", "me", or a test key such as "test:alice".`);
  }

  /** Builds and signs an event as a test key. Never as the person. */
  sign(template: { kind: number; content?: string; tags?: string[][]; created_at?: number }, as: string): NostrEvent {
    if (!/^test:/i.test(as.trim()))
      throw new LabRefusal("Events are published only as test keys, never as the person.");
    const name = this.testKey(as).name.slice(5);
    return finalizeEvent(
      {
        kind: template.kind,
        content: template.content ?? "",
        tags: template.tags ?? [],
        created_at: template.created_at ?? this.now(),
      },
      this.env.keys.get(name)!,
    );
  }

  /**
   * A NIP-59 gift wrap of `rumor` (unsigned, as a test key wrote it) for `to`: the rumor sealed by
   * the test key (kind 13), wrapped by a one-time key (kind 1059) and tagged with `to`.
   */
  wrap(
    rumor: { kind: number; content?: string; tags?: string[][]; created_at?: number },
    from: string,
    to: string,
  ): { wrap: NostrEvent; rumorId: string; recipient: string } {
    if (!/^test:/i.test(from.trim())) throw new LabRefusal("A gift wrap is sealed by a test key, never the person.");
    const name = this.testKey(from).name.slice(5);
    const recipient = this.pubkeyOf(to);
    const wrap = wrapEvent(
      {
        kind: rumor.kind,
        content: rumor.content ?? "",
        tags: rumor.tags ?? [],
        created_at: rumor.created_at ?? this.now(),
      },
      this.env.keys.get(name)!,
      recipient,
    );
    // The rumor's id, as the recipient will find it: opened with the recipient's key, or worked out here for a test key.
    const opened = this.openWrap(wrap);
    return { wrap, rumorId: opened && "rumor" in opened ? opened.rumor.id : "", recipient };
  }

  /**
   * A gift wrap opened, where it is for a test key: what was sealed inside and who sealed it. Null
   * for one that's no wrap or for no test key; the person's are never opened here.
   */
  openWrap(event: NostrEvent): OpenedWrap | { problem: string } | null {
    if (event.kind !== 1059) return null;
    const to = event.tags.find((t) => t[0] === "p")?.[1];
    const key = [...this.env.keys.values()].find((k) => getPublicKey(k) === to);
    if (!key) return null;
    try {
      // Each layer opened and checked, as NIP-59 has a client do: the seal is an event of its own,
      // signed by whoever wrote the rumor, and the rumor's id is the hash of what it says.
      const seal = JSON.parse(nip44Decrypt(event.content, getConversationKey(key, event.pubkey))) as NostrEvent;
      const sealValid = seal?.kind === 13 && safeVerify(seal);
      const rumor = JSON.parse(nip44Decrypt(seal.content, getConversationKey(key, seal.pubkey))) as NostrEvent;
      let rumorIdValid = false;
      try {
        rumorIdValid = getEventHash(rumor) === rumor.id;
      } catch {
        // A rumor without the fields an id is made of has no id of its own.
      }
      return { rumor, sealedBy: seal.pubkey, sealValid, rumorIdValid };
    } catch (e) {
      return { problem: `It couldn't be opened: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  /** A REQ (or, with `count`, a NIP-45 COUNT) to one relay, as `as`. */
  async request(
    relay: string,
    filters: Record<string, unknown>[],
    opts: { as?: LabIdentity; waitMs?: number; count?: boolean } = {},
  ): Promise<LabRead> {
    const as = opts.as ?? "none";
    const url = this.admit(relay);
    if (this.used.requests >= this.limits.requests)
      throw new LabRefusal(`That's ${this.limits.requests} requests this turn, as many as one turn makes.`);
    this.used.requests++;
    const verb = opts.count ? "COUNT" : "REQ";
    const started = this.now(true);
    const waitMs = this.waitOf(opts.waitMs);
    try {
      const conn = await this.connect(url, as);
      let auth = await this.authFirst(conn, as);
      let end = await conn.ask(verb, filters, waitMs);
      // A relay that refused for want of an AUTH, asked as someone who can give one, is asked again once authenticated.
      if (end.ended === "closed" && /^auth-required:/.test(end.message ?? "") && as !== "none" && !conn.authed) {
        auth = await this.authenticate(conn, as, CHALLENGE_WAIT_MS);
        if (auth.accepted) end = await conn.ask(verb, filters, waitMs);
      }
      const read: LabRead = {
        relay: url,
        as,
        opened: true,
        ...end,
        notices: [...conn.notices],
        ...(auth && { auth }),
        ms: this.now(true) - started,
      };
      this.note(
        url,
        verb,
        as,
        readSummary(read),
        read.ended === "eose" || read.ended === "count" ? "answered" : read.ended === "closed" ? "refused" : "failed",
      );
      return read;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.note(url, verb, as, message, "failed");
      return {
        relay: url,
        as,
        ended: "error",
        events: [],
        invalid: 0,
        dropped: 0,
        message,
        notices: [],
        ms: this.now(true) - started,
      };
    }
  }

  /** An EVENT to one relay, authenticating as `as` where the relay asks. */
  async publish(relay: string, event: NostrEvent, opts: { as?: LabIdentity; waitMs?: number } = {}): Promise<LabWrite> {
    const as = opts.as ?? "none";
    const url = this.admit(relay);
    if (this.used.publishes >= this.limits.publishes)
      throw new LabRefusal(`That's ${this.limits.publishes} events sent this turn, as many as one turn sends.`);
    this.used.publishes++;
    const started = this.now(true);
    const waitMs = this.waitOf(opts.waitMs);
    try {
      const conn = await this.connect(url, as);
      let auth = await this.authFirst(conn, as);
      let ok = await conn.publish(event, waitMs);
      if (!ok.accepted && /^auth-required:/.test(ok.message) && as !== "none" && !conn.authed) {
        auth = await this.authenticate(conn, as, CHALLENGE_WAIT_MS);
        if (auth.accepted) ok = await conn.publish(event, waitMs);
      }
      const write: LabWrite = {
        relay: url,
        as,
        ...ok,
        notices: [...conn.notices],
        ...(auth && { auth }),
        ms: this.now(true) - started,
      };
      this.note(
        url,
        "EVENT",
        as,
        `kind ${event.kind}: ${ok.accepted ? "accepted" : ok.replied ? "refused" : "no OK"}${ok.message ? ` (${ok.message})` : ""}`,
        ok.accepted ? "answered" : ok.replied ? "refused" : "failed",
      );
      return write;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.note(url, "EVENT", as, message, "failed");
      return { relay: url, as, accepted: false, message, notices: [], ms: this.now(true) - started };
    }
  }

  /** A relay's NIP-11 document: what it says it supports and limits. */
  async info(relay: string): Promise<{ relay: string; document?: unknown; problem?: string }> {
    const url = this.admit(relay);
    if (this.used.infos >= LAB_LIMITS.infos)
      throw new LabRefusal(`That's ${LAB_LIMITS.infos} relay documents this turn.`);
    this.used.infos++;
    const http = url.replace(/^ws/, "http");
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), DEFAULT_WAIT_MS);
      const res = await (this.env.fetch ?? fetch)(http, {
        headers: { Accept: "application/nostr+json" },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const document: unknown = JSON.parse(text.length > 20_000 ? text.slice(0, 20_000) : text);
      this.note(url, "NIP-11", "none", "read", "answered");
      return { relay: url, document };
    } catch (e) {
      const problem = e instanceof Error ? e.message : String(e);
      this.note(url, "NIP-11", "none", problem, "failed");
      return { relay: url, problem };
    }
  }

  /** Every socket closed: the turn is over. */
  close() {
    this.closed = true;
    this.connections.forEach((c) => c.close());
    this.connections.clear();
  }

  private admit(relay: string): string {
    const url = labRelayUrl(relay);
    const known = [...this.relays].find((r) => sameRelay(r, url));
    if (known) return known;
    if (this.relays.size >= this.limits.relays)
      throw new LabRefusal(`That's ${this.limits.relays} relays this turn, as many as one turn talks to.`);
    this.relays.add(url);
    return url;
  }

  private waitOf(ms: number | undefined) {
    return Math.min(LAB_LIMITS.waitMs, Math.max(500, ms ?? DEFAULT_WAIT_MS));
  }

  /** One socket per relay and identity: an ask as nobody isn't answered as someone authenticated earlier. */
  private async connect(url: string, as: LabIdentity): Promise<Connection> {
    if (as === "me") await this.mayBeMe(url);
    const key = `${as}|${url}`;
    const pending = this.opening.get(key);
    if (pending) return pending;
    const conn = this.connections.get(key);
    if (conn && !conn.closedWith) return conn;
    const opening = this.open(url, key).finally(() => this.opening.delete(key));
    this.opening.set(key, opening);
    return opening;
  }

  private async open(url: string, key: string): Promise<Connection> {
    const open = this.env.socket ?? ((u: string) => new WebSocket(u) as unknown as LabSocket);
    // A connection that fails is tried once more, a moment later: a relay can turn away one of
    // several sockets opened at once from the same browser.
    for (let attempt = 0; ; attempt++) {
      const conn = new Connection(url, open, this.verifyOnce);
      this.connections.set(key, conn);
      try {
        await conn.opened;
        return conn;
      } catch (e) {
        this.connections.delete(key);
        conn.close();
        if (attempt >= 1) throw e;
        await new Promise((r) => setTimeout(r, RETRY_MS));
        // The turn may have ended meanwhile: a socket opened now is one nobody closes.
        if (this.closed) throw e;
      }
    }
  }

  private async mayBeMe(url: string) {
    if (!this.env.signAsMe)
      throw new LabRefusal("This account can't sign here, so it can't authenticate as the person.");
    const own = await (this.own ??= this.env.ownRelays().catch(() => []));
    if (!own.some((r) => sameRelay(r, url)))
      throw new LabRefusal(
        `${url} isn't one of the person's own relays (their relay list, DM inbox relays, or Brainstorm's), so it doesn't authenticate as them: an AUTH tells a relay who they are. Use a test key, or have them add the relay to their lists first.`,
      );
  }

  /** As someone, a relay that sent its challenge on connecting is answered before anything is asked. */
  private async authFirst(conn: Connection, as: LabIdentity): Promise<LabAuth | undefined> {
    if (as === "none" || conn.authed) return undefined;
    const challenge = await conn.waitChallenge(CHALLENGE_WAIT_MS);
    if (!challenge) return { challenged: false };
    return this.authenticate(conn, as, 0);
  }

  private async authenticate(conn: Connection, as: LabIdentity, waitMs: number): Promise<LabAuth> {
    const challenge = await conn.waitChallenge(waitMs);
    if (!challenge) {
      this.note(conn.url, "AUTH", as, "the relay sent no challenge", "failed");
      return { challenged: false };
    }
    // Answered already and refused: signing the same challenge again (as the person, a second
    // prompt on their signer) gets the same answer. A new challenge is answered afresh.
    if (conn.answered?.challenge === challenge) return conn.answered.auth;
    // Being answered for another ask on this socket: one signature serves both.
    if (conn.answering?.challenge === challenge) return conn.answering.auth;
    const auth = this.answer(conn, as, challenge);
    conn.answering = { challenge, auth };
    try {
      return await auth;
    } finally {
      conn.answering = null;
    }
  }

  private async answer(conn: Connection, as: LabIdentity, challenge: string): Promise<LabAuth> {
    const template = makeAuthEvent(conn.url, challenge);
    let signed: NostrEvent;
    if (as === "me") {
      signed = await this.env.signAsMe!(template);
    } else {
      signed = this.sign({ ...template, created_at: template.created_at }, as);
    }
    const ok = await conn.auth(signed);
    conn.authed = ok.accepted;
    this.note(
      conn.url,
      "AUTH",
      as,
      ok.accepted ? "accepted" : ok.replied ? `refused${ok.message ? ` (${ok.message})` : ""}` : "no OK",
      ok.accepted ? "answered" : ok.replied ? "refused" : "failed",
    );
    const auth: LabAuth = { challenged: true, as: signed.pubkey, accepted: ok.accepted, message: ok.message };
    conn.answered = { challenge, auth };
    return auth;
  }

  private note(relay: string, op: LabAction["op"], as: LabIdentity, result: string, outcome: LabOutcome) {
    this.log.push({ relay, op, as, result: result.slice(0, 200), outcome });
  }

  private now(ms = false) {
    const t = this.env.now ? this.env.now() : Date.now();
    return ms ? t : Math.floor(t / 1000);
  }
}

function readSummary(read: LabRead): string {
  if (read.ended === "count") return `count ${read.count ?? "?"}`;
  const n = `${read.events.length} event${read.events.length === 1 ? "" : "s"}`;
  if (read.ended === "eose") return `${n}, EOSE`;
  if (read.ended === "closed") return `${n}, CLOSED${read.message ? ` (${read.message})` : ""}`;
  if (read.ended === "timeout") return `${n}, no EOSE in time`;
  return read.message ?? "failed";
}
