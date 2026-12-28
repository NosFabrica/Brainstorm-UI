/**
 * The chat working with relays itself (lib/assistant/relays/tools on services/assistant/relayLab): offered only
 * with a bench, run in the order asked, never signing as the person but to authenticate, and with
 * room to finish a check — its last step a report, not a stop mid-way.
 */
import { describe, expect, it, vi } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import {
  assistantTurn,
  type TurnDeps,
  type AgentMessage,
  type Model,
  type ModelReply,
  type ModelRequest,
} from "@/lib/assistant";
import { relayOutputShort } from "@/lib/assistant/relays/tools";
import { RelayLab } from "@/services/assistant/relayLab";
import { inboxRelay } from "@/test/fakeInboxRelay";

function scripted(...replies: ModelReply[]): Model & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  const model = async (request: ModelRequest) => {
    asked.push(structuredClone(request));
    const reply = replies[asked.length - 1];
    if (!reply) throw new Error("The script ran out of replies.");
    return reply;
  };
  return Object.assign(model, { asked });
}
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (...made: [name: string, input: unknown][]): ModelReply => ({
  text: null,
  toolCalls: made.map(([name, input], i) => ({ id: `call-${Math.random()}-${i}`, name, input })),
});

const RELAY = "wss://inbox.example.com/";

function bench(relay = inboxRelay(RELAY)) {
  const mine = generateSecretKey();
  const lab = new RelayLab({
    me: getPublicKey(mine),
    keys: new Map(),
    socket: relay.open,
    signAsMe: async (t) => finalizeEvent(t, mine),
    ownRelays: async () => [RELAY],
    fetch: vi.fn(async () => new Response("# NIP-17\n\nPrivate Direct Messages", { status: 200 })) as typeof fetch,
  });
  return { lab, relay };
}

const deps = (model: Model, over: Partial<TurnDeps<{ tags: string[][] }>> = {}): TurnDeps<{ tags: string[][] }> => ({
  model,
  lists: [],
  tail: () => "t1",
  ...over,
});

const outputs = (messages: AgentMessage[]) =>
  messages.flatMap((m) => (m.role === "tool" ? [m.output as Record<string, unknown>] : []));

describe("relays in the chat", () => {
  it("offers one tool for relays until it's asked for, then the relay tools, and says who the person is", async () => {
    const { lab } = bench();
    const model = scripted(calls(["work_with_relays", {}]), says("Ready."));
    const turn = await assistantTurn([], "check my inbox relay", deps(model, { relays: lab }));
    const named = (i: number) =>
      model.asked[i].tools.map((t) => t.name).filter((n) => !n.endsWith("_instructions") && n !== "read_instruction");
    expect(named(0)).toEqual(["work_with_relays"]);
    expect(model.asked[0].system).not.toContain(lab.me);
    expect(named(1)).toEqual(["read_nip", "relay_info", "test_key", "relay_request", "relay_publish"]);
    expect(model.asked[1].system).toContain(`The person's pubkey is ${lab.me}`);
    expect(model.asked[1].system).toContain("design test cases as a client developer would");

    // And in the conversation's later turns, from their first call.
    const later = scripted(says("Hi."));
    await assistantTurn(turn.messages, "and my outbox?", deps(later, { relays: lab }));
    expect(later.asked[0].tools.map((t) => t.name)).toContain("relay_request");

    const none = scripted(says("Hi."));
    await assistantTurn([], "hello", deps(none, { pages: true }));
    expect(none.asked[0].tools.map((t) => t.name)).toEqual(["open_page", "find_instructions", "read_instruction"]);
    expect(none.asked[0].system).not.toContain("relay_request");
  });

  it("checks an inbox relay end to end: a wrap in, refused to strangers, handed to its recipient", async () => {
    const { lab, relay } = bench();
    const model = scripted(
      calls(["read_nip", { nip: "17" }]),
      // Sent in one reply, run in the order asked: the read finds the wrap sent.
      calls(
        [
          "relay_publish",
          { relays: [RELAY], as: "test:alice", event: { kind: 14, content: "relay test" }, gift_wrap_for: "test:bob" },
        ],
        ["relay_request", { relays: [RELAY], filters: [{ kinds: [1059], "#p": ["test:bob"] }] }],
        ["relay_request", { relays: [RELAY], filters: [{ kinds: [1059], "#p": ["test:bob"] }], as: "test:carol" }],
        ["relay_request", { relays: [RELAY], filters: [{ kinds: [1059], "#p": ["test:bob"] }], as: "test:bob" }],
      ),
      says("Your inbox relay works."),
    );
    const turn = await assistantTurn([], "are my DM relays working?", deps(model, { relays: lab }));
    expect(turn.reply).toBe("Your inbox relay works.");
    const [nip, sent, anon, stranger, bob] = outputs(turn.messages);
    expect(nip).toMatchObject({ status: "read", nip: "17" });
    expect(sent).toMatchObject({
      status: "sent",
      event: { kind: 1059, gift_wrap: { for: "test:bob", sealed_by: "test:alice" } },
      relays: [{ relay: RELAY, accepted: true }],
    });
    expect(relay.stored).toHaveLength(1);
    expect(anon).toMatchObject({ relays: [{ ended: "closed", message: expect.stringMatching(/^auth-required/) }] });
    expect(stranger).toMatchObject({
      relays: [{ ended: "eose", received: 0, auth: { as: "test:carol", accepted: true } }],
    });
    expect(bob).toMatchObject({
      relays: [
        {
          ended: "eose",
          received: 1,
          events: [
            {
              kind: 1059,
              content: expect.stringMatching(/^\(encrypted/),
              tags: [["p", "test:bob"]],
              opened: {
                sealed_by: "test:alice",
                rumor: { kind: 14, content: "relay test" },
                seal_signature_valid: true,
                rumor_id_valid: true,
                seal_pubkey_matches_rumor: true,
              },
            },
          ],
        },
      ],
    });
    expect(lab.log.filter((a) => a.as === "me")).toEqual([]);
  });

  it("publishes only as a test key", async () => {
    const { lab, relay } = bench();
    const model = scripted(
      calls(["relay_publish", { relays: [RELAY], as: "me", event: { kind: 1, content: "hi" } }]),
      says("I can't."),
    );
    const turn = await assistantTurn([], "post as me", deps(model, { relays: lab }));
    expect(outputs(turn.messages)[0]).toMatchObject({ status: "problems", message: expect.stringMatching(/test key/) });
    expect(relay.sockets).toHaveLength(0);
  });

  it("puts the person and test keys in a filter by name, and gives a filter with no limit one", async () => {
    const { lab, relay } = bench();
    const model = scripted(
      calls(["relay_request", { relays: [RELAY], filters: [{ kinds: [1059], authors: ["test:bob"], "#p": ["me"] }] }]),
      says("Done."),
    );
    await assistantTurn([], "look", deps(model, { relays: lab }));
    const req = relay.sockets[0].sent.find((m) => m[0] === "REQ")!;
    expect(req[2]).toEqual({ kinds: [1059], authors: [lab.testKey("bob").pubkey], "#p": [lab.me], limit: 50 });
  });

  it("reports on its last step, where a check runs long, in place of stopping mid-way", async () => {
    const { lab } = bench();
    const again = calls(["test_key", { name: "alice" }]);
    // 6 steps, and 14 more with a bench: every one a call.
    const model = scripted(...Array.from({ length: 19 }, () => again), calls(["test_key", { name: "bob" }]));
    const turn = await assistantTurn([], "check everything", deps(model, { relays: lab }));
    expect(model.asked).toHaveLength(20);
    expect(model.asked.at(-1)!.system).toContain("This is your last step this turn: call no more tools.");
    expect(model.asked[0].system).not.toContain("last step");
    expect(turn.reply).toMatch(/ran out of steps/);
    expect(turn.messages.at(-1)).toMatchObject({ role: "assistant", toolCalls: [] });
  });

  it("gives a turn the steps of a check only once it starts on relays", async () => {
    const { lab } = bench();
    // A turn that never touches a relay stops where any turn does: 6 steps, here with no list.
    const looping = scripted(...Array.from({ length: 30 }, () => calls(["open_page", { page: "settings-profile" }])));
    await assistantTurn([], "go", deps(looping, { relays: lab, pages: true }));
    expect(looping.asked).toHaveLength(6);
    expect(looping.asked.at(-1)!.system).not.toContain("last step");
  });

  it("says a test key made now is new, and one named again is the same", async () => {
    const { lab } = bench();
    const model = scripted(calls(["test_key", { name: "bob" }], ["test_key", { name: "bob" }]), says("Ok."));
    const turn = await assistantTurn([], "keys", deps(model, { relays: lab }));
    const [first, again] = outputs(turn.messages);
    expect(first).toMatchObject({ name: "test:bob", made: "now" });
    expect(again).toMatchObject({ name: "test:bob", made: "earlier in this conversation", pubkey: first.pubkey });
  });

  it("dates a sent wrap, and says how to find it", async () => {
    const { lab } = bench();
    const model = scripted(
      calls(["relay_publish", { relays: [RELAY], as: "test:alice", event: { kind: 14 }, gift_wrap_for: "test:bob" }]),
      says("Sent."),
    );
    const turn = await assistantTurn([], "send", deps(model, { relays: lab }));
    const [sent] = outputs(turn.messages) as unknown as [
      { event: { created_at: number; gift_wrap: { dated: string } } },
    ];
    expect(sent.event.created_at).toBeLessThanOrEqual(Math.floor(Date.now() / 1000));
    expect(sent.event.gift_wrap.dated).toMatch(/never by since or until/);
  });

  it("carries earlier relay answers without their events or NIP text", async () => {
    const { lab } = bench();
    const first = scripted(calls(["read_nip", { nip: "17" }]), says("Read it."));
    const one = await assistantTurn([], "read nip 17", deps(first, { relays: lab }));
    const next = scripted(says("Still here."));
    await assistantTurn(one.messages, "and now?", deps(next, { relays: lab }));
    const carried = next.asked[0].messages.find((m) => m.role === "tool") as { output: Record<string, unknown> };
    expect(carried.output).toEqual({ status: "read", nip: "17", earlier: "Read earlier. Read it again for its text." });
  });
});

describe("relayOutputShort", () => {
  it("keeps how each relay answered, and which events, without them", () => {
    const short = relayOutputShort("relay_request", {
      status: "asked",
      relays: [
        { relay: RELAY, ended: "eose", received: 1, events: [{ id: "abc", kind: 1059, content: "x".repeat(500) }] },
      ],
    });
    expect(short).toEqual({
      status: "asked",
      earlier: "Asked earlier: the events are left out here. Ask again for them.",
      relays: [{ relay: RELAY, ended: "eose", received: 1, event_ids: ["1059:abc"] }],
    });
    expect(relayOutputShort("relay_request", short)).toBe(short);
  });
});
