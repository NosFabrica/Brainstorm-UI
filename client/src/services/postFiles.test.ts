// @vitest-environment jsdom
/** A file made ready to be sent. What a browser has to open and draw is tried in one; here is what is never sent. */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/services/photos", () => ({
  makePhoto: async (file: File) => ({ blob: new Blob([file], { type: "image/jpeg" }), size: { w: 4, h: 3 } }),
}));

import { makeFile } from "./postFiles";

describe("a file made ready", () => {
  it("is a photo drawn afresh", async () => {
    const made = await makeFile(new File(["x"], "a.png", { type: "image/png" }), "photo");
    expect(made).toMatchObject({ kind: "photo", type: "image/jpeg", size: { w: 4, h: 3 } });
  });
  it("is nothing where a video or a sound can't be cleared of where it was made", async () => {
    await expect(makeFile(new File(["words"], "a.mp4", { type: "video/mp4" }), "video")).rejects.toThrow(
      "Brainstorm can't check that video for a hidden location, so it wasn't added. Try it as an MP4.",
    );
    await expect(makeFile(new File(["words"], "a.ogg", { type: "audio/ogg" }), "audio")).rejects.toThrow(
      "Brainstorm can't check that audio for a hidden location, so it wasn't added. Try it as an MP3 or M4A.",
    );
  });
});
