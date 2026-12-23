/** The posts opened lately, for picking one to answer: this tab's alone, and one Account's. */
import { beforeEach, describe, expect, it } from "vitest";
import type { PostOn } from "@/lib/postTemplate";
import { forgetOpenedPosts, openedPosts, sawPost } from "./openedPosts";

const post = (id: string): PostOn => ({
  event: { id, pubkey: "a", kind: 1, created_at: 1, content: id, tags: [], sig: "s" },
  author: "Ana",
});
const ids = () => openedPosts().map((p) => p.event.id);

describe("the posts opened lately", () => {
  beforeEach(forgetOpenedPosts);

  it("has the last one first, each once, however often it is gone back to", () => {
    for (const id of ["a", "b", "a"]) sawPost(post(id));
    expect(ids()).toEqual(["a", "b"]);
  });

  it("keeps a handful, and forgets when told", () => {
    for (let i = 0; i < 20; i++) sawPost(post(String(i)));
    expect(ids()).toHaveLength(10);
    expect(ids()[0]).toBe("19");
    forgetOpenedPosts();
    expect(ids()).toEqual([]);
  });
});
