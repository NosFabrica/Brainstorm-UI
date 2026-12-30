import { beforeEach, describe, expect, it, vi } from "vitest";

import { lookUpReadToken } from "@/lib/readToken";
import { signerIsUnreachable } from "./signer-reach";

const VESPA = "wss://scores.example";

beforeEach(() => {
  vi.mocked(lookUpReadToken).mockImplementation(async (relay) => relay === VESPA);
});

describe("a pairing that can no longer reach its signer", () => {
  it("is one held only on relays that take the read token", async () => {
    expect(await signerIsUnreachable([VESPA])).toBe(true);
  });

  it("is not one with any other relay in it: the signer moved, or pasted its own link", async () => {
    expect(await signerIsUnreachable([VESPA, "wss://relay.nip46.com"])).toBe(false);
    expect(await signerIsUnreachable(["wss://relay.primal.net"])).toBe(false);
  });

  it("is not one with no relays to judge by", async () => {
    expect(await signerIsUnreachable([])).toBe(false);
  });
});
