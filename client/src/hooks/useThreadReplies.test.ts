// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { finalizeEvent, generateSecretKey, type NostrEvent } from "nostr-tools";

const relay = vi.hoisted(() => ({ page: [] as unknown[], below: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/services/threadReplies", async (original) => ({
  ...(await original<typeof import("@/services/threadReplies")>()),
  askReplies: async () => relay.page,
  askBelow: relay.below,
}));

import { eventStore } from "@/lib/eventStore";
import { useThreadReplies } from "./useThreadReplies";

const key = generateSecretKey();
const PAGE = "e".repeat(64);
const says = (content: string, at: number, ...tags: string[][]): NostrEvent =>
  finalizeEvent({ kind: 1, created_at: 1_700_000_000 + at, content, tags }, key);

it("shows a reply published meanwhile, however deep, without looking the conversation up again", async () => {
  const one = says("one", 1, ["e", PAGE, "", "root"]);
  relay.page = [one];
  const relays: string[] = [];
  const { result } = renderHook(() => useThreadReplies(PAGE, undefined, "", relays));
  await waitFor(() => expect(result.current.settled).toBe(true));
  const said = () => result.current.replies.map((e) => e.content);
  const two = says("two", 2, ["e", PAGE, "", "root"]);
  // Names only the comment it answers.
  const three = says("three", 3, ["e", two.id, "", "root"]);
  act(() => void eventStore.add(three));
  act(() => void eventStore.add(two));
  await waitFor(() => expect(said()).toEqual(["one", "two", "three"]));
  expect(relay.below).toHaveBeenCalledTimes(1);
});
