/** The photos, video or sound a post is made with: which go in what, and why one can't. */
import { describe, expect, it } from "vitest";
import { fileKindOf, filesIn, isShort, missing, takenIn, whyNotIn, type PostFile } from "./postFiles";

export const file = (kind: PostFile["kind"], n: number, more: Partial<PostFile> = {}): PostFile => ({
  kind,
  url: `https://files.test/${n}`,
  type: { photo: "image/jpeg", video: "video/mp4", audio: "audio/mp4" }[kind],
  hash: String(n).repeat(64).slice(0, 64),
  alt: "",
  ...more,
});
const photo = (n: number) => file("photo", n);
const named = (type: string, name = "a file", size = 10) => ({ type, name, size });

describe("what goes in what", () => {
  it("shows only the files that belong to what is being made, and keeps the rest", () => {
    const files = [photo(1), file("video", 2), photo(3)];
    expect(filesIn("post", files)).toEqual(files);
    expect(filesIn("photos", files)).toEqual([photo(1), photo(3)]);
    expect(filesIn("video", files)).toEqual([file("video", 2)]);
    expect(filesIn("audio", files)).toEqual([]);
  });

  it("adds a photo to the rest, and puts a video or a sound in the last one's place", () => {
    const files = [photo(1), file("video", 2)];
    expect(takenIn(files, photo(3))).toEqual([photo(1), file("video", 2), photo(3)]);
    expect(takenIn(files, file("audio", 4))).toEqual([photo(1), file("audio", 4)]);
    // The same one again is there already.
    expect(takenIn(files, photo(1))).toEqual(files);
  });

  it("knows a file by its type, or by its name where a phone says no type", () => {
    expect(fileKindOf(named("image/heic"))).toBe("photo");
    expect(fileKindOf(named("video/quicktime"))).toBe("video");
    expect(fileKindOf(named("audio/x-m4a"))).toBe("audio");
    expect(fileKindOf(named("", "IMG_2.HEIC"))).toBe("photo");
    expect(fileKindOf(named("", "clip.MOV"))).toBe("video");
    expect(fileKindOf(named("", "note.m4a"))).toBe("audio");
    expect(fileKindOf(named("application/pdf", "bill.pdf"))).toBeNull();
  });

  it("says why one can't be added, in words for its writer", () => {
    expect(whyNotIn("post", named("image/png"), 0)).toBeNull();
    expect(whyNotIn("post", named("application/pdf"), 0)).toBe("That isn't a photo, a video or audio.");
    expect(whyNotIn("photos", named("video/mp4"), 0)).toBe("That's a video. Pick Video at the top to add it.");
    expect(whyNotIn("video", named("image/png"), 0)).toBe("That's a photo. Pick Photos at the top to add it.");
    expect(whyNotIn("video", named("audio/mp4"), 0)).toBe("That's audio. Pick Audio at the top to add it.");
    expect(whyNotIn("photos", named("image/png"), 10)).toBe("That's the most a post can have: 10 photos.");
    expect(whyNotIn("video", named("video/mp4", "a", 240_000_000), 0)).toBe(
      "That video is 240 MB. The most is 100 MB, so try a shorter one.",
    );
    expect(whyNotIn("audio", named("audio/mp4", "a", 100_400_000), 0)).toBe(
      "That audio is 101 MB. The most is 100 MB, so try a shorter one.",
    );
    expect(whyNotIn("video", named("video/mp4", "a", 100_000_000), 0)).toBeNull();
  });
});

it("says what it still needs before it can be published", () => {
  const of = (as: Parameters<typeof missing>[0], text = "", title = "", files: PostFile[] = []) =>
    missing(as, { text, title, files });
  expect(of("post")).toBe("words");
  expect(of("post", " gm ")).toBeNull();
  expect(of("post", "", "", [photo(1)])).toBeNull();
  expect(of("photos", "gm", "A night")).toBe("file");
  expect(of("photos", "gm", " ", [photo(1)])).toBe("title");
  expect(of("photos", "", "A night", [photo(1)])).toBeNull();
  expect(of("video", "", "A night", [photo(1)])).toBe("file");
  expect(of("audio", "gm")).toBe("file");
  expect(of("audio", "", "", [file("audio", 1)])).toBeNull();
});

it("calls a video short where it is upright and no longer than three minutes", () => {
  const video = (w: number, h: number, secs?: number) => file("video", 1, { size: { w, h }, secs });
  expect(isShort(video(1080, 1920, 48))).toBe(true);
  expect(isShort(video(1920, 1080, 48))).toBe(false);
  expect(isShort(video(1080, 1920, 181))).toBe(false);
  expect(isShort(video(1080, 1920))).toBe(false);
});
