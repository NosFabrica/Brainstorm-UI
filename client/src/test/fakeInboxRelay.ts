/** A fake DM inbox relay for services/assistant/relayLab's tests and the chat's. */
import { verifyEvent, type NostrEvent } from "nostr-tools/pure";
import { sameRelay, type LabSocket } from "@/services/assistant/relayLab";

/**
 * A DM inbox relay as NIP-17 has one: it sends a challenge on connecting, takes gift wraps from
 * anyone, and hands one out only to whom it is for, once they have authenticated (NIP-42).
 */
export function inboxRelay(
  url: string,
  opts: {
    challenge?: boolean;
    challengeOnReq?: boolean;
    silent?: boolean;
    /** Refuses every AUTH. */
    refuseAuth?: boolean;
    /** Closes the socket as it opens, once its challenge is sent. */
    closeOnOpen?: boolean;
    /** Sent to every REQ before what's stored, whoever asks. */
    extra?: NostrEvent[];
  } = {},
) {
  const stored: NostrEvent[] = [];
  const sockets: FakeSocket[] = [];
  class FakeSocket implements LabSocket {
    readyState = 0;
    onopen: ((ev: unknown) => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    sent: unknown[][] = [];
    authed: string | null = null;
    challenge = `c-${Math.random()}`;
    constructor() {
      sockets.push(this);
      queueMicrotask(() => {
        this.readyState = 1;
        this.onopen?.({});
        if (opts.challenge !== false) this.say(["AUTH", this.challenge]);
        if (opts.closeOnOpen) queueMicrotask(() => (this.readyState = 3));
      });
    }
    say(msg: unknown[]) {
      queueMicrotask(() => this.onmessage?.({ data: JSON.stringify(msg) }));
    }
    send(data: string) {
      const msg = JSON.parse(data) as unknown[];
      this.sent.push(msg);
      if (opts.silent) return;
      const [type] = msg;
      if (type === "AUTH") {
        const ev = msg[1] as NostrEvent;
        const ok =
          verifyEvent(ev) &&
          ev.kind === 22242 &&
          ev.tags.some((t) => t[0] === "challenge" && t[1] === this.challenge) &&
          ev.tags.some((t) => t[0] === "relay" && sameRelay(t[1], url));
        if (ok && !opts.refuseAuth) this.authed = ev.pubkey;
        this.say(["OK", ev.id, ok && !opts.refuseAuth, ok && !opts.refuseAuth ? "" : "restricted: not a member"]);
      } else if (type === "EVENT") {
        const ev = msg[1] as NostrEvent;
        if (ev.kind !== 1059) return this.say(["OK", ev.id, false, "restricted: only gift wraps here"]);
        stored.push(ev);
        this.say(["OK", ev.id, true, ""]);
      } else if (type === "REQ") {
        const [, id] = msg as [string, string];
        opts.extra?.forEach((e) => this.say(["EVENT", id, e]));
        if (opts.extra) return this.say(["EOSE", id]);
        if (!this.authed) {
          if (opts.challengeOnReq) this.say(["AUTH", this.challenge]);
          return this.say(["CLOSED", id, "auth-required: this inbox is for its owner"]);
        }
        stored
          .filter((e) => e.tags.some((t) => t[0] === "p" && t[1] === this.authed))
          .forEach((e) => this.say(["EVENT", id, e]));
        this.say(["EOSE", id]);
      } else if (type === "COUNT") {
        const [, id] = msg as [string, string];
        this.say(["COUNT", id, { count: stored.length }]);
      }
    }
    close() {
      this.readyState = 3;
    }
  }
  return { stored, sockets, open: () => new FakeSocket() };
}
