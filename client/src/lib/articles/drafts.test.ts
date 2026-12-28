// @vitest-environment jsdom
/** The articles an Account is writing, kept in its browser as they are typed. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearAccountStorage, clearSessionScopedStorage } from "@/lib/accountStorage";
import { newArticle } from "./article";
import { articleDraft, articleDrafts, dropArticle, keepArticle } from "./drafts";

const [ana, rui] = ["a".repeat(64), "b".repeat(64)];
const article = (id: string, title: string) => ({ ...newArticle(id), title });

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("the articles being written", () => {
  it("are kept as they are typed, the last one written first, and are each account's own", () => {
    keepArticle(ana, article("1", "Trams"));
    keepArticle(ana, article("2", "Buses"));
    keepArticle(ana, article("1", "Night trams"));
    expect(articleDrafts(ana).map((d) => d.title)).toEqual(["Night trams", "Buses"]);
    expect(articleDraft(ana, "2")?.title).toBe("Buses");
    expect(articleDrafts(rui)).toEqual([]);
  });

  it("are gone once emptied or discarded", () => {
    keepArticle(ana, article("1", "Trams"));
    keepArticle(ana, article("1", " "));
    expect(articleDrafts(ana)).toEqual([]);
    keepArticle(ana, article("2", "Buses"));
    dropArticle(ana, "2");
    expect(articleDrafts(ana)).toEqual([]);
  });

  it("outlast signing out, as an article takes days, and go with the account", () => {
    keepArticle(ana, article("1", "Trams"));
    clearSessionScopedStorage(ana);
    expect(articleDrafts(ana)).toHaveLength(1);
    clearAccountStorage(ana);
    expect(articleDrafts(ana)).toEqual([]);
  });

  it("say so when the browser wouldn't keep them", () => {
    expect(keepArticle(ana, article("1", "Trams"))).toBe(true);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    expect(keepArticle(ana, article("1", "Trams, longer"))).toBe(false);
    expect(articleDraft(ana, "1")?.title).toBe("Trams");
  });
});
