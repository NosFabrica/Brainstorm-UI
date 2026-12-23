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
import { __resetTrustSignals } from "@/services/trustSignals";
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
    __resetTrustSignals();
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
    await testSending(ME);
    expect(relays).toHaveBeenLastCalledWith(expect.objectContaining({ send: true }));
    const after = await checkAccount(ME);
    expect(after.testedAt).toBeDefined();
    expect(after.checks.find((c) => c.id === "relay:a")).toMatchObject({ level: "fix" });
  });

  it("is only of whoever is signed in", async () => {
    await expect(testSending("b".repeat(64))).rejects.toThrow();
  });
});
