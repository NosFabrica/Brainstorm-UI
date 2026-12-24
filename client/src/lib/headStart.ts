import type { NostrEvent } from "nostr-tools";
import { eventStore } from "@/lib/eventStore";

/**
 * What index.html's inline script asked the relay while the bundle was still
 * downloading (see the comment there). Top's is taken once, on the first
 * results render: finished, its socket is done; still answering, its sections
 * follow it. All's is followed too: the app carries on with the request already
 * out instead of asking the same question again.
 */
interface HeadStart {
  query: string;
  /** Which page it asked for: Top's sections, or All's one search. */
  tab?: "top" | "all";
  events: NostrEvent[];
  eose: boolean;
  /** The relay said EOSE to every REQ, so every filter finished. */
  complete?: boolean;
  /** Top's people finished: their REQ is their own, and first. */
  peopleComplete?: boolean;
  /** And every other section did. */
  restComplete?: boolean;
  /** It ended without an answer (refused, no Perspective, the socket gone). */
  failed?: boolean;
  /** Its socket is gone, answered or not: nothing new comes of it. */
  over?: boolean;
  /** Told every frame of the head start's own REQs as it arrives; a CLOSED naming none is all of them. */
  listeners?: ((frame: unknown[]) => void)[];
  socket: { close: () => void } | null;
}

/** What the head start collected, and whether it finished collecting it. */
export interface HeadStartResult {
  events: NostrEvent[];
  complete: boolean;
  /** The people did, whatever the rest is still doing. */
  peopleComplete: boolean;
  /** Still answering: a section's first page is what comes of its kinds, `limit` deep (`followSections`). */
  follow?: ((kinds: readonly number[], limit: number) => FirstPage) & { release: () => void };
}

/** How long a section follows a head start that doesn't finish before it asks the relay itself. */
export const HEAD_PATIENCE_MS = 8000;

/** A relay subscription's messages, as `searchStream` reads them from `relay.req`. */
export type PageMessage = { type: string; event?: NostrEvent };
export type PageObserver = { next: (msg: PageMessage) => void; error: (err: unknown) => void };
/**
 * A first page to follow in place of asking: subscribe, and get what came and what comes.
 * `release` lets it go unfollowed — a search cancelled before its first page opened.
 */
export type FirstPage = ((observer: PageObserver) => { unsubscribe: () => void }) & { release: () => void };

const NOTHING: HeadStartResult = { events: [], complete: false, peopleComplete: false };

let taken = false;

function parked(): HeadStart | undefined {
  return (window as unknown as { __headStart?: HeadStart }).__headStart;
}

function release(head: HeadStart): void {
  // One handover, and the page keeps no copy of the wire data afterwards.
  delete (window as unknown as { __headStart?: HeadStart }).__headStart;
  try {
    head.socket?.close();
  } catch {
    /* already gone */
  }
}

/**
 * The events collected for `query`, or none — for a different question, a
 * second ask, or a page the head start never ran on. Everything handed over is
 * in the event store, so a clicked result renders from what we already hold.
 *
 * `complete` says the relay finished answering: only then can the page ask for
 * what has happened SINCE rather than for the whole page again.
 */
export function takeHeadStart(query: string, tab: "top" | "all" = "top"): HeadStartResult {
  const head = parked();
  if (!head || taken) return NOTHING;
  taken = true;
  const wanted = head.query === query && (head.tab ?? "top") === tab;
  const follow = wanted && tab === "top" && !head.eose && !head.failed && head.listeners ? followSections(head) : null;
  // Finished or unwanted, nobody else is coming for it.
  if (!follow) release(head);
  if (!wanted) return NOTHING;
  // The store verifies signatures and refuses a bad one; the head start is
  // unverified wire data, so one bad event must not take the page with it.
  const good: NostrEvent[] = [];
  for (const event of head.events) {
    try {
      const kept = eventStore.add(event);
      if (kept) good.push(kept);
    } catch {
      /* not a real event — drop it */
    }
  }
  return {
    events: good,
    complete: !!head.complete,
    peopleComplete: !!(head.complete || head.peopleComplete),
    ...(follow ? { follow } : {}),
  };
}

let offered: { query: string; result: HeadStartResult; at: number } | null = null;
/** An offer nobody mounted for goes stale as any other answer does (lib/searchMemory). */
const OFFER_MS = 60_000;

/**
 * `takeHeadStart` for a component's render, which React may run and throw away (the page suspends
 * as it first mounts, measured 2026-12-24): the same handover to every render until one mounts and
 * says so with `headStartMounted`.
 */
export function offerHeadStart(query: string): HeadStartResult {
  if (offered?.query === query && Date.now() - offered.at < OFFER_MS) return offered.result;
  const here = !!parked();
  const result = takeHeadStart(query);
  offered = here ? { query, result, at: Date.now() } : null;
  return result;
}
export function headStartMounted(): void {
  offered = null;
}

/**
 * Top's head start still answering, dealt to its sections as All's is to its one: each gets what
 * came of its kinds, what comes, and the end of the REQ that asks for them. The socket stays open
 * for what is new, as a section's own request does, and closes when the last section leaves. One
 * that fails, or isn't done in HEAD_PATIENCE_MS, errors, and the section asks the relay itself;
 * so does one whose socket closes after its end, and the section asks for what is new.
 */
function followSections(head: HeadStart): NonNullable<HeadStartResult["follow"]> {
  delete (window as unknown as { __headStart?: HeadStart }).__headStart;
  const followers = new Set<(frame: unknown[]) => void>();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    head.listeners!.length = 0;
    try {
      head.socket?.close();
    } catch {
      /* already gone */
    }
  };
  const section = (kinds: readonly number[], limit: number) =>
    ((observer: PageObserver) => {
      const people = kinds.includes(0);
      let ended = false;
      let gone = false;
      let came = 0;
      const leave = () => {
        clearTimeout(patience);
        if (followers.delete(deliver) && !followers.size) close();
      };
      const fail = (why: string) => {
        if (gone) return;
        gone = true;
        leave();
        observer.error(new Error(why));
      };
      const patience = setTimeout(() => fail("head start too slow"), HEAD_PATIENCE_MS);
      function deliver([type, req, body]: unknown[]) {
        if (gone) return;
        if (type === "EVENT") {
          if (!kinds.includes((body as NostrEvent).kind)) return;
          // The relay answers a REQ's first filter past its limit, with older matches at the end
          // (probed 2026-12-24: 21 and 26 notes for 10).
          if (ended || ++came <= limit) observer.next({ type: "EVENT", event: body as NostrEvent });
          return;
        }
        if (req != null && (req === "head") !== people) return;
        if (type === "CLOSED") return fail(String(body ?? "head start closed"));
        if (type !== "EOSE" || ended) return;
        ended = true;
        clearTimeout(patience);
        observer.next({ type: "EOSE" });
      }
      if (closed || head.failed) {
        fail("head start over");
        return { unsubscribe: () => {} };
      }
      if (!followers.size) head.listeners!.push((frame) => [...followers].forEach((tell) => tell(frame)));
      followers.add(deliver);
      // Synchronously, so nothing is missed or told twice.
      for (const event of head.events) deliver(["EVENT", null, event]);
      if (people ? head.peopleComplete : head.restComplete) deliver(["EOSE", null]);
      if (head.over) deliver(["CLOSED", null, "head start over"]);
      return { unsubscribe: leave };
    }) as FirstPage;
  return Object.assign(
    (kinds: readonly number[], limit: number) => Object.assign(section(kinds, limit), { release: () => {} }),
    { release: close },
  );
}

/**
 * All's head start as a first page to follow: what arrived before the app did,
 * then each frame as it lands, then the end. Null — and the head start let go —
 * for a different question, a second ask, or one that already failed: the page
 * asks the relay itself. One that fails while followed errors, and the caller
 * asks the relay then (services/search). Its socket closes at its end.
 */
export function followHeadStart(query: string, tab: "top" | "all" = "all"): FirstPage | null {
  const head = parked();
  if (!head || taken) return null;
  if (head.query !== query || (head.tab ?? "top") !== tab || head.failed || !head.listeners) {
    taken = true;
    release(head);
    return null;
  }
  taken = true;
  delete (window as unknown as { __headStart?: HeadStart }).__headStart;
  let done = false;
  let followed = false;
  const page = ((observer: PageObserver) => {
    followed = true;
    const listeners = head.listeners!;
    const finish = () => {
      if (done) return;
      done = true;
      const at = listeners.indexOf(deliver);
      if (at >= 0) listeners.splice(at, 1);
      try {
        head.socket?.close();
      } catch {
        /* already gone */
      }
    };
    function deliver(frame: unknown[]) {
      if (done) return;
      if (frame[0] === "EVENT") observer.next({ type: "EVENT", event: frame[2] as NostrEvent });
      else if (frame[0] === "EOSE") {
        observer.next({ type: "EOSE" });
        finish();
      } else if (frame[0] === "CLOSED") {
        finish();
        observer.error(new Error(String(frame[2] ?? "head start closed")));
      }
    }
    // What came before the app did, then the rest as it comes — synchronously in
    // between, so nothing is missed or told twice.
    for (const event of head.events) observer.next({ type: "EVENT", event });
    if (head.complete) deliver(["EOSE", "head"]);
    else if (head.eose) deliver(["CLOSED", "head", "head start ended"]);
    else listeners.push(deliver);
    return { unsubscribe: finish };
  }) as FirstPage;
  // Never followed: nobody will close its socket at its end, so close it now.
  page.release = () => {
    if (followed || done) return;
    done = true;
    try {
      head.socket?.close();
    } catch {
      /* already gone */
    }
  };
  return page;
}

/** Test seam. */
export function __resetHeadStart(): void {
  offered = null;
  taken = false;
}
