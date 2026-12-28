/**
 * Build-time checks on the chunk graph (the `bundle-budget` plugin in
 * vite.config.ts hands it the bundle): what the first page costs, and the
 * chunk cycles that would leave it blank. Never part of the app.
 */
import type { BuiltFile } from "@/sw/precache";

export interface BudgetFile extends BuiltFile {
  code?: string;
  /** The modules rendered into a chunk (Rollup's absolute ids). */
  moduleIds?: string[];
}

/**
 * The most the entry chunk may weigh, gzipped. It is what every visitor
 * downloads and runs before the first paint; the vendor chunks beside it are
 * fetched in parallel and change far less often. Set just above its size when
 * the profile's cards moved out (2026-12-22); raise it on purpose, not to make a
 * build pass.
 */
export const ENTRY_BUDGET_GZ = 340 * 1024;

/**
 * Modules only a lazily loaded page needs, which must stay out of the chunks
 * the first page loads. Each got there once through an innocent-looking import:
 * the consent page's calls and checks (services/api/oauth, lib/oauthConsent)
 * rode in on the `services/api` barrel and cost every visitor ~2 KB gzipped for
 * a page few of them open (docs/adr/0012). Import them from their own module,
 * never through a barrel the entry holds.
 * The Assistant's lookups (places, books, GitHub) came with the line on a list's page
 * that opens it, ~7 KB gzipped (components/items/listAddOn).
 * The cards under a profile were the entry's own until 2026-12-22, a sixth of it (components/share/lazyProfileCards).
 * So were its tags and the code that reads them, until 2026-12-24 (components/share/lazyProfileTags).
 */
export const LAZY_ONLY: readonly RegExp[] = [
  /\/client\/src\/services\/api\/oauth\.ts$/,
  /\/client\/src\/services\/api\/aiUsage\.ts$/,
  /\/client\/src\/lib\/oauthConsent\.ts$/,
  /\/client\/src\/components\/items\/assistant\/lists\//,
  /\/client\/src\/components\/share\/(ShareNoteCard|EmbeddedNoteCard|EmbeddedArticleCard|EmbeddedTrackCard|SellingBlock)\.tsx$/,
  /\/client\/src\/services\/tags\/(catalogue|noteTags|profileTags|tagDetail|writing)\.ts$/,
  /\/client\/src\/hooks\/useTags\.ts$/,
];

/** A chunk and every chunk it statically imports, the chunk first. */
function staticClosure(bundle: Record<string, BudgetFile>, start: string): string[] {
  const seen = new Set<string>();
  const walk = (name: string) => {
    if (seen.has(name) || bundle[name]?.type !== "chunk") return;
    seen.add(name);
    for (const next of bundle[name].imports ?? []) walk(next);
  };
  walk(start);
  return [...seen];
}

/**
 * A cycle among the chunks the entry loads, as the file names around it, or
 * null. Chunks run in import order, so in a cycle one of them runs before a
 * chunk it calls into: the page throws on load (an unassigned CommonJS helper
 * did exactly that to React's chunk).
 */
export function chunkCycle(bundle: Record<string, BudgetFile>, start: string): string[] | null {
  const state = new Map<string, "open" | "done">();
  const path: string[] = [];
  const visit = (name: string): string[] | null => {
    if (bundle[name]?.type !== "chunk") return null;
    const at = state.get(name);
    if (at === "done") return null;
    if (at === "open") return [...path.slice(path.indexOf(name)), name];
    state.set(name, "open");
    path.push(name);
    for (const next of bundle[name].imports ?? []) {
      const cycle = visit(next);
      if (cycle) return cycle;
    }
    path.pop();
    state.set(name, "done");
    return null;
  };
  return visit(start);
}

export interface BundleReport {
  entry: string;
  entryGz: number;
  firstLoad: string[];
  firstLoadGz: number;
  problems: string[];
}

/** What the first page downloads, and what is wrong with it. */
export function bundleReport(
  bundle: Record<string, BudgetFile>,
  gzipSize: (code: string) => number,
  budget = ENTRY_BUDGET_GZ,
): BundleReport {
  const entries = Object.values(bundle).filter((file) => file.type === "chunk" && file.isEntry);
  if (entries.length !== 1) throw new Error(`bundle: expected one entry chunk, found ${entries.length}`);
  const entry = entries[0].fileName;
  const firstLoad = staticClosure(bundle, entry);
  const size = (name: string) => gzipSize(bundle[name].code ?? "");
  const entryGz = size(entry);
  const firstLoadGz = firstLoad.reduce((sum, name) => sum + size(name), 0);
  const problems: string[] = [];
  const kb = (bytes: number) => `${(bytes / 1024).toFixed(0)} KB`;
  if (entryGz > budget)
    problems.push(`${entry} is ${kb(entryGz)} gzipped, over its ${kb(budget)} budget (ENTRY_BUDGET_GZ)`);
  for (const name of firstLoad)
    for (const id of bundle[name].moduleIds ?? [])
      if (LAZY_ONLY.some((lazy) => lazy.test(id)))
        problems.push(
          `${name} carries ${id.slice(id.indexOf("client/src/"))}, which only a lazy page needs (LAZY_ONLY)`,
        );
  const cycle = chunkCycle(bundle, entry);
  if (cycle) problems.push(`chunk import cycle: ${cycle.join(" -> ")} (vite.config.ts manualChunks)`);
  return { entry, entryGz, firstLoad, firstLoadGz, problems };
}
