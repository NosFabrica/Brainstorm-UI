import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/trustReadLens");

import { clearReadLensCache, needsReadLens, takesReadLens, takesReadLensNow, withReadLens } from "./trustReadLens";

const LENSED = { supported_nips: [1, 11, 50], nip50: ["ext observer", "ext include:spam"] };
const FILTER = { kinds: [30382], authors: ["a"], "#d": ["b"] };

function answering(doc: unknown, ok = true) {
  return vi.fn(async (_url: string, _init?: RequestInit) => ({ ok, json: async () => doc }) as Response);
}

describe("the lens a scorer's relay is read through", () => {
  beforeEach(() => clearReadLensCache());
  afterEach(() => vi.unstubAllGlobals());

  it("is taken by a relay whose document names the extension", () => {
    expect(takesReadLens(LENSED)).toBe(true);
  });

  it("is not taken by a relay that only searches, or says nothing", () => {
    expect(takesReadLens({ supported_nips: [1, 50] })).toBe(false);
    expect(takesReadLens({ supported_nips: [1, 50], nip50: ["ext observer"] })).toBe(false);
    expect(takesReadLens({ supported_nips: [1, 11], nip50: ["ext include:spam"] })).toBe(false);
    expect(takesReadLens({ name: "strfry" })).toBe(false);
    expect(takesReadLens(null)).toBe(false);
  });

  it("joins the filter sent to a relay that takes it", async () => {
    vi.stubGlobal("fetch", answering(LENSED));
    expect(await withReadLens(FILTER, "wss://scores.example.test")).toEqual({ ...FILTER, search: "include:spam" });
  });

  it("leaves the filter alone for a relay that does not", async () => {
    vi.stubGlobal("fetch", answering({ name: "strfry", supported_nips: [1, 11, 42] }));
    expect(await withReadLens(FILTER, "wss://strfry.example.test")).toBe(FILTER);
  });

  it("leaves the filter alone when the document can't be read", async () => {
    vi.stubGlobal("fetch", answering(LENSED, false));
    expect(await withReadLens(FILTER, "wss://down.example.test")).toBe(FILTER);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    expect(await withReadLens(FILTER, "wss://offline.example.test")).toBe(FILTER);
    expect(await withReadLens(FILTER, "not a url")).toBe(FILTER);
  });

  it("leaves a filter that already searches as it is", async () => {
    const fetched = answering(LENSED);
    vi.stubGlobal("fetch", fetched);
    const searching = { ...FILTER, search: "observer:abc" };
    expect(await withReadLens(searching, "wss://scores.example.test")).toBe(searching);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("is known without a lookup only once the relay has answered that it takes it", async () => {
    vi.stubGlobal("fetch", answering(LENSED));
    expect(takesReadLensNow("wss://scores.example.test/")).toBe(false);
    await needsReadLens("wss://scores.example.test");
    expect(takesReadLensNow("wss://scores.example.test/")).toBe(true);
    vi.stubGlobal("fetch", answering({ name: "strfry" }));
    await needsReadLens("wss://strfry.example.test");
    expect(takesReadLensNow("wss://strfry.example.test")).toBe(false);
  });

  it("asks a relay for its document once", async () => {
    const fetched = answering(LENSED);
    vi.stubGlobal("fetch", fetched);
    await needsReadLens("wss://scores.example.test");
    await needsReadLens("wss://scores.example.test/");
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(fetched.mock.calls[0][0]).toBe("https://scores.example.test/");
  });
});
