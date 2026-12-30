import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeEach, expect, vi } from "vitest";
import { __resetAsks } from "@/lib/askOnce";
import { __resetListEdits } from "@/lib/listEdits";
import { eventStore } from "@/lib/eventStore";
import { cleanup } from "@testing-library/react";
import { RelayPool } from "applesauce-relay";
import { relaySocketsAllowed } from "@/test/relaySockets";

// Suites that need no DOM opt into the node environment — jsdom's TextEncoder
// hands back a foreign-realm Uint8Array, which @noble's strict checks reject, so
// anything that hashes or encrypts runs there instead.
const hasDom = typeof window !== "undefined";

// Billing dates and money render in the reader's locale, so assertions here
// spell out the en-US form and `npm test` pins LC_ALL to match. Node resolves
// the default locale at process start, which is why the pin lives in the
// script rather than in this file.

// api.ts captures VITE_API_URL at module load — provide a stable test base URL.
// `.invalid` (RFC 6761) fails to resolve at once everywhere. It was `test.local`,
// which macOS sends to multicast DNS: a test that reached the network unmocked
// (the house observer's /.well-known lookup) waited ~5s and timed out, on a Mac only.
if (hasDom) {
  window.__ENV__ = {
    VITE_API_URL: "http://test.invalid",
    VITE_NIP85_RELAY_URL: "wss://test.invalid",
  };
}

// No test reaches the network. Each starts with a fetch that refuses and remembers;
// a test that mocks fetch (vi.stubGlobal, vi.spyOn) replaces it as before. One that
// asked the network anyway fails in afterEach — code under test usually swallows
// fetch errors, which is how 26 requests to wavlake, mempool.space, NIP-05 hosts and
// the test API went unnoticed (slow, and flaky offline). TEST_FETCH_GUARD=warn
// reports instead of failing.
const unmocked: string[] = [];
const refuse = (input: RequestInfo | URL) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  unmocked.push(url);
  return Promise.reject(new TypeError(`unmocked fetch in a test: ${url}`));
};
const realFetch = globalThis.fetch;
beforeEach(() => {
  unmocked.length = 0;
  // Only ever in place of the real one: a suite's own mock (some stub once, at the
  // top of the file) stays.
  if (globalThis.fetch === realFetch) globalThis.fetch = refuse as typeof fetch;
});
afterEach(() => {
  if (!unmocked.length) return;
  const urls = [...new Set(unmocked)];
  unmocked.length = 0;
  const message = `This test reached the network (mock fetch): ${urls.join(", ")}`;
  if (process.env.TEST_FETCH_GUARD === "warn") console.warn(`[fetch-guard] ${message}`);
  else throw new Error(message);
});

// Nobody is Compromised unless a test says so. Every row that names a person asks
// (services/compromised), which would send each of those suites to the network; the
// suites that are about it `vi.unmock("@/services/compromised")` and mock fetch.
vi.mock("@/services/compromised", () => ({
  lookupCompromised: () => Promise.resolve(null),
  settledCompromised: () => null,
  replacedCompromised: () => null,
  subscribeCompromised: () => () => {},
  compromisedVersion: () => 0,
  hasSettledCompromised: () => true,
  __resetCompromised: () => {},
}));

// No relay takes the read token unless a test says so. Every read of a scorer's 30382s asks its
// relay's NIP-11 document (lib/readToken); the suite about it unmocks this.
vi.mock("@/lib/readToken", () => ({
  lookUpReadToken: vi.fn(() => Promise.resolve(false)),
  withReadToken: vi.fn((filter: unknown) => Promise.resolve(filter)),
  scoreCardFilter: vi.fn((taPubkey: string, _relay: string, rest: object) =>
    Promise.resolve({ kinds: [30382], authors: [taPubkey], ...rest }),
  ),
  readTokenFor: vi.fn(() => false),
  expectReadToken: () => {},
  documentNamesReadToken: () => false,
  clearReadTokenCache: () => {},
}));

// Nobody has answered anything unless a test says so. Every card and search result asks who has
// (services/replyCounts); a suite about it mocks an answer of its own, or unmocks this.
vi.mock("@/services/replyCounts", () => ({ askAnswersTo: () => Promise.resolve([]) }));

// No Web Locks unless a test brings its own. Node has them, and they are process-wide:
// a signer request a test leaves hanging under fake timers (never reaching its
// timeout) held accounts/extension's lock into every later test in the file.
if (typeof navigator !== "undefined" && "locks" in navigator)
  Object.defineProperty(navigator, "locks", { value: undefined, configurable: true, writable: true });

// jsdom has no matchMedia either, and usePrefersReducedMotion calls it at
// MODULE LOAD (so any suite importing the share components needs it).
if (hasDom && typeof window.matchMedia === "undefined") {
  window.matchMedia = ((query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList) as typeof window.matchMedia;
}

// jsdom has no Web Animations either: `element.animate(…)` is what the home
// hero replays when the wordmark is pressed. A no-op Animation keeps a click
// on the wordmark from throwing where the browser would just not animate.
if (hasDom && typeof Element.prototype.animate === "undefined") {
  Element.prototype.animate = (() =>
    ({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      reverse() {},
      finished: Promise.resolve(),
      onfinish: null,
      oncancel: null,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as Animation) as typeof Element.prototype.animate;
}

// jsdom has no ResizeObserver, and Radix primitives (Checkbox, Slider, …) call it
// in a layout effect — without this they throw on mount.
if (hasDom && typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom has no IntersectionObserver; FeedVideo's autoplay-in-view needs it.
if (hasDom && typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
    root = null;
    rootMargin = "";
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
}

/** Every relay a test asked for, and where from, until the guard below reads them. */
const dialled: { test: string; url: string; from: string }[] = [];
/** Where the app opened a socket: its own frames, not rxjs's or applesauce's. */
const appFrames = (stack = "") =>
  stack
    .split("\n")
    .filter(
      (line) =>
        line.includes("/client/src/") &&
        !line.includes("/client/src/test/setup.ts") &&
        !line.includes("/client/src/lib/relayPool.ts"),
    )
    .slice(0, 6)
    .map((line) => line.trim())
    .join("\n    ");
function deepStack(): string | undefined {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 80;
  const { stack } = new Error();
  Error.stackTraceLimit = limit;
  return stack;
}

// No unit test talks to a real relay. Node ships a real WebSocket, so anything
// that reaches the relay pool unmocked would dial the public relays — and a
// connection that lands after its file has finished fires its event into the
// NEXT file's jsdom, failing a test that did nothing ("The "event" argument must
// be an instance of Event. Received an instance of Event"). This one never
// connects: a relay that is simply not answering. Suites that need a socket to
// behave stub their own.
class OfflineWebSocket extends EventTarget {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readonly url: string;
  readyState: number = OfflineWebSocket.CONNECTING;
  binaryType = "blob";
  bufferedAmount = 0;
  extensions = "";
  protocol = "";
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  onclose: ((event: Event) => void) | null = null;

  constructor(url: string | URL) {
    super();
    this.url = String(url);
    dialled.push({
      test: expect.getState().currentTestName ?? "(outside a test)",
      url: this.url,
      from: appFrames(deepStack()),
    });
  }

  send(): void {}

  close(): void {
    if (this.readyState === OfflineWebSocket.CLOSED) return;
    this.readyState = OfflineWebSocket.CLOSED;
    const event = new Event("close");
    this.onclose?.(event);
    this.dispatchEvent(event);
  }
}
globalThis.WebSocket = OfflineWebSocket as unknown as typeof WebSocket;

// The pool opens a relay's socket only once something subscribes, which can be after the
// test that asked has ended; and a relay asked once in a file is not dialled again. So an
// ask is caught where it is made: the pool handing out a relay for a request. A pool given
// a socket of its own (a fake relay a test drives) is not asking the network.
const handOut = RelayPool.prototype.relay;
RelayPool.prototype.relay = function relay(this: RelayPool, url: string) {
  const test = expect.getState().currentTestName;
  const ownSocket = (this.options as { WebSocket?: unknown } | undefined)?.WebSocket;
  if (test && (!ownSocket || ownSocket === OfflineWebSocket)) dialled.push({ test, url, from: appFrames(deepStack()) });
  return handOut.call(this, url);
};

// A test that dials a relay fails, as one that fetches does: the socket above never
// opens, so the code under test only waits out its deadline (a routing lookup's 2.5 s):
// seven tests opened 36 such sockets unnoticed. Mock the read instead (the module-level service, or put
// the events in the store). A suite that drives this socket on purpose calls
// `allowRelaySockets()` (test/relaySockets.ts). TEST_WS_GUARD=warn reports instead.
function failDialled(): void {
  if (!dialled.length) return;
  const [first] = dialled;
  const urls = [...new Set(dialled.map((d) => d.url))];
  dialled.length = 0;
  if (relaySocketsAllowed()) return;
  const message =
    `This test dialled a relay (mock the read): ${first.test}: ${urls.join(", ")}` +
    (first.from ? `\n  first from:\n    ${first.from}` : "");
  if (process.env.TEST_WS_GUARD === "warn") console.warn(`[ws-guard] ${message}`);
  else throw new Error(message);
}
afterEach(failDialled);
// A socket a test's leftovers open after the file's last test (a loader's batch window).
afterAll(failDialled);

/**
 * The app's EventStore is a module singleton: without this, what one test added
 * (a fetcher's answer, a publish) was still there for the next, which could pass
 * only because of it. Its deletions go too: they live in the store's delete
 * manager, not as events. A test that mocks `@/lib/eventStore` empties the real
 * one here, harmlessly.
 */
function resetEventStore(): void {
  for (const event of eventStore.getByFilters({})) eventStore.remove(event);
  // Its delete manager is private and has no reset: what it remembers is two maps.
  const { deletes } = eventStore as unknown as {
    deletes: { deletedIds: Map<unknown, unknown>; deletedIdentifiers: Map<unknown, unknown> };
  };
  deletes.deletedIds.clear();
  deletes.deletedIdentifiers.clear();
}

beforeEach(() => {
  if (hasDom) localStorage.clear();
  __resetAsks();
  __resetListEdits();
  resetEventStore();
});

afterEach(() => {
  if (hasDom) cleanup();
});
