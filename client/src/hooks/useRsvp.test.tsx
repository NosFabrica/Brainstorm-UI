// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { askOnce, isDue } from "@/lib/askOnce";
import { rsvpAskKey, rsvpPageAskKey } from "./useEventRsvps";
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
const address = `31923:${"a".repeat(64)}:meetup`;

it.each([
  ["cards", rsvpAskKey(address)],
  ["page", rsvpPageAskKey(address)],
])("lets go of who is going (the %s's) once the reader answers, so the next look counts them", async (_of, key) => {
  await askOnce(key, { minMs: 60_000 }, async () => new Map([["x", 1]]));
  const { result } = renderHook(() => useRsvp(event));
  publish.mockResolvedValueOnce({ success: false });
  await act(() => result.current.say("accepted"));
  expect(isDue(key)).toBe(false);
  publish.mockResolvedValueOnce({ success: true, mine: { status: "accepted" } });
  await act(() => result.current.say("accepted"));
  expect(isDue(key)).toBe(true);
});
