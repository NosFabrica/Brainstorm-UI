/** A photo sent to the server that checks it, and to no other. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ server: "https://photos.test" as string | null, signed: vi.fn(), fetch: vi.fn() }));
vi.mock("@/config/featureFlags", () => ({
  get PHOTO_SERVER() {
    return h.server;
  },
}));
vi.mock("@/services/blossom", () => ({ sha256Hex: async () => "aa", uploadAuth: h.signed }));
vi.mock("@/accounts/signing", () => ({ signingFailure: () => ({ success: false, error: "Signing was declined." }) }));

import { sendPhoto, wontOpen } from "./photos";

const photo = { blob: new Blob(["x"], { type: "image/jpeg" }), size: { w: 2048, h: 1365 } };
beforeEach(() => {
  h.server = "https://photos.test";
  h.signed.mockReset().mockResolvedValue("Nostr abc");
  h.fetch.mockReset();
  vi.stubGlobal("fetch", h.fetch);
});

describe("sending a photo", () => {
  it("goes to the checking server, signed for it alone, and says what is to be published of it", async () => {
    h.fetch.mockResolvedValue(Response.json({ url: "https://photos.test/aa.jpg" }));
    expect(await sendPhoto(photo)).toEqual({
      url: "https://photos.test/aa.jpg",
      tag: ["imeta", "url https://photos.test/aa.jpg", "m image/jpeg", "dim 2048x1365", "x aa"],
    });
    expect(h.signed).toHaveBeenCalledWith("aa", "Upload a photo", ["https://photos.test"]);
    expect(h.fetch.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ["https://photos.test/upload", "PUT"],
    ]);
  });
  it("is never sent anywhere while no server checks them", async () => {
    h.server = null;
    await expect(sendPhoto(photo)).rejects.toThrow("You can't add photos yet.");
    expect(h.signed).not.toHaveBeenCalled();
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it("says why where it wasn't taken, and tries nowhere else", async () => {
    h.fetch.mockResolvedValue(new Response("", { status: 403, headers: { "X-Reason": "Not allowed" } }));
    await expect(sendPhoto(photo)).rejects.toThrow("This photo wasn't accepted: Not allowed");
    h.fetch.mockResolvedValue(new Response("", { status: 500 }));
    await expect(sendPhoto(photo)).rejects.toThrow("The photo server isn't working right now. Try again shortly.");
    h.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(sendPhoto(photo)).rejects.toThrow("Couldn't reach the photo server. Try again.");
    h.fetch.mockResolvedValue(Response.json({ url: "javascript:alert(1)" }));
    await expect(sendPhoto(photo)).rejects.toThrow("The photo server isn't working right now. Try again shortly.");
    expect(h.fetch).toHaveBeenCalledTimes(4);
  });
  it("says so where the signer turned it down", async () => {
    h.signed.mockRejectedValue(new Error("no"));
    await expect(sendPhoto(photo)).rejects.toThrow("Signing was declined.");
  });
});

it("turns down what isn't a still photo before opening it", () => {
  expect(wontOpen({ type: "image/jpeg", size: 9 })).toBeNull();
  expect(wontOpen({ type: "", size: 9 })).toBeNull();
  expect(wontOpen({ type: "image/gif", size: 9 })).toBe("Moving pictures can't be added yet.");
  expect(wontOpen({ type: "image/svg+xml", size: 9 })).toBe("That isn't a photo.");
  expect(wontOpen({ type: "video/mp4", size: 9 })).toBe("That isn't a photo.");
  expect(wontOpen({ type: "image/jpeg", size: 60_000_000 })).toBe("That photo is over 50 MB.");
});
