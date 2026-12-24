/** Handing the server a follow list: scoring waits on it, so a server that never answers must not hold it for good. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stubAccount } from "@/test/accountStub";

const active = vi.hoisted(() => ({ account: undefined as unknown }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => active.account }));

import { apiClient } from "@/services/api";

beforeEach(() => {
  active.account = stubAccount("test-token");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("gives up on a silent server after fifteen seconds", async () => {
  const cut = new AbortController();
  const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(cut.signal);
  vi.stubGlobal(
    "fetch",
    (_url: string, { signal }: RequestInit) =>
      new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason as Error))),
  );
  const sent = apiClient.submitFollowList({ kind: 3 });
  expect(timeout).toHaveBeenCalledWith(15000);
  cut.abort(new Error("timed out"));
  await expect(sent).rejects.toThrow("timed out");
});
