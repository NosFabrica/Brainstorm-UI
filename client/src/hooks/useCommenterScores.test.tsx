// @vitest-environment jsdom
/** Who passes the verified line, in the Perspective the reader is in. */
import { beforeEach, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  perspective: "mywot",
  mine: vi.fn(),
  house: vi.fn(),
}));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/hooks/useCanSearchMywot", () => ({ useCanSearchMywot: () => ({ canUseMywot: true }) }));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => [h.perspective, () => {}] }));
vi.mock("@/services/api", () => ({ apiClient: { getMyTrustSignals: h.mine, getTrustSignals: h.house } }));

import { __resetReaderScores } from "@/services/readerScores";
import { DEFAULT_VERIFIED_LINE } from "@/services/trustThreshold";
import { useCommenterScores } from "./useCommenterScores";

const [GOOD, ZERO, UNRATED, MISSING, FLAGGED] = ["a", "b", "c", "d", "e"].map((c) => c.repeat(64));
const ALL = [GOOD, ZERO, UNRATED, MISSING, FLAGGED];
const says = (influence: number | null, flagged = false) => ({ influence, flagged });

beforeEach(() => {
  __resetReaderScores();
  h.perspective = "mywot";
  h.mine.mockReset().mockResolvedValue(
    new Map([
      [GOOD, says(0.5)],
      [ZERO, says(0)],
      [UNRATED, says(null)],
      [FLAGGED, says(0.5, true)],
    ]),
  );
  h.house.mockReset().mockResolvedValue(new Map([[ZERO, says(0.5)]]));
});

const read = (line = DEFAULT_VERIFIED_LINE) =>
  renderHook(() => {
    const { standing } = useCommenterScores(ALL);
    return ALL.map((pk) => standing(pk, line));
  });

it("puts a zero, no score and a flag all below the line, once the scores are in", async () => {
  const { result } = read();
  expect(new Set(result.current)).toEqual(new Set(["waiting"]));
  await waitFor(() => expect(result.current).toEqual(["passes", "below", "below", "below", "below"]));
  expect(h.house).not.toHaveBeenCalled();
});

it("goes by the other scores when the reader changes Perspective", async () => {
  const { result, rerender } = read();
  await waitFor(() => expect(result.current[0]).toBe("passes"));
  h.perspective = "nosfabrica";
  rerender();
  await waitFor(() => expect(result.current).toEqual(["below", "passes", "below", "below", "below"]));
});

it("holds nothing against people the server couldn't be asked about", async () => {
  h.mine.mockResolvedValue(null);
  const { result } = read();
  await waitFor(() => expect(new Set(result.current)).toEqual(new Set(["passes"])));
});

it("with no line, everyone passes without waiting", () => {
  expect(new Set(read(0).result.current)).toEqual(new Set(["passes"]));
});
