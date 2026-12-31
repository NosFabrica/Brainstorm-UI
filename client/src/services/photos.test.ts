/** A photo made ready, and what is published of it once it is sent. */
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ send: vi.fn(async () => "https://photos.test/aa.jpg") }));
vi.mock("@/services/fileServer", () => ({
  leaveToSend: async () => ({ leave: "Nostr abc", hashes: ["aa"] }),
  sendFile: h.send,
}));

import { sendPhoto, wontOpen } from "./photos";

it("says what is to be published of a photo it sent", async () => {
  const blob = new Blob(["x"], { type: "image/jpeg" });
  expect(await sendPhoto({ blob, size: { w: 2048, h: 1365 } })).toEqual({
    url: "https://photos.test/aa.jpg",
    tag: ["imeta", "url https://photos.test/aa.jpg", "m image/jpeg", "dim 2048x1365", "x aa"],
  });
  expect(h.send).toHaveBeenCalledWith(blob, { leave: "Nostr abc", what: "photo" });
});

it("turns down what isn't a still photo before opening it", () => {
  expect(wontOpen({ type: "image/jpeg", size: 9 })).toBeNull();
  expect(wontOpen({ type: "", size: 9 })).toBeNull();
  expect(wontOpen({ type: "image/gif", size: 9 })).toBe("Moving pictures can't be added yet.");
  expect(wontOpen({ type: "image/svg+xml", size: 9 })).toBe("That isn't a photo.");
  expect(wontOpen({ type: "video/mp4", size: 9 })).toBe("That isn't a photo.");
  expect(wontOpen({ type: "image/jpeg", size: 60_000_000 })).toBe("That photo is over 50 MB.");
});
