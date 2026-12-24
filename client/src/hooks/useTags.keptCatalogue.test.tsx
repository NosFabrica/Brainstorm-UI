// @vitest-environment jsdom
/** The catalogue kept on the device: shown at once, replaced by the walk, one reader's only, gone with the Account. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import type { TagSummary } from "@/services/tags";

const ME = "a".repeat(64);
const THEM = "b".repeat(64);
const h = vi.hoisted(() => ({
  viewer: undefined as string | undefined,
  pov: "nosfabrica",
  relays: ["wss://hub.example"],
  whole: true,
  walks: [] as Array<{ viewer?: string; observer: string; land: (tags: unknown[]) => void; fail: () => void }>,
}));

vi.mock("@/services/tags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tags")>()),
  fetchTagIndex: (viewer: string | undefined, observer: string) =>
    new Promise((land, reject) => h.walks.push({ viewer, observer, land, fail: () => reject(new Error("out")) })),
  fetchPickerTags: async (_v: unknown, _o: unknown, index: () => Promise<TagSummary[]>) =>
    (await index()).map((t) => ({ ...t, band: "profile" })),
  isWholeCatalogue: () => h.whole,
}));
vi.mock("@/config/tagging", async (original) => ({
  ...(await original<typeof import("@/config/tagging")>()),
  tagRelays: () => h.relays,
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => (h.viewer ? { pubkey: h.viewer } : undefined),
}));
vi.mock("@/hooks/useActivePerspective", () => ({ useActivePerspective: () => [h.pov, () => {}] }));

import { queryClient } from "@/lib/queryClient";
import { __setKeptStore, KEPT_MAX_AGE_MS, type KeptStore } from "@/lib/keptCatalogue";
import { usePickerTags, useTagIndex } from "./useTags";

type Row = Parameters<KeptStore["put"]>[0];
const tag = (name: string): TagSummary => ({ key: `${THEM}|${name}`, authorPubkey: THEM, slug: name, name, people: 1, vouches: 1, sharesName: 1, unverified: false }); // prettier-ignore
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
const names = (data?: TagSummary[]) => data?.map((t) => t.name);

let rows: Map<string, Row>;
beforeEach(() => {
  rows = new Map();
  Object.assign(h, { viewer: undefined, pov: "nosfabrica", relays: ["wss://hub.example"], whole: true, walks: [] });
  __setKeptStore({
    get: async (id) => rows.get(id),
    put: async (row) => void rows.set(row.id, structuredClone(row)),
    clear: async () => rows.clear(),
  });
});
afterEach(() => {
  queryClient.clear();
  __setKeptStore(undefined);
});

/** Visit, let the walk land, and leave as a closed tab would: the memory goes, the device's copy stays. */
async function visit(...tags: TagSummary[]) {
  const page = renderHook(() => useTagIndex(), { wrapper });
  await waitFor(() => expect(h.walks).toHaveLength(1));
  await act(async () => h.walks[0].land(tags));
  await waitFor(() => expect(names(page.result.current.data)).toEqual(tags.map((t) => t.name)));
  page.unmount();
  closeTab();
}
function closeTab() {
  queryClient.getQueryCache().clear();
  h.walks = [];
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));

describe("the catalogue between visits", () => {
  it("shows the kept copy at once and the walk's answer when it lands", async () => {
    await visit(tag("chef"));
    const { result } = renderHook(() => useTagIndex(), { wrapper });
    await waitFor(() => expect(names(result.current.data)).toEqual(["chef"]));
    expect(result.current.isFetching).toBe(true);
    await act(async () => h.walks[0].land([tag("chef"), tag("farmer")]));
    await waitFor(() => expect(names(result.current.data)).toEqual(["chef", "farmer"]));
    expect([...rows.values()].map((r) => (r.data as TagSummary[]).length)).toEqual([2]);
  });

  it("belongs to one reader, one observer and one set of relays", async () => {
    h.viewer = ME;
    await visit(tag("chef"));
    for (const other of [
      { viewer: THEM },
      { viewer: undefined },
      { pov: "mywot" },
      { relays: ["wss://else.example"] },
    ]) {
      Object.assign(h, { viewer: ME, pov: "nosfabrica", relays: ["wss://hub.example"] }, other);
      const { result, unmount } = renderHook(() => useTagIndex(), { wrapper });
      await settle();
      expect(result.current.data).toBeUndefined();
      unmount();
      closeTab();
    }
  });

  it("goes when the Account does, and a walk begun before leaves nothing behind", async () => {
    h.viewer = ME;
    await visit(tag("chef"));
    const { unmount } = renderHook(() => useTagIndex(), { wrapper });
    await waitFor(() => expect(h.walks).toHaveLength(1));
    const [walk] = h.walks;
    unmount();
    queryClient.clear();
    walk.land([tag("chef"), tag("farmer")]);
    await settle();
    expect(rows.size).toBe(0);
  });

  it("is not shown from another shape, nor past a week", async () => {
    await visit(tag("chef"));
    const [row] = [...rows.values()];
    for (const spoiled of [{ shape: -1 }, { savedAt: Date.now() - KEPT_MAX_AGE_MS - 1 }]) {
      rows.set(row.id, { ...row, ...spoiled });
      const { result, unmount } = renderHook(() => useTagIndex(), { wrapper });
      await settle();
      expect(result.current.data).toBeUndefined();
      unmount();
      closeTab();
    }
  });

  it("stays, on screen and on the device, when the walk comes back short", async () => {
    await visit(tag("chef"), tag("farmer"));
    h.whole = false;
    const { result } = renderHook(() => useTagIndex(), { wrapper });
    await waitFor(() => expect(h.walks).toHaveLength(1));
    await act(async () => h.walks[0].land([tag("chef")]));
    await settle();
    expect(names(result.current.data)).toEqual(["chef", "farmer"]);
    expect([...rows.values()].map((r) => (r.data as TagSummary[]).length)).toEqual([2]);
  });

  it("the picker is banded from the page's catalogue, not from a walk of its own", async () => {
    renderHook(() => useTagIndex(), { wrapper });
    const { result } = renderHook(() => usePickerTags(), { wrapper });
    await settle();
    expect(h.walks).toHaveLength(1);
    await act(async () => h.walks[0].land([tag("chef")]));
    await waitFor(() => expect(names(result.current.data)).toEqual(["chef"]));
  });
});
