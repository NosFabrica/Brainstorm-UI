import { describe, expect, it, vi } from "vitest";
import { NIP_PART, nipFile, readNip } from "./nipText";

describe("nipFile", () => {
  it("names a NIP's file as the repository does", () => {
    expect(nipFile("17")).toBe("17.md");
    expect(nipFile("1")).toBe("01.md");
    expect(nipFile("NIP-42")).toBe("42.md");
    expect(nipFile("7d")).toBe("7D.md");
    expect(nipFile("index")).toBe("README.md");
    expect(nipFile("../secrets")).toBeNull();
    expect(nipFile("123")).toBeNull();
  });
});

describe("readNip", () => {
  it("reads a long NIP a part at a time, and asks the repository once", async () => {
    const text = "x".repeat(NIP_PART + 10);
    const fetcher = vi.fn(async () => new Response(text, { status: 200 }));
    const first = await readNip("44", 0, fetcher as typeof fetch);
    expect(first).toMatchObject({ nip: "44", moreFrom: NIP_PART, length: NIP_PART + 10 });
    const rest = await readNip("44", NIP_PART, fetcher as typeof fetch);
    expect(rest.text).toHaveLength(10);
    expect(rest.moreFrom).toBeUndefined();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher).toHaveBeenCalledWith("https://raw.githubusercontent.com/nostr-protocol/nips/master/44.md");
  });

  it("says there's no such NIP, and asks again after a failure", async () => {
    const missing = vi.fn(async () => new Response("", { status: 404 }));
    await expect(readNip("E1", 0, missing as typeof fetch)).rejects.toThrow(/There is no NIP E1/);
    await expect(readNip("E1", 0, missing as typeof fetch)).rejects.toThrow();
    expect(missing).toHaveBeenCalledTimes(2);
  });
});
