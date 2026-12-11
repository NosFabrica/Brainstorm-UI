/**
 * Zap receipts for many cards at once: a grid of OpenFumes bounty claims, each
 * asking whether it was paid (hooks/useClaimPayment), is one request, not one
 * per card — asks made within a short window go out together, as
 * hooks/useAddressedEvents does for addresses. Its own module, imported only
 * by the lazily loaded card and page, so none of it is in the entry chunk.
 */
import type { NostrEvent } from "nostr-tools";
import { fetchZapReceiptsFor } from "./sideAsks";

const WINDOW_MS = 30;
/** Ids in one `#e`: a size relays accept. */
const MAX_BATCH = 100;

type Answer = { events: NostrEvent[]; complete: boolean };

let queued = new Set<string>();
let waiting: { ids: string[]; resolve: (answer: Answer) => void }[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

function flush(): void {
  timer = undefined;
  const all = [...queued];
  const waiters = waiting;
  queued = new Set();
  waiting = [];
  const chunks: string[][] = [];
  for (let i = 0; i < all.length; i += MAX_BATCH) chunks.push(all.slice(i, i + MAX_BATCH));
  void Promise.all(chunks.map((chunk) => fetchZapReceiptsFor(chunk, { perId: 20 }))).then((answers) => {
    const complete = new Set(chunks.filter((_, i) => answers[i].complete).flat());
    const events = answers.flatMap((a) => a.events);
    for (const w of waiters) {
      const wanted = new Set(w.ids);
      w.resolve({
        events: events.filter((e) => e.tags.some((t) => t[0] === "e" && wanted.has(t[1]))),
        complete: w.ids.every((id) => complete.has(id)),
      });
    }
  });
}

/**
 * The zap receipts that `e`-tag any of `ids`, asked in one REQ with every other
 * ask made within the window. `complete`: the relay finished without filling
 * the page, so an id with no receipt has none there. Never rejects.
 */
export function fetchZapReceiptsBatched(ids: readonly string[]): Promise<Answer> {
  if (!ids.length) return Promise.resolve({ events: [], complete: true });
  const answer = new Promise<Answer>((resolve) => waiting.push({ ids: [...ids], resolve }));
  for (const id of ids) queued.add(id);
  timer ??= setTimeout(flush, WINDOW_MS);
  return answer;
}

/** Test seam. */
export function __resetZapReceiptsBatch(): void {
  clearTimeout(timer);
  timer = undefined;
  queued = new Set();
  waiting = [];
}
