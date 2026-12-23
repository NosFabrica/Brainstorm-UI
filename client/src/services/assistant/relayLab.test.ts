import { describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from "nostr-tools/pure";
import { createRumor, createSeal, createWrap } from "nostr-tools/nip59";
import { inboxRelay } from "@/test/fakeInboxRelay";
import { LAB_LIMITS, LabRefusal, RelayLab, labRelayUrl, type LabSocket } from "./relayLab";

const RELAY = "wss://inbox.example.com/";

function labWith(relay = inboxRelay(RELAY), extra: Partial<ConstructorParameters<typeof RelayLab>[0]> = {}) {
  const mine = generateSecretKey();
  const me = getPublicKey(mine);
  const signAsMe = vi.fn(async (t: { kind: number; tags: string[][]; content: string; created_at: number }) =>
    finalizeEvent(t, mine),
  );
  const lab = new RelayLab({
    me,
    keys: new Map(),
    socket: relay.open,
    signAsMe,
    ownRelays: async () => [RELAY],
    ...extra,
  });
  return { lab, me, mine, relay, signAsMe };
}

describe("RelayLab on a DM inbox relay", () => {
  it("takes a wrap from one test key to another, and hands it only to its recipient once authenticated", async () => {
    const { lab, relay } = labWith();
    const { wrap, rumorId } = lab.wrap({ kind: 14, content: "hello bob", tags: [] }, "test:alice", "test:bob");
    expect(wrap.kind).toBe(1059);
    expect(wrap.pubkey).not.toBe(lab.testKey("alice").pubkey);

    const sent = await lab.publish(RELAY, wrap, { as: "test:alice" });
    expect(sent.accepted).toBe(true);
    expect(relay.stored).toHaveLength(1);

    const anon = await lab.request(RELAY, [{ kinds: [1059], "#p": [lab.testKey("bob").pubkey] }]);
    expect(anon.ended).toBe("closed");
    expect(anon.message).toMatch(/^auth-required:/);

    const stranger = await lab.request(RELAY, [{ kinds: [1059] }], { as: "test:carol" });
    expect(stranger.ended).toBe("eose");
    expect(stranger.events).toHaveLength(0);
    expect(stranger.auth?.accepted).toBe(true);

    const bob = await lab.request(RELAY, [{ kinds: [1059] }], { as: "test:bob" });
    expect(bob.ended).toBe("eose");
    expect(bob.events.map((e) => e.id)).toEqual([wrap.id]);
    const opened = lab.openWrap(bob.events[0]);
    expect(opened && "rumor" in opened && opened.rumor.content).toBe("hello bob");
    expect(opened && "rumor" in opened && opened.rumor.id).toBe(rumorId);
    expect(opened && "sealedBy" in opened && opened.sealedBy).toBe(lab.testKey("alice").pubkey);
    lab.close();
  });

  it("asks each identity on a socket of its own, so an ask as nobody isn't answered as someone", async () => {
    const { lab, relay } = labWith();
    await lab.request(RELAY, [{ kinds: [1059] }], { as: "test:bob" });
    await lab.request(RELAY, [{ kinds: [1059] }]);
    await lab.request(RELAY, [{ kinds: [1059] }], { as: "test:bob" });
    expect(relay.sockets).toHaveLength(2);
    expect(relay.sockets.map((s) => s.authed)).toEqual([lab.testKey("bob").pubkey, null]);
  });

  it("authenticates as the person on their own relays, and nowhere else", async () => {
    const other = inboxRelay("wss://elsewhere.example.com/");
    const { lab, me, signAsMe } = labWith(inboxRelay(RELAY), {
      socket: (url) => (url.includes("elsewhere") ? other.open() : inboxRelay(RELAY).open()),
    });
    const mine = await lab.request(RELAY, [{ kinds: [1059] }], { as: "me" });
    expect(mine.ended).toBe("eose");
    expect(mine.auth).toMatchObject({ challenged: true, as: me, accepted: true });
    expect(signAsMe).toHaveBeenCalledOnce();
    expect(signAsMe.mock.calls[0][0].kind).toBe(22242);

    const away = await lab.request("wss://elsewhere.example.com", [{ kinds: [1059] }], { as: "me" });
    expect(away.ended).toBe("error");
    expect(away.message).toMatch(/isn't one of the person's own relays/);
    expect(signAsMe).toHaveBeenCalledOnce();
    expect(other.sockets).toHaveLength(0);
  });

  it("answers a challenge sent only once a REQ needs it, then asks again", async () => {
    const { lab, relay } = labWith(inboxRelay(RELAY, { challenge: false, challengeOnReq: true }));
    const read = await lab.request(RELAY, [{ kinds: [1059] }], { as: "test:bob" });
    expect(read.ended).toBe("eose");
    expect(read.auth).toMatchObject({ challenged: true, accepted: true });
    expect(relay.sockets[0].sent.map((m) => m[0])).toEqual(["REQ", "AUTH", "REQ", "CLOSE"]);
  });

  it("says when a relay wants an AUTH and sends no challenge", async () => {
    const { lab } = labWith(inboxRelay(RELAY, { challenge: false }));
    // No challenge on connecting: the relay says auth-required, and has sent none to answer.
    const read = await lab.request(RELAY, [{ kinds: [1059] }], { as: "test:bob" });
    expect(read.ended).toBe("closed");
    expect(read.auth).toEqual({ challenged: false });
  });

  it("signs only as test keys", () => {
    const { lab } = labWith();
    expect(() => lab.sign({ kind: 1, content: "hi" }, "me")).toThrow(LabRefusal);
    expect(() => lab.wrap({ kind: 14 }, "me", "test:bob")).toThrow(LabRefusal);
    const ev = lab.sign({ kind: 1, content: "hi" }, "test:alice");
    expect(verifyEvent(ev)).toBe(true);
    expect(ev.pubkey).toBe(lab.testKey("alice").pubkey);
  });

  it("never opens the person's own wraps", async () => {
    const { lab, me } = labWith();
    const { wrap } = lab.wrap({ kind: 14, content: "private" }, "test:alice", "me");
    expect(wrap.tags).toContainEqual(["p", me]);
    expect(lab.openWrap(wrap)).toBeNull();
  });

  it("keeps a test key for the conversation", () => {
    const keys = new Map<string, Uint8Array>();
    const one = new RelayLab({ me: "a".repeat(64), keys, ownRelays: async () => [] });
    const pubkey = one.testKey("Alice").pubkey;
    const two = new RelayLab({ me: "a".repeat(64), keys, ownRelays: async () => [] });
    expect(two.testKey("test:alice").pubkey).toBe(pubkey);
    expect(() => two.testKey("no spaces")).toThrow(LabRefusal);
  });

  it("counts with NIP-45", async () => {
    const { lab } = labWith();
    const read = await lab.request(RELAY, [{ kinds: [1059] }], { count: true });
    expect(read).toMatchObject({ ended: "count", count: 0 });
  });

  it("says when a relay doesn't answer in time", async () => {
    const { lab } = labWith(inboxRelay(RELAY, { silent: true, challenge: false }));
    const read = await lab.request(RELAY, [{ kinds: [1] }], { waitMs: 500 });
    expect(read.ended).toBe("timeout");
    expect(lab.log.at(-1)).toMatchObject({ op: "REQ", outcome: "failed" });
  });

  it("talks to so many relays a turn, and no more", async () => {
    const { lab } = labWith(inboxRelay(RELAY), { socket: () => inboxRelay(RELAY).open() });
    for (let i = 0; i < LAB_LIMITS.relays; i++) await lab.request(`wss://r${i}.example.com`, [{ kinds: [1] }]);
    await expect(lab.request("wss://one-more.example.com", [{ kinds: [1] }])).rejects.toThrow(/16 relays this turn/);
    // One already talked to is still fine.
    await expect(lab.request("wss://r0.example.com/", [{ kinds: [1] }])).resolves.toBeTruthy();
  });

  it("still refuses an altered copy of an event another relay sent whole", async () => {
    const real = finalizeEvent({ kind: 1, content: "yes", tags: [], created_at: 1 }, generateSecretKey());
    const copy = (over: object) => JSON.stringify({ ...JSON.parse(JSON.stringify(real)), ...over });
    const sends: Record<string, string> = { a: copy({}), b: copy({}), c: copy({ content: "no" }) };
    const { lab } = labWith(undefined, {
      socket: (url) => {
        const socket: LabSocket = {
          readyState: 1,
          close: () => {},
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
          send: (data) => {
            const [verb, id] = JSON.parse(data) as string[];
            if (verb !== "REQ") return;
            const say = (text: string) => queueMicrotask(() => socket.onmessage?.({ data: text }));
            say(`["EVENT",${JSON.stringify(id)},${sends[new URL(url).hostname[0]]}]`);
            say(JSON.stringify(["EOSE", id]));
          },
        };
        queueMicrotask(() => socket.onopen?.({}));
        return socket;
      },
    });
    const ask = (host: string) => lab.request(`wss://${host}.example.com`, [{ kinds: [1] }]);
    expect(await ask("a")).toMatchObject({ invalid: 0, events: [{ id: real.id }] });
    expect(await ask("b")).toMatchObject({ invalid: 0, events: [{ id: real.id }] });
    expect(await ask("c")).toMatchObject({ invalid: 1, events: [] });
  });

  it("logs each thing done, AUTH as the person included", async () => {
    const { lab } = labWith();
    await lab.request(RELAY, [{ kinds: [1059] }], { as: "me" });
    await lab.request(RELAY, [{ kinds: [1059] }]);
    expect(lab.log.map((a) => [a.op, a.as, a.outcome])).toEqual([
      ["AUTH", "me", "answered"],
      ["REQ", "me", "answered"],
      ["REQ", "none", "refused"],
    ]);
  });
});

describe("RelayLab, where a relay misbehaves", () => {
  it("doesn't sign a refused challenge again", async () => {
    const { lab, signAsMe } = labWith(inboxRelay(RELAY, { refuseAuth: true }));
    const read = await lab.request(RELAY, [{ kinds: [1059] }], { as: "me" });
    expect(read.ended).toBe("closed");
    expect(read.auth).toMatchObject({ challenged: true, accepted: false });
    expect(signAsMe).toHaveBeenCalledOnce();
    expect(lab.log.filter((a) => a.op === "AUTH")).toHaveLength(1);
  });

  it("says a socket closed, at once, where it closed before it was asked", async () => {
    const { lab } = labWith(inboxRelay(RELAY, { closeOnOpen: true }));
    const started = Date.now();
    const read = await lab.request(RELAY, [{ kinds: [1] }], { as: "test:bob", waitMs: 10_000 });
    expect(read.ended).toBe("error");
    expect(read.message).toMatch(/closed/);
    const sent = await lab.publish(RELAY, lab.sign({ kind: 1 }, "test:bob"), { waitMs: 10_000 });
    expect(sent).toMatchObject({ accepted: false, message: expect.stringMatching(/closed/) });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("counts events past the cap as dropped, without checking them", async () => {
    const sk = generateSecretKey();
    const good = Array.from({ length: 200 }, (_, i) =>
      finalizeEvent({ kind: 1, content: `n${i}`, tags: [], created_at: 1_700_000_000 + i }, sk),
    );
    const bad = Array.from({ length: 5 }, (_, i) => ({ ...good[i], content: "forged" }));
    const { lab } = labWith(inboxRelay(RELAY, { extra: [...good, ...bad] }));
    const read = await lab.request(RELAY, [{ kinds: [1] }]);
    expect(read.events).toHaveLength(200);
    expect(read).toMatchObject({ dropped: 5, invalid: 0 });
  });

  it("tells a wrap whose seal another key signed from one its author sealed", () => {
    const { lab } = labWith();
    const bob = lab.testKey("bob").pubkey;
    const alice = generateSecretKey();
    const mallory = generateSecretKey();
    // Mallory seals a rumor that says it is Alice's.
    const rumor = createRumor({ kind: 14, content: "it's alice", tags: [["p", bob]] }, alice);
    const forged = createWrap(createSeal(rumor, mallory, bob), bob);
    const opened = lab.openWrap(forged);
    expect(opened && "rumor" in opened && opened).toMatchObject({
      sealedBy: getPublicKey(mallory),
      sealValid: true,
      rumorIdValid: true,
      rumor: { pubkey: getPublicKey(alice) },
    });

    const honest = lab.openWrap(lab.wrap({ kind: 14, content: "hi" }, "test:alice", "test:bob").wrap);
    expect(honest && "rumor" in honest && honest.sealedBy).toBe(lab.testKey("alice").pubkey);
    expect(honest && "rumor" in honest && honest.rumor.pubkey).toBe(lab.testKey("alice").pubkey);
  });
});

describe("labRelayUrl", () => {
  it("takes wss:// and a bare host, and nothing else", () => {
    expect(labRelayUrl("wss://nos.lol")).toBe("wss://nos.lol/");
    expect(labRelayUrl("relay.damus.io")).toBe("wss://relay.damus.io/");
    expect(() => labRelayUrl("https://nos.lol")).toThrow(LabRefusal);
    expect(() => labRelayUrl("ws://relay.example.com")).toThrow(/isn't encrypted/);
    expect(() => labRelayUrl("wss://user:pw@relay.example.com")).toThrow(LabRefusal);
    expect(labRelayUrl("ws://localhost:7777")).toBe("ws://localhost:7777/");
  });
});
