// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubAccount } from "@/test/accountStub";

const active = vi.hoisted(() => ({ account: undefined as unknown }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => active.account }));

import { aiUsageApi as apiClient } from "@/services/api/aiUsage";

function mockFetchOnce(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const SUMMARY = { used_tokens: 12, limit_tokens: 100, window_seconds: 86400, resets_at: null, policy: "Free" };

describe("getAiUsage", () => {
  beforeEach(() => {
    active.account = stubAccount("test-token");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads the signed-in reader's usage out of the envelope", async () => {
    const fetchMock = mockFetchOnce({ code: 200, data: SUMMARY, message: "ok" });
    expect(await apiClient.getAiUsage()).toEqual(SUMMARY);
    expect(fetchMock.mock.calls[0][0]).toBe("http://test.invalid/user/aiUsage");
  });

  it("answers null when the server has no AI gateway (404)", async () => {
    mockFetchOnce({ detail: "Not Found" }, 404);
    expect(await apiClient.getAiUsage()).toBeNull();
  });

  it("throws on a 503, so an unreadable ledger never reads as no gateway", async () => {
    mockFetchOnce({ detail: "AI usage can't be read right now." }, 503);
    await expect(apiClient.getAiUsage()).rejects.toThrow("503");
  });
});
