// @vitest-environment jsdom
/**
 * A person's notes, photos and the rest show as soon as one relay has some, but in two steps at
 * most: other asks key on these lists, and one that grew per arriving event would re-ask each time.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { NostrEvent } from "nostr-tools";
import { eventStore } from "@/lib/eventStore";
import { __resetAsks } from "@/lib/askOnce";

let onFirst: () => void;
let settle: (events: NostrEvent[]) => void;
vi.mock("@/services/nostr", () => ({
  fetchRecentByKinds: (_pk: string, _kinds: number[], _limit: number, opts: { onFirst: () => void }) => {
    onFirst = opts.onFirst;
    return new Promise((resolve) => (settle = resolve));
  },
}));

import { useRecentByKinds } from "./useRecentByKinds";

const realVerify = eventStore.verifyEvent;
beforeAll(() => {
  eventStore.verifyEvent = undefined;
});
afterAll(() => {
  eventStore.verifyEvent = realVerify;
});
beforeEach(() => __resetAsks());

let n = 0;
const PK = "a".repeat(64);
const note = (created_at: number) => {
  const id = (++n).toString(16).padStart(64, "0");
  return { id, kind: 1, pubkey: PK, created_at, content: "hi", sig: "s", tags: [] } as NostrEvent;
};
const add = (event: NostrEvent) => act(() => void eventStore.add(event));

it("shows the first answer, then the rest once every relay is done", async () => {
  // Two mounts, one ask: both see its first answer.
  const { result } = renderHook(() => [useRecentByKinds(PK, [1], 5), useRecentByKinds(PK, [1], 5)]);
  const shown = () => result.current.map((q) => q.events.map((e) => e.created_at));
  expect(result.current[0]).toMatchObject({ loading: true, settled: false });

  add(note(100));
  expect(shown()).toEqual([[], []]); // that relay isn't done

  act(() => onFirst());
  expect(shown()).toEqual([[100], [100]]);
  expect(result.current[0]).toMatchObject({ loading: false, settled: false });

  add(note(200));
  expect(shown()).toEqual([[100], [100]]);

  await act(async () => settle([]));
  expect(shown()).toEqual([
    [200, 100],
    [200, 100],
  ]);
  expect(result.current[0].settled).toBe(true);
});
