/**
 * Publishing to many relays without waiting on the slowest: answer once
 * enough have accepted, and stop counting on a relay that never answers.
 * Seen 2026-09-18: one silent relay kept the Update button spinning for the
 * relay library's full 30 seconds, long after the fast relays had it.
 */
import { describe, expect, it } from "vitest";
import { publishUntilEnough, type PublishOutcome } from "./publishQuorum";

const ok = (from: string): Promise<PublishOutcome> => Promise.resolve({ ok: true, from });
const refused = (from: string): Promise<PublishOutcome> => Promise.resolve({ ok: false, from, message: "blocked" });
const silent = (): Promise<PublishOutcome> => new Promise(() => {});

describe("publishUntilEnough", () => {
  it("answers once enough relays accept, without waiting on a silent one", async () => {
    const send = (r: string) => (r === "wss://slow" ? silent() : ok(r));

    const res = await publishUntilEnough(["wss://a", "wss://b", "wss://slow"], send, { need: 2, timeoutMs: 60_000 });

    expect(res.accepted).toEqual(["wss://a", "wss://b"]);
    expect(res.total).toBe(3);
  });

  it("stops counting on a relay that never answers once the cap passes", async () => {
    const send = (r: string) => (r === "wss://slow" ? silent() : ok(r));

    const res = await publishUntilEnough(["wss://a", "wss://slow"], send, { need: 2, timeoutMs: 20 });

    expect(res.accepted).toEqual(["wss://a"]);
    expect(res.failed).toEqual([{ ok: false, from: "wss://slow", message: "timed out" }]);
  });

  it("needs fewer as relays refuse for good, so a silent one isn't waited on for them", async () => {
    const send = (r: string): Promise<PublishOutcome> => {
      if (r === "wss://slow") return silent();
      if (r === "wss://profiles") return Promise.resolve({ ok: false, from: r, message: "blocked: kind not accepted" });
      if (r === "wss://members") return Promise.resolve({ ok: false, from: r, message: "restricted: members only" });
      return ok(r);
    };
    const relays = ["wss://a", "wss://b", "wss://slow", "wss://profiles", "wss://members"];
    // More than half of the relays that would take it: three of five, then two of three.
    const need = (refusing: number) => Math.floor((relays.length - refusing) / 2) + 1;

    const res = await publishUntilEnough(relays, send, { need, timeoutMs: 60_000 });

    expect(res.accepted).toEqual(["wss://a", "wss://b"]);
    expect(res.failed.map((f) => f.from)).toEqual(["wss://profiles", "wss://members"]);
  });

  it("reports nothing accepted when every relay refuses", async () => {
    const res = await publishUntilEnough(["wss://a", "wss://b"], refused, { need: 2, timeoutMs: 1000 });

    expect(res.accepted).toEqual([]);
    expect(res.failed.map((f) => f.from)).toEqual(["wss://a", "wss://b"]);
  });

  describe("with a later moment to give up", () => {
    const later = (ms: number, out: PublishOutcome) => new Promise<PublishOutcome>((r) => setTimeout(() => r(out), ms));
    const wait = { need: 2, timeoutMs: 20, giveUpMs: 5000 };

    it("waits past the cap for the first to accept, and calls that taken", async () => {
      const send = (r: string) => (r === "wss://slow" ? later(80, { ok: true, from: r }) : silent());

      const res = await publishUntilEnough(["wss://a", "wss://slow"], send, wait);

      expect(res.accepted).toEqual(["wss://slow"]);
    });

    it("still answers at the cap once one has accepted", async () => {
      const send = (r: string) => (r === "wss://a" ? ok(r) : silent());

      const res = await publishUntilEnough(["wss://a", "wss://slow"], send, wait);

      expect(res.accepted).toEqual(["wss://a"]);
    });

    it("ends as soon as every relay has said no", async () => {
      const send = (r: string) =>
        r === "wss://slow" ? later(60, { ok: false, from: r, message: "blocked: no" }) : refused(r);

      const res = await publishUntilEnough(["wss://a", "wss://slow"], send, wait);

      expect(res.failed.map((f) => f.message)).toEqual(["blocked", "blocked: no"]);
    });

    it("gives up on silence in the end", async () => {
      const res = await publishUntilEnough(["wss://a"], silent, { ...wait, giveUpMs: 60 });

      expect(res.failed).toEqual([{ ok: false, from: "wss://a", message: "timed out" }]);
    });
  });
});
