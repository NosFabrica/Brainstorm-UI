import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.unmock("@/lib/readToken");

import { clearRelayLimitsCache } from "./relayLimits";
import {
  clearReadTokenCache,
  documentNamesReadToken,
  expectReadToken,
  lookUpReadToken,
  readTokenFor,
  withReadToken,
} from "./readToken";

const TAKES = { supported_nips: [1, 11, 50], nip50: ["ext observer", "ext include:spam"] };
const FILTER = { kinds: [30382], authors: ["a"], "#d": ["b"] };

function answering(doc: unknown, ok = true) {
  return vi.fn(async (_url: string, _init?: RequestInit) => ({ ok, json: async () => doc }) as Response);
}

describe("the read token a relay like our search relay needs", () => {
  beforeEach(() => {
    clearReadTokenCache();
    clearRelayLimitsCache();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("is taken by a relay whose document names the extension", () => {
    expect(documentNamesReadToken(TAKES)).toBe(true);
  });

  it("is not taken by a relay that only searches, or says nothing", () => {
    expect(documentNamesReadToken({ supported_nips: [1, 50] })).toBe(false);
    expect(documentNamesReadToken({ supported_nips: [1, 50], nip50: ["ext observer"] })).toBe(false);
    expect(documentNamesReadToken({ supported_nips: [1, 11], nip50: ["ext include:spam"] })).toBe(false);
    expect(documentNamesReadToken({ name: "strfry" })).toBe(false);
    expect(documentNamesReadToken(null)).toBe(false);
  });

  it("joins the filter sent to a relay that takes it", async () => {
    vi.stubGlobal("fetch", answering(TAKES));
    expect(await withReadToken(FILTER, "wss://scores.example.test")).toEqual({ ...FILTER, search: "include:spam" });
  });

  it("leaves the filter alone for a relay that does not", async () => {
    vi.stubGlobal("fetch", answering({ name: "strfry", supported_nips: [1, 11, 42] }));
    expect(await withReadToken(FILTER, "wss://strfry.example.test")).toBe(FILTER);
  });

  it("leaves a filter that already searches as it is, unasked", async () => {
    const fetched = answering(TAKES);
    vi.stubGlobal("fetch", fetched);
    const searching = { ...FILTER, search: "observer:abc" };
    expect(await withReadToken(searching, "wss://scores.example.test")).toBe(searching);
    expect(fetched).not.toHaveBeenCalled();
  });

  it("asks a relay for its document once, however its address is spelled", async () => {
    const fetched = answering(TAKES);
    vi.stubGlobal("fetch", fetched);
    await lookUpReadToken("wss://scores.example.test");
    await lookUpReadToken("wss://SCORES.example.test:443/");
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(readTokenFor("wss://scores.example.test/")).toBe(true);
  });

  it("goes plain when the document can't be read, and asks again a minute later", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", answering(TAKES, false));
    expect(await withReadToken(FILTER, "wss://scores.example.test")).toBe(FILTER);
    vi.stubGlobal("fetch", answering(TAKES));
    expect(await withReadToken(FILTER, "wss://scores.example.test")).toBe(FILTER);
    vi.advanceTimersByTime(60_000);
    expect(await withReadToken(FILTER, "wss://scores.example.test")).toEqual({ ...FILTER, search: "include:spam" });
  });

  it("makes the pool wait only for a relay it was told to expect", async () => {
    vi.stubGlobal("fetch", answering(TAKES));
    expect(readTokenFor("wss://other.example.test")).toBe(false);
    expectReadToken("wss://scores.example.test");
    const waiting = readTokenFor("wss://scores.example.test/");
    expect(waiting).toBeInstanceOf(Promise);
    expect(await waiting).toBe(true);
    expect(readTokenFor("wss://scores.example.test")).toBe(true);
  });
});
