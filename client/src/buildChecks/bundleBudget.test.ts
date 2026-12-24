/**
 * The build fails when the entry outgrows its budget, or when the chunks the
 * first page loads import each other in a circle (the page then throws before
 * it draws anything).
 */
import { describe, expect, it } from "vitest";
import { bundleReport, chunkCycle, LAZY_ONLY, type BudgetFile } from "./bundleBudget";

const chunk = (
  fileName: string,
  imports: string[],
  code = "",
  isEntry = false,
  moduleIds: string[] = [],
): BudgetFile => ({
  type: "chunk",
  fileName,
  isEntry,
  imports,
  code,
  moduleIds,
});
const bundleOf = (...files: BudgetFile[]) => Object.fromEntries(files.map((f) => [f.fileName, f]));
const length = (code: string) => code.length;

describe("bundleReport", () => {
  it("sums the entry and the chunks it statically imports", () => {
    const bundle = bundleOf(
      chunk("index.js", ["react.js", "nostr.js"], "x".repeat(10), true),
      chunk("nostr.js", ["react.js"], "x".repeat(5)),
      chunk("react.js", [], "x".repeat(3)),
      chunk("Page.js", ["react.js"], "x".repeat(100)),
    );
    const report = bundleReport(bundle, length, 50);
    expect(report.entryGz).toBe(10);
    expect(report.firstLoad.sort()).toEqual(["index.js", "nostr.js", "react.js"]);
    expect(report.firstLoadGz).toBe(18);
    expect(report.problems).toEqual([]);
  });

  it("names an entry over its budget", () => {
    const bundle = bundleOf(chunk("index.js", [], "x".repeat(2048), true));
    expect(bundleReport(bundle, length, 1024).problems).toEqual([
      "index.js is 2 KB gzipped, over its 1 KB budget (ENTRY_BUDGET_GZ)",
    ]);
  });

  it("names a cycle among the first page's chunks", () => {
    const bundle = bundleOf(
      chunk("index.js", ["react.js"], "", true),
      chunk("react.js", ["nostr.js"]),
      chunk("nostr.js", ["react.js"]),
    );
    expect(chunkCycle(bundle, "index.js")).toEqual(["react.js", "nostr.js", "react.js"]);
    expect(bundleReport(bundle, length).problems[0]).toMatch(/cycle: react\.js -> nostr\.js -> react\.js/);
  });

  it("finds no cycle in a diamond", () => {
    const bundle = bundleOf(
      chunk("index.js", ["a.js", "b.js"], "", true),
      chunk("a.js", ["c.js"]),
      chunk("b.js", ["c.js"]),
      chunk("c.js", []),
    );
    expect(chunkCycle(bundle, "index.js")).toBeNull();
  });
});

describe("modules only a lazy page loads", () => {
  const OAUTH = "/app/client/src/services/api/oauth.ts";
  const CONSENT = "/app/client/src/lib/oauthConsent.ts";

  it("include the consent page's calls and checks", () => {
    for (const id of [OAUTH, CONSENT]) expect(LAZY_ONLY.some((re) => re.test(id))).toBe(true);
    expect(LAZY_ONLY.some((re) => re.test("/app/client/src/services/api/index.ts"))).toBe(false);
    expect(LAZY_ONLY.some((re) => re.test("/app/client/src/services/tags/noteTags.ts"))).toBe(true);
  });

  it("include the Assistant's lookups, but not the line that opens it", () => {
    const items = "/app/client/src/components/items";
    expect(LAZY_ONLY.some((re) => re.test(`${items}/assistant/lists/placeLookup.ts`))).toBe(true);
    expect(LAZY_ONLY.some((re) => re.test(`${items}/assistant/AssistantProvider.tsx`))).toBe(false);
  });

  // The barrel spreading `oauthApi` into apiClient shipped both on every first visit.
  it("are named when the first page's chunks carry one", () => {
    const bundle = bundleOf(
      chunk("index.js", ["ui.js"], "", true, ["/app/client/src/main.tsx", OAUTH]),
      chunk("ui.js", [], "", false, [CONSENT]),
      chunk("ConnectPage.js", ["index.js"], "", false, ["/app/client/src/pages/ConnectPage.tsx"]),
    );
    expect(bundleReport(bundle, length).problems).toEqual([
      "index.js carries client/src/services/api/oauth.ts, which only a lazy page needs (LAZY_ONLY)",
      "ui.js carries client/src/lib/oauthConsent.ts, which only a lazy page needs (LAZY_ONLY)",
    ]);
  });

  it("may sit in a chunk that only lazy pages load", () => {
    const bundle = bundleOf(
      chunk("index.js", [], "", true, ["/app/client/src/main.tsx"]),
      chunk("ConnectPage.js", ["oauth.js"], "", false, ["/app/client/src/pages/ConnectPage.tsx"]),
      chunk("oauth.js", [], "", false, [OAUTH, CONSENT]),
    );
    expect(bundleReport(bundle, length).problems).toEqual([]);
  });

  it("include the cards under a profile, which come once its top is drawn", () => {
    for (const name of ["ShareNoteCard", "EmbeddedNoteCard", "EmbeddedArticleCard", "SellingBlock"]) {
      const id = `/app/client/src/components/share/${name}.tsx`;
      expect(
        LAZY_ONLY.some((lazy) => lazy.test(id)),
        name,
      ).toBe(true);
    }
  });
});
