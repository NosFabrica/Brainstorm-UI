/**
 * The common pages' code is fetched once the app is idle, one page after
 * another, so moving to them later shows the page, not a loading screen. Not
 * on Data Saver or a slow connection: the reader's data is theirs.
 */
import { describe, expect, it, vi } from "vitest";
import { BehaviorSubject } from "rxjs";
import { pageFor, setWarmAssistant, warmAppRoutes, WarmAssistant, warmRoutes } from "./warmRoutes";

const page = (log: string[], name: string) => ({
  preload: vi.fn(async () => {
    log.push(name);
  }),
});

describe("warmRoutes", () => {
  it("fetches nothing until idle, then each page in turn", async () => {
    const log: string[] = [];
    let idle: (() => void) | null = null;
    const pages = [page(log, "post"), page(log, "hashtag"), page(log, "dashboard")];
    warmRoutes(pages, { whenIdle: (run) => (idle = run), speed: () => "normal" });
    expect(log).toEqual([]);
    // Each in an idle moment of its own: running one page's code is not a reason to run the next's.
    for (const fetched of [["post"], ["post", "hashtag"], ["post", "hashtag", "dashboard"]]) {
      const now = idle!;
      idle = null;
      now();
      expect(log).toEqual(fetched);
      await new Promise((r) => setTimeout(r, 0));
    }
    expect(idle).toBeNull();
  });

  it("stops where the connection has turned poor since", async () => {
    const log: string[] = [];
    let speed: "normal" | "slow" = "normal";
    warmRoutes([page(log, "post"), page(log, "hashtag")], { whenIdle: (run) => run(), speed: () => speed });
    speed = "slow";
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(["post"]);
  });

  it("fetches nothing on Data Saver or a slow connection", async () => {
    const log: string[] = [];
    for (const speed of ["slow", "very-slow"] as const) {
      // Assigned in the callback, which narrowing cannot see: typed by a cast so `idle` stays callable.
      let idle = null as (() => void) | null;
      warmRoutes([page(log, "post")], { whenIdle: (run) => (idle = run), speed: () => speed });
      idle?.();
    }
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual([]);
  });
});

/**
 * Who is visiting decides what is warmed: an anonymous reader gets search and
 * sign-in at once, the post page once they start using the app, and the
 * dashboard never; a signed-in reader gets their own pages, and not sign-in.
 */
describe("warmAppRoutes", () => {
  const setup = (speed: "normal" | "slow" = "normal", who?: { pubkey: string }) => {
    const log: string[] = [];
    const idle: (() => void)[] = [];
    const active$ = new BehaviorSubject<{ pubkey: string } | undefined>(who);
    const target = new EventTarget();
    const pages = {
      anonymous: [page(log, "search"), page(log, "login")],
      signedIn: [page(log, "dashboard"), page(log, "post")],
      onInteraction: [page(log, "post")],
    };
    const stop = warmAppRoutes(pages, {
      active$,
      target,
      whenIdle: (run) => idle.push(run),
      speed: () => speed,
    });
    const runIdle = async () => {
      while (idle.length) {
        idle.shift()!();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    return { log, active$, target, runIdle, stop };
  };

  it("warms only the light pages for an anonymous reader who does nothing", async () => {
    const { log, runIdle } = setup();
    await runIdle();
    expect(log).toEqual(["search", "login"]);
  });

  it("warms the post page after an anonymous reader's first interaction", async () => {
    const { log, target, runIdle } = setup();
    await runIdle();
    target.dispatchEvent(new Event("pointerdown"));
    target.dispatchEvent(new Event("keydown"));
    await runIdle();
    expect(log).toEqual(["search", "login", "post"]);
  });

  it("warms the dashboard and the post page once someone is signed in", async () => {
    const { log, active$, runIdle } = setup();
    await runIdle();
    active$.next({ pubkey: "a" });
    active$.next({ pubkey: "b" });
    await runIdle();
    expect(log).toEqual(["search", "login", "dashboard", "post"]);
  });

  it("warms no visitor's page for a reader who arrives signed in, in use or not", async () => {
    const { log, target, runIdle } = setup("normal", { pubkey: "a" });
    target.dispatchEvent(new Event("pointerdown"));
    await runIdle();
    expect(log).toEqual(["dashboard", "post"]);
  });

  it("warms nothing on a slow connection, whoever it is", async () => {
    const { log, active$, target, runIdle } = setup("slow");
    active$.next({ pubkey: "a" });
    target.dispatchEvent(new Event("pointerdown"));
    await runIdle();
    expect(log).toEqual([]);
  });

  it("stops listening once stopped", async () => {
    const { log, active$, target, runIdle, stop } = setup();
    stop();
    active$.next({ pubkey: "a" });
    target.dispatchEvent(new Event("pointerdown"));
    await runIdle();
    expect(log).toEqual(["search", "login"]);
  });
});

describe("the Assistant's chat", () => {
  it("is fetched only while this reader has one", async () => {
    const log: string[] = [];
    await WarmAssistant.preload();
    setWarmAssistant(page(log, "chat"));
    await WarmAssistant.preload();
    setWarmAssistant(null);
    await WarmAssistant.preload();
    expect(log).toEqual(["chat"]);
  });
});

describe("pageFor", () => {
  it("answers the first page that opens the path, or none", () => {
    const mine = page([], "mine");
    const tag = page([], "tag");
    const pages = [
      [/^\/tags\/mine$/, mine],
      [/^\/tags\//, tag],
    ] as const;
    expect(pageFor(pages, "/tags/mine")).toBe(mine);
    expect(pageFor(pages, "/tags/npub1/trams")).toBe(tag);
    expect(pageFor(pages, "/elsewhere")).toBeUndefined();
  });
});
