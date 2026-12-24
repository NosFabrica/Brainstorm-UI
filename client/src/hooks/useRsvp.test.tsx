// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { askOnce, isDue } from "@/lib/askOnce";
import { rsvpAskKey } from "./useEventRsvps";
import { useRsvp } from "./useRsvp";

const publish = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: "b".repeat(64) }) }));
vi.mock("@/services/search", () => ({ fetchEventRsvps: vi.fn() }));
vi.mock("@/services/rsvp", () => ({
  fetchMyRsvp: async () => null,
  publishRsvp: publish,
  withdrawRsvp: vi.fn(),
  rememberMyRsvp: vi.fn(),
}));

const event = { id: "e", kind: 31923, pubkey: "a".repeat(64), tags: [["d", "meetup"]] };
const key = rsvpAskKey(`31923:${"a".repeat(64)}:meetup`);

it("lets go of who is going once the reader answers, so the next look counts them", async () => {
  await askOnce(key, { minMs: 60_000 }, async () => new Map([["x", 1]]));
  const { result } = renderHook(() => useRsvp(event));
  publish.mockResolvedValueOnce({ success: false });
  await act(() => result.current.say("accepted"));
  expect(isDue(key)).toBe(false);
  publish.mockResolvedValueOnce({ success: true, mine: { status: "accepted" } });
  await act(() => result.current.say("accepted"));
  expect(isDue(key)).toBe(true);
});
