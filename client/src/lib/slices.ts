/** How long one turn of the work may take before the page gets its own. */
const SLICE_MS = 8;

/**
 * Do `work` to each item, a few milliseconds at a time so the page keeps its
 * turns: for a pile of events whose signatures the store checks as they go in.
 * Stops where `wanted` says, after a pause, that nobody wants the rest.
 * Resolves to whether it got to the end.
 */
export async function inSlices<T>(items: T[], work: (item: T) => void, wanted = () => true): Promise<boolean> {
  let until = performance.now() + SLICE_MS;
  for (const item of items) {
    if (performance.now() >= until) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!wanted()) return false;
      until = performance.now() + SLICE_MS;
    }
    work(item);
  }
  return true;
}
