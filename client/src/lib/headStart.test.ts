// @vitest-environment jsdom
/**
 * The head start: what index.html's inline script collected before the bundle
 * arrived, handed to the app once and once only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { NostrEvent } from "nostr-tools";
import { followHeadStart, HEAD_PATIENCE_MS, takeHeadStart, __resetHeadStart, type PageMessage } from "./headStart";
import { DEFAULT_LIMIT, bandKindsForTab } from "@/services/search";
import { TOP_SECTIONS } from "@/components/search/ComposedResults";
import { LATEST_RANK_FLOOR } from "@/lib/searchSyntax";

const added: NostrEvent[] = [];
vi.mock("@/lib/eventStore", () => ({
  // lib/eventStore's verified-deletion seam (useStoreEvents reads it): nothing deleted here.
  isDeleted: () => false,
  deletions$: { subscribe: () => ({ unsubscribe: () => {} }) },
  eventStore: {
    // As the store answers: the event it keeps, or null for one it refuses.
    add: (e: NostrEvent) => {
      if (e.sig === "forged") return null;
      added.push(e);
      return e;
    },
  },
}));

const ev = (id: string, kind: number): NostrEvent =>
  ({ id, kind, pubkey: "a".repeat(64), tags: [], content: "", created_at: 1, sig: "s" }) as NostrEvent;

function park(query: string, events: NostrEvent[], complete = true) {
  const socket = { close: vi.fn() };
  (window as unknown as { __headStart?: unknown }).__headStart = { query, events, eose: true, complete, socket };
  return socket;
}

beforeEach(() => {
  added.length = 0;
  __resetHeadStart();
});
afterEach(() => {
  delete (window as unknown as { __headStart?: unknown }).__headStart;
});

describe("takeHeadStart", () => {
  it("hands over what it collected, puts it in the store, and lets the socket go", () => {
    const socket = park("bitcoin", [ev("a", 1), ev("b", 0)]);
    const { events } = takeHeadStart("bitcoin");
    expect(events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(added.map((e) => e.id)).toEqual(["a", "b"]);
    expect(socket.close).toHaveBeenCalled();
  });

  it("gives them up only once — a later mount searches for itself", () => {
    park("bitcoin", [ev("a", 1)]);
    expect(takeHeadStart("bitcoin").events).toHaveLength(1);
    expect(takeHeadStart("bitcoin").events).toHaveLength(0);
  });

  it("keeps nothing for a different question", () => {
    const socket = park("bitcoin", [ev("a", 1)]);
    expect(takeHeadStart("nostr").events).toHaveLength(0);
    // …and the socket still goes: nobody is coming for that answer now.
    expect(socket.close).toHaveBeenCalled();
  });

  it("says whether the relay finished — only then can a section ask for what came since", () => {
    park("bitcoin", [ev("a", 1)], true);
    expect(takeHeadStart("bitcoin").complete).toBe(true);
    __resetHeadStart();
    park("bitcoin", [ev("a", 1)], false);
    expect(takeHeadStart("bitcoin").complete).toBe(false);
  });

  it("leaves out an event the store refuses: a bad signature is no result", () => {
    park("bitcoin", [ev("a", 1), { ...ev("b", 1), sig: "forged" }]);
    expect(takeHeadStart("bitcoin").events.map((e) => e.id)).toEqual(["a"]);
  });

  it("says when the people finished, though the rest had not", () => {
    park("bitcoin", [ev("a", 0)], false);
    (window as unknown as { __headStart: { peopleComplete: boolean } }).__headStart.peopleComplete = true;
    expect(takeHeadStart("bitcoin")).toMatchObject({ complete: false, peopleComplete: true });
  });

  it("is quiet when there was no head start at all", () => {
    expect(takeHeadStart("bitcoin")).toEqual({ events: [], complete: false, peopleComplete: false });
  });
});

/** All's head start, as the inline script parks it: still listening, or ended. */
function parkAll(
  query: string,
  events: NostrEvent[],
  state: { eose?: boolean; complete?: boolean; failed?: boolean } = {},
) {
  const socket = { close: vi.fn() };
  const head = {
    query,
    tab: "all",
    events,
    eose: !!state.eose,
    complete: !!state.complete,
    failed: !!state.failed,
    listeners: [] as ((frame: unknown[]) => void)[],
    socket,
  };
  (window as unknown as { __headStart?: unknown }).__headStart = head;
  return { head, socket };
}
const follow = (query: string) => {
  const got: PageMessage[] = [];
  const errors: unknown[] = [];
  const page = followHeadStart(query);
  const sub = page?.({ next: (m) => got.push(m), error: (e) => errors.push(e) });
  return { page, sub, got, errors };
};

// All's first page takes the relay seconds — longer than the bundle — so the app follows
// the head start's request rather than closing it and asking the same question again.
describe("followHeadStart", () => {
  it("hands over what came, then what comes, then the end — and lets the socket go", () => {
    const { head, socket } = parkAll("bitcoin", [ev("a", 1)]);
    const { got } = follow("bitcoin");
    expect(got.map((m) => m.event?.id ?? m.type)).toEqual(["a"]);
    head.listeners.forEach((l) => l(["EVENT", "head", ev("b", 1)]));
    expect(socket.close).not.toHaveBeenCalled();
    head.listeners.forEach((l) => l(["EOSE", "head"]));
    expect(got.map((m) => m.event?.id ?? m.type)).toEqual(["a", "b", "EOSE"]);
    expect(socket.close).toHaveBeenCalled();
    expect(head.listeners).toHaveLength(0);
  });

  it("replays a finished answer at once", () => {
    parkAll("bitcoin", [ev("a", 1)], { eose: true, complete: true });
    expect(follow("bitcoin").got.map((m) => m.event?.id ?? m.type)).toEqual(["a", "EOSE"]);
  });

  it("errors when the head start ends without an answer — the caller asks the relay", () => {
    const { head } = parkAll("bitcoin", []);
    const { errors } = follow("bitcoin");
    head.listeners.forEach((l) => l(["CLOSED", "head", "rate-limited"]));
    expect(errors).toHaveLength(1);
  });

  it("is nothing for a failed one, a different question, or Top's", () => {
    const failed = parkAll("bitcoin", [], { eose: true, failed: true });
    expect(followHeadStart("bitcoin")).toBeNull();
    expect(failed.socket.close).toHaveBeenCalled();
    __resetHeadStart();
    parkAll("bitcoin", []);
    expect(followHeadStart("nostr")).toBeNull();
    __resetHeadStart();
    park("bitcoin", [ev("a", 1)]);
    expect(followHeadStart("bitcoin")).toBeNull();
  });

  // A search cancelled before its first page opened never subscribes: nobody would close it.
  it("lets an unfollowed head start go when released, and a followed one only by its own end", () => {
    const first = parkAll("bitcoin", []);
    followHeadStart("bitcoin")!.release();
    expect(first.socket.close).toHaveBeenCalledTimes(1);
    __resetHeadStart();
    const second = parkAll("bitcoin", []);
    const page = followHeadStart("bitcoin")!;
    page({ next: () => {}, error: () => {} });
    page.release();
    expect(second.socket.close).not.toHaveBeenCalled();
  });

  it("stops listening when the page is left, and closes the socket", () => {
    const { head, socket } = parkAll("bitcoin", []);
    const { sub } = follow("bitcoin");
    sub!.unsubscribe();
    expect(head.listeners).toHaveLength(0);
    expect(socket.close).toHaveBeenCalled();
  });
});

// The app often arrives between the people's answer and the rest's.
describe("takeHeadStart, still answering", () => {
  function parkTop(events: NostrEvent[], state: Record<string, boolean> = {}) {
    const socket = { close: vi.fn() };
    const listeners: ((frame: unknown[]) => void)[] = [];
    const head = { query: "bitcoin", tab: "top", events, eose: false, complete: false, listeners, socket, ...state };
    (window as unknown as { __headStart?: unknown }).__headStart = head;
    return { socket, listeners, say: (...frame: unknown[]) => [...listeners].forEach((l) => l(frame)) };
  }
  const section = (take: ReturnType<typeof takeHeadStart>, kinds: number[]) => {
    const got: string[] = [];
    const sub = take.follow!(
      kinds,
      3,
    )({
      next: (m) => got.push(m.event?.id ?? m.type),
      error: () => got.push("error"),
    });
    return { got, sub };
  };

  it("is followed by its sections, each to its own kinds and its own end, and stays open for them", () => {
    const { socket, say } = parkTop([ev("p", 0), ev("n1", 1)], { peopleComplete: true });
    const take = takeHeadStart("bitcoin");
    expect(take).toMatchObject({ complete: false, peopleComplete: true });
    expect(socket.close).not.toHaveBeenCalled();
    const people = section(take, [0]);
    const notes = section(take, [1]);
    expect(people.got).toEqual(["p", "EOSE"]);
    say("EVENT", "rest", ev("n2", 1));
    say("EVENT", "rest", ev("s", 30402));
    expect(notes.got).toEqual(["n1", "n2"]);
    say("EOSE", "rest");
    say("EVENT", "rest", ev("n3", 1));
    expect(notes.got).toEqual(["n1", "n2", "EOSE", "n3"]);
    expect(people.got).toEqual(["p", "EOSE"]);
    people.sub.unsubscribe();
    expect(socket.close).not.toHaveBeenCalled();
    notes.sub.unsubscribe();
    expect(socket.close).toHaveBeenCalledTimes(1);
  });

  // Its first filter comes back past its limit, older matches last.
  it("gives a section no more than it asks for, until what is new", () => {
    const { say } = parkTop([ev("n1", 1), ev("n2", 1)]);
    const notes = section(takeHeadStart("bitcoin"), [1]);
    say("EVENT", "rest", ev("n3", 1));
    say("EVENT", "rest", ev("old", 1));
    say("EOSE", "rest");
    say("EVENT", "rest", ev("new", 1));
    expect(notes.got).toEqual(["n1", "n2", "n3", "EOSE", "new"]);
  });

  // The section then asks the relay for what is new (services/search/stream).
  it("tells a section whose answer is in that its socket has gone, once", () => {
    const { say } = parkTop([ev("n1", 1)]);
    const notes = section(takeHeadStart("bitcoin"), [1]);
    say("EOSE", "rest");
    say("CLOSED", null, "socket closed");
    say("CLOSED", null, "socket closed");
    expect(notes.got).toEqual(["n1", "EOSE", "error"]);
  });

  it("tells one that starts to follow after it went", () => {
    parkTop([ev("n1", 1)], { restComplete: true });
    const take = takeHeadStart("bitcoin");
    const [people, notes] = [[0], [1]];
    const first = section(take, notes);
    expect(first.got).toEqual(["n1", "EOSE"]);
    __resetHeadStart();
    parkTop([ev("n1", 1)], { restComplete: true, over: true });
    const gone = takeHeadStart("bitcoin");
    expect(section(gone, notes).got).toEqual(["n1", "EOSE", "error"]);
    expect(section(gone, people).got).toEqual(["error"]);
  });

  it("sends its sections to the relay when it fails, is too slow, or is over", () => {
    vi.useFakeTimers();
    try {
      const { say } = parkTop([]);
      const take = takeHeadStart("bitcoin");
      const [people, notes] = [section(take, [0]), section(take, [1])];
      say("CLOSED", "rest", "rate-limited:");
      expect([people.got, notes.got]).toEqual([[], ["error"]]);
      vi.advanceTimersByTime(HEAD_PATIENCE_MS);
      expect(people.got).toEqual(["error"]);
      expect(section(take, [1]).got).toEqual(["error"]);

      __resetHeadStart();
      const gone = parkTop([]);
      const both = takeHeadStart("bitcoin");
      const all = [section(both, [0]), section(both, [1])];
      gone.say("CLOSED", null, "socket closed");
      expect(all.map((s) => s.got)).toEqual([["error"], ["error"]]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the inline script in index.html", () => {
  const html = readFileSync(join(__dirname, "../../index.html"), "utf8");
  const asked = [
    ...html.matchAll(/\{\s*kinds: \[([\d,\s]+)\],\s*search: (q|fresh|latest) \+ perspective,\s*limit: (\d+),?\s*\}/g),
  ].map((m) => ({
    kinds: m[1].split(",").map((n) => Number(n.trim())),
    recent: m[2] !== "q",
    floor: m[2] === "latest",
    limit: Number(m[3]),
  }));

  it("asks each section exactly what the composed page asks it", () => {
    const tabs = ["people", "notes", "articles", "events", "live", "media", "music", "shop"] as const;
    expect(asked).toEqual(
      tabs.map((tab) => ({
        kinds: [...(bandKindsForTab(tab) ?? [])],
        recent: TOP_SECTIONS[tab].recent,
        // Latest alone reads above a trust floor (lib/searchSyntax latestFloor).
        floor: tab === "notes",
        limit: TOP_SECTIONS[tab].limit,
      })),
    );
  });

  // The relay sends a REQ of several filters only when nearly all of it is ready.
  it("asks for the people on their own, first, and is complete once both answers are", async () => {
    const script = html.match(/<script>\s*(\(function \(\) \{[\s\S]*?\}\)\(\);)\s*<\/script>/g)!.at(-1)!;
    const sent: unknown[][] = [];
    let socket!: {
      onopen: () => void;
      onclose: () => void;
      onmessage: (e: { data: string }) => void;
      readyState: number;
    };
    vi.stubGlobal(
      "WebSocket",
      class {
        readyState = 1;
        constructor() {
          socket = this as unknown as typeof socket;
        }
        send(frame: string) {
          sent.push(JSON.parse(frame));
        }
        close() {}
      },
    );
    const w = window as unknown as { __ENV__?: unknown; __headStart?: Record<string, unknown> };
    w.__ENV__ = { VITE_SEARCH_RELAY_URL: "wss://search.example", VITE_HOUSE_OBSERVER: "a".repeat(64) };
    window.history.replaceState({}, "", "/?q=bitcoin");
    try {
      new Function(script.replace(/<\/?script>/g, ""))();
      socket.onopen();
      await new Promise((r) => setTimeout(r, 0));
      expect(sent.map((f) => f[1])).toEqual(["head", "rest"]);
      expect(sent[0].slice(2)).toEqual([{ kinds: [0], search: `bitcoin observer:${"a".repeat(64)}`, limit: 8 }]);
      expect(sent[1]).toHaveLength(2 + 7);
      const told: unknown[] = [];
      (w.__headStart!.listeners as ((f: unknown[]) => void)[]).push((f) => told.push(`${f[0]} ${f[1]}`));
      const say = (...frame: unknown[]) => socket.onmessage({ data: JSON.stringify(frame) });
      say("EVENT", "head", ev("p", 0));
      say("EOSE", "head");
      expect(w.__headStart).toMatchObject({ peopleComplete: true, complete: false, eose: false });
      say("EVENT", "rest", ev("n", 1));
      say("EOSE", "rest");
      expect(w.__headStart).toMatchObject({ restComplete: true, complete: true, eose: true });
      // Each REQ's end is told, for the sections following it.
      expect(told).toEqual(["EVENT head", "EOSE head", "EVENT rest", "EOSE rest"]);
      expect((w.__headStart!.events as NostrEvent[]).map((e) => e.id)).toEqual(["p", "n"]);
      // Its socket gone since is told too, once, and is no failure.
      socket.onclose();
      socket.onclose();
      expect(told.slice(4)).toEqual(["CLOSED null"]);
      expect(w.__headStart).toMatchObject({ over: true, complete: true, failed: false });
    } finally {
      vi.unstubAllGlobals();
      delete w.__ENV__;
      window.history.replaceState({}, "", "/");
    }
  });

  it("asks Latest at the same trust floor the app does", () => {
    // Plain words only reach here, so the query never carries a floor or a waiver of its own.
    expect(html).toContain(`var latest = fresh + " filter:rank:gte:${LATEST_RANK_FLOOR}";`);
  });

  it("leaves a socket the app is following to the app, past its 30s cleanup", () => {
    expect(html).toMatch(/setTimeout\(function \(\) \{\s*if \(head\.listeners\.length\) return;/);
  });

  it("asks All's one search exactly as the tab asks it: no kinds, best match, a page deep", () => {
    expect(html).toContain(`["REQ", "head", { search: q + perspective, limit: ${DEFAULT_LIMIT} }]`);
  });

  it("leaves All's head start out on a slow link, judged as lib/connection judges one", () => {
    // A hundred results of any kind compete with the bundle on a thin link (Fast 3G: ~4s later).
    expect(html).toMatch(/net\.saveData === true \|\| \/\(\^\|-\)2g\$\|\^3g\$\/\.test\(net\.effectiveType/);
  });

  it("keeps the house observer where services/trustSource looks for it", () => {
    // The key is spelled in two places — here and in trustSource — because an
    // inline script cannot import. If they drift, each pays its own round trip.
    expect(html).toContain('"brainstorm_house_observer"');
  });

  it("takes the house observer the deployment configured before looking it up", () => {
    // config.js loads before this script, so VITE_HOUSE_OBSERVER is in hand: no
    // round trip stands between the page and its first search (services/trustSource).
    // The read itself, not the comment above it: that is what must come after config.js.
    const read = "(window.__ENV__ || {}).VITE_HOUSE_OBSERVER";
    expect(html).toContain(read);
    expect(html.indexOf('<script src="/config.js"></script>')).toBeLessThan(html.indexOf(read));
  });

  it("stays out of the way of a reader who is signed in", () => {
    // Their Perspective is their own; the house's answer is not theirs, so the
    // app would discard it (ComposedResults) — better not to ask at all.
    expect(html).toMatch(/localStorage\.getItem\("brainstorm_active_account"\)/);
  });

  it("stays out of the way of a query carrying search grammar", () => {
    // A #tag or from: query changes what some sections ask for; the head start
    // asks the plain-words question only.
    expect(html).toMatch(/\/\[:#\]\/\.test\(q\)/);
  });
});
