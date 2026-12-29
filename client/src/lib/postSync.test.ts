/** A post being written, as its writer's other devices get it. */
import { describe, expect, it } from "vitest";
import { hashOf } from "@/lib/draftMeet";
import type { PostDraft } from "@/lib/postDrafts";
import { POST_RULES, unwrappedPost, wrappedPost } from "@/lib/postSync";

const plain: PostDraft = { id: "k3", text: "gm", people: [], at: 1_700_000_000_000 };
const photo = {
  kind: "photo" as const,
  url: "https://files.test/1",
  type: "image/jpeg",
  hash: "a".repeat(64),
  alt: "",
};
const full: PostDraft = { ...plain, as: "photos", title: "A night", topics: ["trams"], files: [photo] };
const there = (draft: PostDraft) => unwrappedPost(wrappedPost("b".repeat(64), draft), "k3");

describe("sharing a post with files", () => {
  it("arrives as it was written", () => {
    expect(there(full)).toEqual(full);
    expect(there(plain)).toEqual(plain);
  });

  it("leaves out a file that isn't whole, or isn't somewhere safe to open", () => {
    const bad = [{ ...photo, url: "javascript:alert(1)" }, { ...photo, hash: 7 }, null, { ...photo, kind: "book" }];
    expect(there({ ...full, files: [...bad, photo] as never })?.files).toEqual([photo]);
  });

  it("is told from one with other files, and one of words alone still goes by its words", () => {
    // As it was before there were files: what was synced then is not sent again.
    expect(POST_RULES.wordsOf(plain)).toBe(hashOf([["gm"], []]));
    const words = [plain, full, { ...full, files: [{ ...photo, alt: "A tram" }] }, { ...full, as: undefined }];
    expect(new Set(words.map(POST_RULES.wordsOf)).size).toBe(4);
  });

  it("is worth sending with no words, where it has a file or a title", () => {
    expect(POST_RULES.sends({ ...full, text: "", title: "" })).toBe(true);
    expect(POST_RULES.sends({ ...plain, text: "", as: "photos", title: "A night" })).toBe(true);
    expect(POST_RULES.sends({ ...plain, text: " ", as: "photos" })).toBe(false);
  });
});
