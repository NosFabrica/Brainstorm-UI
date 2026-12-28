import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HealthCheck } from "@/lib/accountHealth";

const ME = "a".repeat(64);
const { probe, api, compromised, relays, servers } = vi.hoisted(() => ({
  probe: vi.fn(),
  api: { getGrapeRankResult: vi.fn(), getUserHistory: vi.fn(), getTrustSignals: vi.fn() },
  compromised: vi.fn(),
  relays: vi.fn(),
  servers: vi.fn(),
}));
vi.mock("@/accounts/signing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/accounts/signing")>()),
  activeAccount: () => ({ pubkey: "a".repeat(64), metadata: {} }),
}));
vi.mock("@/lib/replaceableDraft", () => ({ probeReplaceable: probe }));
vi.mock("@/services/api", () => ({ apiClient: api }));
vi.mock("@/services/compromised", () => ({ askCompromised: compromised }));
vi.mock("./healthRelays", () => ({ checkRelays: relays }));
vi.mock("./healthFiles", () => ({ checkServers: servers }));
import { checkAccount, forgetTested, testSending } from "./health";

const row = (level: HealthCheck["level"], over: Partial<HealthCheck> = {}): HealthCheck => ({
  id: "relay:a",
  area: "found",
  level,
  title: "a",
  detail: "",
  on: { list: "relays", url: "a" },
  ...over,
});

describe("reading the account", () => {
  beforeEach(() => {
    forgetTested();
    relays.mockResolvedValue({ rows: [], reached: true });
    servers.mockResolvedValue({ rows: [], reached: false });
    probe.mockResolvedValue({ event: undefined, provenAbsent: false });
    api.getGrapeRankResult.mockRejectedValue(new Error("down"));
    api.getUserHistory.mockRejectedValue(new Error("down"));
    api.getTrustSignals.mockResolvedValue(null);
    compromised.mockResolvedValue(undefined);
  });

  it("takes no failed read for an answer, good or bad", async () => {
    const { checks } = await checkAccount(ME);
    expect(checks.filter((c) => c.level !== "unknown").map((c) => c.id)).toEqual(["backup"]);
  });

  it("tells none there from none found", async () => {
    probe.mockResolvedValue({ event: undefined, provenAbsent: true });
    api.getTrustSignals.mockResolvedValue(new Map([[ME, { influence: 0.1, flagged: true }]]));
    const { checks } = await checkAccount(ME);
    const level = (id: string) => checks.find((c) => c.id === id)?.level;
    expect(level("profile")).toBe("fix");
    expect(level("list-relays")).toBe("fix");
    expect(level("provider")).toBe("fix");
    expect(checks[0]).toMatchObject({ id: "flagged", urgent: true });
  });

  it("sends only when asked to, and keeps what that found for the next look", async () => {
    relays.mockResolvedValue({ rows: [row("unknown", { untested: true })], reached: true });
    await checkAccount(ME);
    expect(relays).toHaveBeenLastCalledWith(expect.objectContaining({ send: false }));
    expect(servers).toHaveBeenLastCalledWith(expect.objectContaining({ send: false }));
    relays.mockResolvedValueOnce({ rows: [row("fix")], reached: true });
    await testSending(ME, ["relays"]);
    expect(relays).toHaveBeenLastCalledWith(expect.objectContaining({ send: true, sendInbox: false }));
    expect(servers).toHaveBeenLastCalledWith(expect.objectContaining({ send: false }));
    const after = await checkAccount(ME);
    expect(after.testedAt).toBeDefined();
    expect(after.checks.find((c) => c.id === "relay:a")).toMatchObject({ level: "fix" });
  });

  it("blames relays that are all down, and not the connection, where anything else answered", async () => {
    relays.mockResolvedValue({ rows: [row("fix")], reached: false });
    const relayRow = async () => (await checkAccount(ME)).checks.find((c) => c.id === "relay:a");
    expect(await relayRow()).toMatchObject({ level: "unknown" });
    compromised.mockResolvedValue(false);
    expect(await relayRow()).toMatchObject({ level: "fix", urgent: true });
  });

  it("weighs anew how urgent a tested relay is, with how the others are now", async () => {
    const two = (b: HealthCheck["level"]) => [
      row("unknown", { untested: true }),
      row(b, { id: "relay:b", on: { list: "relays", url: "b" } }),
    ];
    relays.mockResolvedValueOnce({ rows: [row("fix"), two("fix")[1]], reached: true });
    expect((await testSending(ME, ["relays"])).checks.filter((c) => c.urgent)).toHaveLength(2);
    relays.mockResolvedValueOnce({ rows: two("ok"), reached: true });
    expect((await checkAccount(ME)).checks.filter((c) => c.urgent)).toEqual([]);
  });

  it("asks anew whether they're flagged", async () => {
    const flag = (flagged: boolean) =>
      api.getTrustSignals.mockResolvedValue(new Map([[ME, { influence: 0.1, flagged }]]));
    const level = async () => (await checkAccount(ME)).checks.find((c) => c.id === "flagged")?.level;
    flag(true);
    expect(await level()).toBe("fix");
    flag(false);
    expect(await level()).toBe("ok");
  });

  it("starts on the relays without waiting for the scores, and runs one test at a time", async () => {
    let answer = (_: Error) => {};
    api.getUserHistory.mockReturnValue(new Promise((_, no) => (answer = no)));
    relays.mockClear();
    const first = testSending(ME, ["relays"]);
    await vi.waitFor(() => expect(relays).toHaveBeenCalledTimes(1));
    expect(testSending(ME, ["relays"])).toBe(first);
    answer(new Error("down"));
    await first;
    expect(relays).toHaveBeenCalledTimes(1);
  });

  it("is only of whoever is signed in", async () => {
    await expect(testSending("b".repeat(64), ["relays"])).rejects.toThrow();
  });
});
