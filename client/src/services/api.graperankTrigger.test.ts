/** `triggerGrapeRank` refusals carry their status, so callers can tell 409/403/429 apart. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { stubAccount } from "@/test/accountStub";

const active = vi.hoisted(() => ({ account: undefined as unknown }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => active.account }));

import { ApiError, apiClient } from "@/services/api";

function answer(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({ ok: false, status, json: async () => body, text: async () => JSON.stringify(body) }),
  );
}

describe("apiClient.triggerGrapeRank refusals", () => {
  beforeEach(() => {
    active.account = stubAccount("test-token");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("409 FOLLOWS_NOT_READY carries status and code", async () => {
    answer(409, { code: "FOLLOWS_NOT_READY", message: "follows not ready" });
    await expect(apiClient.triggerGrapeRank()).rejects.toMatchObject({ status: 409, code: "FOLLOWS_NOT_READY" });
  });

  it("409 in the detail envelope carries the code and a readable message", async () => {
    answer(409, { detail: { code: "FOLLOWS_NOT_READY", message: "Follows not ingested yet" } });
    const err = await apiClient.triggerGrapeRank().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: "FOLLOWS_NOT_READY" });
    expect((err as Error).message).not.toContain("[object Object]");
  });

  it("403 too recent carries status 403", async () => {
    answer(403, { detail: "The last triggered Graperank was too recent" });
    await expect(apiClient.triggerGrapeRank()).rejects.toMatchObject({ status: 403 });
  });

  it("429 carries status 429", async () => {
    answer(429, { detail: "Too many requests" });
    await expect(apiClient.triggerGrapeRank()).rejects.toMatchObject({ status: 429 });
  });

  it("a manual-quota 429 carries the server's message, reset time included", async () => {
    const detail =
      "Manual recalculation quota reached for tier 'Free': 3 per 7 days. Resets at 2026-12-09T12:00:00+00:00.";
    answer(429, { detail });
    await expect(apiClient.triggerGrapeRank()).rejects.toMatchObject({ status: 429, message: detail });
  });
});
