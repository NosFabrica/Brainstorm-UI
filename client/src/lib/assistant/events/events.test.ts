/** The chat reading any event from relays, and proposing one of any kind: with evidence, and never signing. */
import { describe, expect, it, vi } from "vitest";
import { nip19, type NostrEvent } from "nostr-tools";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { assistantTurn, type AgentMessage, type Model, type ModelReply, type TurnDeps } from "@/lib/assistant";
import type { LabRead } from "@/services/assistant/relayLab";
import type { EventBench } from "./events";
import { cantSign } from "./kinds";
import { fieldsChanged, heldEvent, keepEvents, withEvents } from "./propose";
import { filtersOf, readEvents, readShort } from "./read";
import { whoTold } from "./who";

const key = generateSecretKey();
const me = getPublicKey(key);
const signed = (kind: number, over: Partial<NostrEvent> = {}) =>
  finalizeEvent({ kind, content: "", tags: [], created_at: 1_700_000_000, ...over }, key);
const A = "wss://a.test/";
const B = "wss://b.test/";
const SEARCH = "wss://search.brainstorm.world/";

const eose = (relay: string, events: NostrEvent[], over: Partial<LabRead> = {}): LabRead => ({
  relay, as: "none", ended: "eose", events, invalid: 0, dropped: 0, notices: [], ms: 1, ...over,
}); // prettier-ignore

function bench(answers: Record<string, LabRead | Error> = {}, newest: NostrEvent | null | Error = null) {
  const request = vi.fn(async (relay: string, _filters: Record<string, unknown>[], _opts?: unknown) => {
    const a = answers[relay] ?? eose(relay, []);
    if (a instanceof Error) throw a;
    return a;
  });
  const from = vi.fn(async (_authors: string[]) => Object.keys(answers));
  const events: EventBench = {
    me,
    read: { request: request as EventBench["read"]["request"], from },
    write: {
      newest: async () => {
        if (newest instanceof Error) throw newest;
        return newest;
      },
      relay: (url) => {
        if (!url.startsWith("wss://")) throw new Error(`${url} isn't a relay address`);
        return url;
      },
      held: () => undefined,
    },
  };
  return { events, request, from };
}

/** One tool call, run in a turn: what the model was told of it, and what the turn proposed. */
async function call(name: string, input: unknown, events: EventBench, said = "do it") {
  const replies: ModelReply[] = [
    { text: null, toolCalls: [{ id: "c", name, input }] },
    { text: "ok", toolCalls: [] },
  ];
  const asked: Parameters<Model>[0][] = [];
  const model: Model = async (r) => {
    asked.push(r);
    return replies[asked.length - 1];
  };
  const deps: TurnDeps<{ tags: string[][] }> = { model, lists: [], tail: () => "t1", events };
  const turn = await assistantTurn([], said, deps);
  const out = turn.messages.find((m): m is Extract<AgentMessage, { role: "tool" }> => m.role === "tool")!;
  return { out: out.output as Record<string, any>, proposals: turn.proposals, asked }; // eslint-disable-line @typescript-eslint/no-explicit-any
}
const read = (input: unknown, events: EventBench) => call("read_nostr_events", input, events);
const propose = (input: unknown, events: EventBench) => call("propose_nostr_event", input, events);

describe("reading events", () => {
  it("tells the person's profile, its date, where it is and that it is the newest", async () => {
    const old = signed(0, { content: '{"name":"old"}', created_at: 1_600_000_000 });
    const now = signed(0, { content: '{"name":"ana"}', created_at: 1_700_000_000 });
    const { events, request, from } = bench({
      [SEARCH]: eose(SEARCH, [now]),
      [A]: eose(A, [now]),
      [B]: eose(B, [old]),
    });
    const { out } = await read({ filters: [{ kinds: [0], authors: ["me"] }] }, events);
    expect(from).toHaveBeenCalledWith([me]);
    expect(out.status).toBe("read");
    expect(out.events).toMatchObject([
      { id: now.id, author: "me", date: "2023-11-14T22:13:20.000Z", on: ["search.brainstorm.world", "a.test"], newest_found: true }, // prettier-ignore
      { id: old.id, on: ["b.test"], replaced_by: now.id },
    ]);
    // Only Brainstorm's relay needs its token; nobody is signed in for a plain read.
    const asks = Object.fromEntries(request.mock.calls.map(([relay, [f]]) => [relay, f]));
    expect(asks[SEARCH]).toMatchObject({ search: "include:spam", authors: [me] });
    expect(asks[A]).not.toHaveProperty("search");
    expect(request.mock.calls.every(([, , o]) => (o as { as: string }).as === "none")).toBe(true);
  });

  it("tells none there from nobody answering, and a bad signature from both", async () => {
    const filters = [{ kinds: [0], authors: ["me"] }];
    const some = bench({ [A]: eose(A, [], { invalid: 1 }), [B]: new Error("that's 16 relays this turn") });
    const none = (await read({ filters }, some.events)).out;
    expect(none).toMatchObject({
      status: "none",
      relays: [
        { relay: "a.test", answered: true, sent_with_a_bad_id_or_signature: 1 },
        { relay: "b.test", answered: false, why: "that's 16 relays this turn" },
      ],
    });
    const silent = bench({ [A]: eose(A, [], { ended: "timeout" }) });
    expect((await read({ filters }, silent.events)).out.status).toBe("unanswered");
  });

  it("asks the relays named once each, signing in only where told to and only where a relay wants it", async () => {
    const shut = eose(A, [], { ended: "closed", message: "auth-required: who are you" });
    const { events, request, from } = bench({ [A]: shut });
    const input = { filters: [{ kinds: [1] }], relays: [A, "wss://A.test", B] };
    await read(input, events);
    expect(from).not.toHaveBeenCalled();
    expect(request.mock.calls.map(([r, , o]) => [r, (o as { as: string }).as])).toEqual([[A, "none"], [B, "none"]]); // prettier-ignore
    request.mockClear();
    await read({ ...input, sign_in: true }, events);
    expect(request.mock.calls.map(([r, , o]) => [r, (o as { as: string }).as])).toEqual([[A, "none"], [B, "none"], [A, "me"]]); // prettier-ignore
  });

  it("isn't held up by one relay that is down, unless that relay was named", async () => {
    vi.useFakeTimers();
    try {
      const mine = signed(0, { content: "{}" });
      const { events, request } = bench({ [SEARCH]: eose(SEARCH, [mine]), [A]: eose(A, [mine]), [B]: eose(B, []) });
      const answer = request.getMockImplementation()!;
      request.mockImplementation((r, f) => (r === B ? new Promise<LabRead>(() => {}) : answer(r, f)));
      const reading = readEvents({ filters: [{ kinds: [0], authors: ["me"] }] }, me, events.read);
      await vi.advanceTimersByTimeAsync(2_600);
      expect(await reading).toMatchObject({
        status: "read",
        relays: [{ answered: true }, { answered: true }, { relay: "b.test", answered: false }],
      });
      let done = false;
      void readEvents({ filters: [{ kinds: [0] }], relays: [A, B] }, me, events.read).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(5_000);
      expect(done).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the tags of many events, and one event's own, within what a model should read", async () => {
    const wide = (n: number) => signed(1, { created_at: 1_700_000_000 + n, tags: Array.from({ length: 300 }, (_, i) => [`x${i}`, ...Array(50).fill("v")]) }); // prettier-ignore
    const { events } = bench({
      [A]: eose(
        A,
        Array.from({ length: 20 }, (_, n) => wide(n)),
      ),
    });
    const { out } = await read({ filters: [{ kinds: [1] }] }, events);
    expect(out.events[0].tags).toHaveLength(15);
    expect(out.events[0].tags[0]).toHaveLength(8);
    expect(Object.keys(out.events[0].tag_counts)).toHaveLength(20);
  });

  it("says what it cut, counts the tags, and never hands over a message's ciphertext", async () => {
    const follows = signed(3, { tags: Array.from({ length: 280 }, (_, i) => ["p", String(i)]) });
    const dm = signed(4, { content: "secret?iv=x" });
    const long = signed(30023, { content: "x".repeat(20_000), tags: [["d", "a"]] });
    const { events } = bench({ [A]: eose(A, [follows, dm, long]) });
    const { out } = await read({ filters: [{ authors: ["me"] }] }, events);
    const by = Object.fromEntries((out.events as { kind: number }[]).map((e) => [e.kind, e])) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(by[3]).toMatchObject({ tags_cut_from: 280, tag_counts: { p: 280 } });
    expect(by[4].content).toMatch(/^\(encrypted/);
    expect(by[30023]).toMatchObject({ content_cut_from: 20_000 });
  });

  it("takes links and dates, and refuses what it can't ask for", () => {
    const naddr = nip19.naddrEncode({ kind: 30023, pubkey: me, identifier: "x", relays: [A] });
    expect(filtersOf({ ids: [naddr] }, me)).toEqual({
      filters: [{ kinds: [30023], authors: [me], "#d": ["x"], limit: 1 }],
      authors: [me],
      hints: [A],
    });
    expect(filtersOf({ authors: [nip19.npubEncode(me)], since: "2026-01-01", limit: 9999 }, me).filters).toEqual([
      { authors: [me], since: 1_767_225_600, limit: 200 },
    ]);
    const note = nip19.neventEncode({ id: "c".repeat(64) });
    expect(filtersOf({ "#e": [note], "#a": [naddr], "#t": ["trams"], since: 1_767_225_600_000 }, me).filters[0]).toMatchObject({ "#e": ["c".repeat(64)], "#a": [`30023:${me}:x`], "#t": ["trams"], since: 1_767_225_600 }); // prettier-ignore
    for (const bad of [{}, { limit: 5 }, { authors: ["ana"] }, { kinds: ["0"] }, { author: [me] }, { since: "soon" }])
      expect(() => filtersOf(bad, me)).toThrow();
  });

  it("carries an earlier answer without what the events say", () => {
    const e = { id: "1", kind: 0, author: "me", date: "d", on: ["a"], content: "long", tags: [] };
    expect(readShort({ status: "read", events: [e] })).toMatchObject({ events: [{ id: "1", kind: 0, author: "me", date: "d", on: ["a"] }] }); // prettier-ignore
    expect(JSON.stringify(readShort({ status: "read", events: [e] }))).not.toContain("long");
  });
});

describe("who the person is", () => {
  it("is told with the first call: their npub, name and profile, with no relay asked", async () => {
    const { events, request } = bench();
    const about = `Trams.\n\n${"x".repeat(900)}`;
    const profile = signed(0, { content: JSON.stringify({ name: "ana", display_name: "Ana T", about, nip05: "ana@x.y" }) }); // prettier-ignore
    let system = "";
    const model: Model = async (r) => ((system = r.system), { text: "You are Ana.", toolCalls: [] });
    await assistantTurn([], "who am I?", { model, lists: [], tail: () => "t", events: { ...events, who: { profile } } }); // prettier-ignore
    for (const said of [
      nip19.npubEncode(me),
      me,
      '"Ana T"',
      '"ana"',
      "ana@x.y",
      '"Trams. x',
      "2023-11-14T22:13:20.000Z",
    ])
      expect(system).toContain(said);
    expect(system).not.toContain("x".repeat(400));
    expect(request).not.toHaveBeenCalled();
  });

  it("is still told by npub and the name the app shows where no profile is held, or it can't be read", () => {
    expect(whoTold(me, { name: "Ana" })).toMatch(/"Ana"[\s\S]*npub1[\s\S]*isn't held/);
    expect(whoTold(me)).toContain(nip19.npubEncode(me));
    expect(whoTold(me, { profile: signed(0, { content: "not json" }) })).toContain(nip19.npubEncode(me));
    expect(whoTold(me, { profile: signed(0, { content: '{"name":5,"about":{"a":1}}' }) })).toContain("npub1");
  });
});

describe("proposing an event", () => {
  it("hands back one of any kind, unsigned", async () => {
    const { events } = bench();
    const { out, proposals } = await propose({ kind: 30315, d: "general", content: "on the tram" }, events);
    expect(out).toMatchObject({ status: "waiting", first_of_its_kind: true });
    expect(proposals).toEqual([
      { id: "event-t1", kind: 30315, content: "on the tram", tags: [["d", "general"]], relays: [] },
    ]);
    expect(proposals[0]).not.toHaveProperty("sig");
  });

  it("changes a profile by its fields, and keeps every other", async () => {
    const now = signed(0, { content: '{"name":"ana","lud16":"a@b.c","odd":{"x":1}}', tags: [["i", "github:ana"], ["client", "Other"]] }); // prettier-ignore
    const { events } = bench({}, now);
    const { proposals } = await propose({ kind: 0, content_fields: { name: "Ana", lud16: null } }, events);
    expect(JSON.parse(proposals[0].content)).toEqual({ name: "Ana", odd: { x: 1 } });
    expect(proposals[0].tags).toEqual([["i", "github:ana"]]);
    expect(proposals[0].was).toMatchObject({ id: now.id, added: [], removed: [] });
    expect(fieldsChanged(proposals[0])).toEqual([
      { field: "name", from: "ana", to: "Ana" },
      { field: "lud16", from: "a@b.c", to: undefined },
    ]);
  });

  it("shows a change of a value's type, and proposes nothing where only the spacing would change", async () => {
    const now = signed(0, { content: '{ "name": "ana",  "bot": "true" }' });
    const same = await propose({ kind: 0, content_fields: { name: "ana" } }, bench({}, now).events);
    expect(same.out.status).toBe("unchanged");
    const typed = await propose({ kind: 0, content: '{"name":"ana","bot":true}' }, bench({}, now).events);
    expect(fieldsChanged(typed.proposals[0])).toEqual([{ field: "bot", from: '"true"', to: "true" }]);
  });

  it("asks what to say before a note made up from a subject, whatever their profile says or it claims to replace", async () => {
    const words = "Trams glide quietly through sleepy streets carrying dreamers, bakers, nurses and poets towards another golden morning beside rivers"; // prettier-ignore
    const profile = signed(0, { content: JSON.stringify({ name: "ana", about: words }) });
    const { events } = bench();
    const input = { kind: 1, content: words, replaces: "event-made-up" };
    const { out, proposals } = await call("propose_nostr_event", input, { ...events, who: { profile } }, "a note on trams"); // prettier-ignore
    expect(out).toMatchObject({ status: "problems", message: expect.stringContaining("ask them") });
    expect(proposals).toEqual([]);
  });

  it("changes a list by what to add and take off, and says what goes where all of it is replaced", async () => {
    const now = signed(10002, { tags: [["r", A], ["r", B, "read"]] }); // prettier-ignore
    const edited = await propose({ kind: 10002, add_tags: [["r", SEARCH]], remove_tags: [["r", B]] }, bench({}, now).events); // prettier-ignore
    expect(edited.proposals[0].tags).toEqual([["r", A], ["r", SEARCH]]); // prettier-ignore
    expect(edited.out).toMatchObject({ adds: 1, takes_away: 1, taken_away: [["r", B, "read"]] });
    const whole = await propose({ kind: 10002, tags: [["r", SEARCH]] }, bench({}, now).events);
    expect(whole.out).toMatchObject({ takes_away: 2 });
    const same = await propose({ kind: 10002, tags: now.tags }, bench({}, now).events);
    expect(same.out.status).toBe("unchanged");
    expect(same.proposals).toEqual([]);
    const missed = await propose({ kind: 10002, remove_tags: [["r", "wss://no.test"]] }, bench({}, now).events);
    expect(missed.out.status).toBe("problems");
  });

  it("proposes nothing over a version it couldn't read, or that would lose a private part", async () => {
    const unread = await propose({ kind: 3, tags: [] }, bench({}, new Error("couldn't be read")).events);
    expect(unread.out).toMatchObject({ status: "problems", message: expect.stringContaining("couldn't be read") });
    const locked = signed(10000, { content: `${"Ab1+".repeat(40)}==` });
    const lost = await propose({ kind: 10000, content: "" }, bench({}, locked).events);
    expect(lost.out.message).toMatch(/private part/);
    // NIP-04, and a list of one: short, and lost all the same.
    const brief = signed(10000, { content: "c2hvcnQgY2lwaGVydGV4dA==?iv=AAAAAAAAAAAAAAAAAAAAAA==" });
    expect((await propose({ kind: 10000, content: "" }, bench({}, brief).events)).out.message).toMatch(/private part/);
    const kept = await propose({ kind: 10000, add_tags: [["p", me]] }, bench({}, locked).events);
    expect(kept.proposals[0].content).toBe(locked.content);
  });

  it("never proposes a login, a payment, a message, a vanish request or a Treasure Map", async () => {
    for (const kind of [22242, 27235, 24242, 23194, 24133, 9734, 9321, 4, 13, 1059, 62, 10040]) {
      expect(cantSign(kind), String(kind)).toBeTruthy();
      const { out, proposals } = await propose({ kind, content: "x" }, bench().events);
      expect(out.status, String(kind)).toBe("problems");
      expect(proposals).toEqual([]);
    }
    for (const kind of [0, 1, 3, 5, 7, 1111, 10002, 30023, 30315, 39999]) expect(cantSign(kind)).toBeNull();
  });

  it("refuses a relay it can't send to, and offers no proposing where that is off", async () => {
    const { out } = await propose({ kind: 7, content: "+", relays: ["http://x"] }, bench().events);
    expect(out.status).toBe("problems");
    const { write: _write, ...readOnly } = bench().events;
    const off = await propose({ kind: 7, content: "+" }, readOnly);
    expect(off.asked[0].tools.map((t) => t.name)).not.toContain("propose_nostr_event");
    expect(off.proposals).toEqual([]);
  });
});

describe("the events held", () => {
  const one = heldEvent({ id: "a", kind: 7, content: "+", tags: [], relays: [] });
  it("lets one put right take the place of the one waiting, never of one being signed", () => {
    const next = heldEvent({ ...one, id: "b", replaces: "a" });
    expect(withEvents([next])([one]).map((e) => e.id)).toEqual(["b"]);
    expect(withEvents([next], "a")([one]).map((e) => e.id)).toEqual(["a", "b"]);
    expect(withEvents([next])([{ ...one, state: "done" }]).map((e) => e.id)).toEqual(["a", "b"]);
  });
  it("keeps one that waits, or may be out, whole", () => {
    const long = { ...one, content: "x".repeat(5000), signed: signed(1, { content: "y".repeat(5000) }) };
    expect(keepEvents([long])[0]).toBe(long);
    const unsure = { ...long, state: "unsure" as const };
    expect(keepEvents([unsure])[0]).toBe(unsure);
    expect(keepEvents([{ ...long, state: "done" }])[0].content).toHaveLength(2000);
  });
});
