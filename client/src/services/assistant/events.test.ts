/** Signing an event the chat proposed: only what the card showed, only as who it was proposed to, and once. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { heldEvent, type HeldEvent } from "@/lib/assistant/events/propose";

const h = vi.hoisted(() => ({ account: vi.fn(), signAs: vi.fn(), publish: vi.fn(), probe: vi.fn(), del: vi.fn() }));
vi.mock("@/accounts/signing", () => ({
  activeAccount: h.account,
  signAs: h.signAs,
  signingFailure: (e: Error) => (e.message === "closed" ? { success: false, cancelled: true } : { success: false, error: e.message }), // prettier-ignore
}));
vi.mock("@/services/nostr", () => ({ publishToRelays: h.publish }));
vi.mock("@/services/notes", () => ({ deletePosts: h.del }));
vi.mock("@/lib/relayRouting", () => ({ outboxRelays: vi.fn(async () => ["wss://own.test/"]) }));
vi.mock("@/lib/replaceableDraft", async (original) => ({
  ...(await original<typeof import("@/lib/replaceableDraft")>()),
  probeReplaceable: h.probe,
}));
import { eventStore } from "@/lib/eventStore";
import { deleteEvent, eventsOn, signEvent } from "./events";

const me = "a".repeat(64);
const version = (id: string, created_at = 100) => ({ id, created_at, pubkey: me, kind: 0, tags: [], content: "{}" });
const status = heldEvent({ id: "e1", kind: 1, content: "hi", tags: [["t", "x"]], relays: ["wss://extra.test/"] });
const profile = heldEvent({ id: "e2", kind: 0, content: '{"name":"a"}', tags: [], relays: [], was: { id: "v1", created_at: 100, content: "{}", added: [], removed: [] } }); // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  h.account.mockReturnValue({ pubkey: me });
  h.signAs.mockImplementation(async (_a, t) => ({ ...t, id: "signed", pubkey: me, sig: "s" }));
  h.publish.mockResolvedValue({ success: true });
  h.probe.mockResolvedValue({ event: version("v1"), provenAbsent: false });
});

describe("signEvent", () => {
  it("signs what the card showed, and sends it to the relays named too", async () => {
    const after = await signEvent(status, me);
    expect(h.signAs.mock.calls[0][1]).toMatchObject({ kind: 1, content: "hi", tags: [["t", "x"]] });
    expect(h.publish).toHaveBeenCalledWith(expect.objectContaining({ id: "signed" }), ["wss://extra.test/"], expect.anything()); // prettier-ignore
    expect(after).toMatchObject({ state: "done", signed: { id: "signed" } });
    expect(h.probe).not.toHaveBeenCalled();
  });

  it("signs nothing for another account, or of a kind never signed here", async () => {
    h.account.mockReturnValue({ pubkey: "b".repeat(64) });
    expect((await signEvent(status, me)).state).toBe("failed");
    h.account.mockReturnValue({ pubkey: me });
    // Read back from the browser's storage, where anything may have been put.
    expect((await signEvent({ ...status, kind: 27235 }, me)).state).toBe("failed");
    expect(h.signAs).not.toHaveBeenCalled();
  });

  it("replaces only the version the card was made from", async () => {
    h.probe.mockResolvedValueOnce({ event: version("v2"), provenAbsent: false });
    expect(await signEvent(profile, me)).toMatchObject({
      state: "failed",
      error: expect.stringMatching(/has changed/),
    });
    h.probe.mockResolvedValueOnce({ event: undefined, provenAbsent: false });
    expect(await signEvent(profile, me)).toMatchObject({
      state: "failed",
      error: expect.stringMatching(/couldn't be read/),
    });
    // First of its kind when it was proposed, and one is there now.
    expect((await signEvent({ ...profile, was: undefined }, me)).state).toBe("failed");
    expect(h.signAs).not.toHaveBeenCalled();

    const far = Math.floor(Date.now() / 1000) + 1000;
    h.probe.mockResolvedValueOnce({ event: version("v1", far), provenAbsent: false });
    expect((await signEvent(profile, me)).state).toBe("done");
    expect(h.signAs.mock.calls[0][1].created_at).toBe(far + 1);
  });

  it("sends the same signed one again where no relay said", async () => {
    h.publish.mockResolvedValueOnce({ success: false, unanswered: true });
    const unsure = await signEvent(status, me);
    expect(unsure.state).toBe("unsure");
    expect((await signEvent(unsure, me)).state).toBe("done");
    expect(h.signAs).toHaveBeenCalledTimes(1);
  });

  it("never makes a second one of one that may be out, where relays then refuse it", async () => {
    h.publish.mockResolvedValueOnce({ success: false, unanswered: true });
    const unsure = await signEvent(status, me);
    h.publish.mockResolvedValueOnce({ success: false, error: "blocked" });
    const again = await signEvent(unsure, me);
    expect(again).toMatchObject({ state: "unsure", error: expect.stringContaining("blocked") });
    await signEvent(again, me);
    expect(h.signAs).toHaveBeenCalledTimes(1);
  });

  it("leaves it waiting where they closed the prompt", async () => {
    h.signAs.mockRejectedValueOnce(new Error("closed"));
    expect(await signEvent(status, me)).toBe(status);
    expect(h.publish).not.toHaveBeenCalled();
  });
});

it("asks relays to delete what was published, and says so where none took it", async () => {
  const done: HeldEvent = { ...status, state: "done", signed: { id: "signed" } as NostrEvent };
  expect((await deleteEvent(done, me)).state).toBe("undone");
  h.del.mockRejectedValueOnce(new Error("No relay took it."));
  expect(await deleteEvent(done, me)).toMatchObject({ state: "done", error: "No relay took it." });
});

it("knows the person by the profile the app holds", () => {
  const profile: NostrEvent = { ...version("p1"), sig: "s" };
  const held = vi.spyOn(eventStore, "getReplaceable").mockReturnValue(profile as never);
  expect(eventsOn(me, {} as never, () => undefined).who?.profile).toBe(profile);
  expect(held).toHaveBeenCalledWith(0, me);
  held.mockRestore();
});

it("asks Brainstorm's relay first, then the author's own", async () => {
  const bench = eventsOn(me, {} as never, () => undefined);
  const relays = await bench.read.from([me]);
  expect(relays[0]).toContain("search.brainstorm.world");
  expect(relays[1]).toBe("wss://own.test/");
  expect(relays.length).toBeLessThanOrEqual(6);
});
