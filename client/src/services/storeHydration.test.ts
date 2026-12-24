// @vitest-environment jsdom
/** Opening the app signed in is all it takes for what was opened long ago to leave the device. */
import "fake-indexeddb/auto";
import { expect, it, vi } from "vitest";

vi.mock("@/accounts", async () => {
  const { BehaviorSubject } = await import("rxjs");
  const active = { pubkey: "a".repeat(64) };
  return { accountManager: { active, accounts: [], active$: new BehaviorSubject(active) } };
});
vi.mock("@/services/ownAccountWarmup", () => ({ warmOwnAccount: async () => undefined }));
vi.mock("@/lib/loaders", () => ({ loadReplaceable: async () => undefined }));

import { __resetEventCache, device } from "@/lib/eventCache";
import { startStoreHydration } from "./storeHydration";

it("drops rows past their age, with no page having asked for them", async () => {
  const pubkey = "b".repeat(64);
  const row = (d: string, days: number) => {
    const learned = Date.now() - days * 86_400_000;
    const event = { id: d, kind: 30023, pubkey, created_at: 1, tags: [["d", d]], content: "", sig: "" };
    // Looked at a moment ago, which is no reason to keep it.
    return { addr: `30023:${pubkey}:${d}`, pubkey, kind: 30023, event, at: Date.now(), learned };
  };
  const rows = [row("old", 31), row("young", 29)];
  await device()!.put(rows);
  startStoreHydration();
  await vi.waitFor(
    async () => expect((await device()!.get(rows.map((r) => r.addr))).map((r) => r.event.id)).toEqual(["young"]),
    { timeout: 5000 },
  );
  __resetEventCache();
});
