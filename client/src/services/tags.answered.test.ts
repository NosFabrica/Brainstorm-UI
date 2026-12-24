import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ events: [] as unknown[], answered: [] as string[] }));
vi.mock("@/lib/relayRequest", () => ({
  requestAllWithReach: async (asked: string[]) => ({ events: h.events, reach: { asked, answered: h.answered } }),
}));

import { fetchAnswered } from "./tags/answered";
import { cameBeforeCut } from "./tags/shared";

const HUB = "wss://hub.example";
const MINE = "wss://mine.example/";
const read = () => fetchAnswered({ kinds: [39999] }, [HUB, MINE], [HUB]);

beforeEach(() => {
  h.events = [];
  h.answered = [];
});

describe("fetchAnswered", () => {
  it("is none when the relay that must answer did", async () => {
    h.answered = ["wss://hub.example/"];
    expect(await read()).toEqual([]);
  });

  it("rejects when only another relay answered, or none did", async () => {
    await expect(read()).rejects.toThrow("No relay answered");
    h.answered = [MINE];
    await expect(read()).rejects.toThrow("No relay answered");
  });

  it("to the end: what came of a read cut short is on the error, and nothing less than an EOSE will do", async () => {
    const toTheEnd = () => fetchAnswered({ kinds: [39999] }, [HUB, MINE], [HUB], { toTheEnd: true });
    h.events = [{ id: "1", kind: 39999, tags: [], content: "x" }];
    h.answered = [MINE];
    const err = await toTheEnd().catch((e: unknown) => e);
    expect(cameBeforeCut(err)).toHaveLength(1);
    h.answered = [HUB + "/"];
    expect(await toTheEnd()).toHaveLength(1);
  });

  it("gives what came, whoever stayed silent", async () => {
    h.events = [{ id: "1", kind: 39999, tags: [], content: "x" }];
    expect(await read()).toHaveLength(1);
  });
});
