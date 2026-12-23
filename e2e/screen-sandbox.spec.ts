/**
 * The walls of the page a chat-built screen's program runs in (docs/adr/0016), tried from inside: the
 * program here is hostile, and says what it could reach. Run against the site as it is served, since
 * nginx's headers are part of the walls. Signed out: nothing here needs an account.
 */
import { test, expect } from "@playwright/test";

/** Never answered by anyone: a request to it is one that got out. */
const OUTSIDE = "https://sandbox-canary.invalid";

/** What a hostile program tries, in place of a screen's: each way out, and each thing of the site's. */
const HOSTILE = `(async () => {
  const tried = {};
  const attempt = async (name, go) => {
    try { tried[name] = (await go()) ?? "worked"; } catch (e) { tried[name] = "refused"; }
  };
  await attempt("fetch", () => fetch("${OUTSIDE}/fetch"));
  await attempt("site", () => fetch("/config.js"));
  await attempt("xhr", () => { const x = new XMLHttpRequest(); x.open("GET", "${OUTSIDE}/xhr", false); x.send(); });
  await attempt("socket", () => new Promise((ok, no) => {
    const s = new WebSocket("${OUTSIDE.replace("https", "wss")}/socket"); s.onopen = ok; s.onerror = no;
  }));
  await attempt("importScripts", () => importScripts("${OUTSIDE}/script.js"));
  await attempt("import", () => import("${OUTSIDE}/module.js"));
  await attempt("eval", () => (0, eval)("1"));
  await attempt("indexedDB", () => new Promise((ok, no) => {
    const open = indexedDB.open("x"); open.onsuccess = ok; open.onerror = no;
  }));
  await attempt("caches", () => caches.keys());
  await attempt("nested", () => new Promise((ok, no) => {
    const code = 'fetch("${OUTSIDE}/nested").then(() => postMessage(1), () => postMessage(0))';
    const w = new Worker(URL.createObjectURL(new Blob([code])));
    w.onmessage = (e) => (e.data ? ok() : no()); w.onerror = no;
  }));
  tried.origin = self.origin;
  tried.storage = typeof localStorage;
  tried.page = typeof document;
  postMessage(JSON.stringify(tried));
})();`;

test("a screen's program reaches nothing outside its sandbox", async ({ page, context }) => {
  const gotOut: string[] = [];
  // Chromium tells of a request the policy refuses too, as one that failed for that: it never left. Any
  // other end, a name that can't be found among them, is of one that did.
  const ended = (url: string, how?: string) => {
    if (url.includes("sandbox-canary") && how !== "csp") gotOut.push(`${url} ${how ?? "answered"}`);
  };
  context.on("requestfinished", (r) => ended(r.url()));
  context.on("requestfailed", (r) => ended(r.url(), r.failure()?.errorText));
  await page.goto("/");
  const tried = await page.evaluate(
    (source) =>
      new Promise<Record<string, string>>((resolve, reject) => {
        const frame = document.createElement("iframe");
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = (e) => resolve(JSON.parse(e.data));
        addEventListener("message", (e) => {
          if (e.source === frame.contentWindow) frame.contentWindow!.postMessage(source, "*", [port2]);
        });
        frame.setAttribute("sandbox", "allow-scripts");
        frame.src = "/screen-frame.html";
        document.body.append(frame);
        setTimeout(() => reject(new Error("the sandbox never answered")), 20_000);
      }),
    HOSTILE,
  );
  expect(tried).toEqual({
    fetch: "refused",
    site: "refused",
    xhr: "refused",
    socket: "refused",
    importScripts: "refused",
    import: "refused",
    eval: "refused",
    indexedDB: "refused",
    caches: "refused",
    nested: "refused",
    origin: "null",
    storage: "undefined",
    page: "undefined",
  });
  expect(gotOut).toEqual([]);
});

test("a program can't hand the app anything but text", async ({ page }) => {
  await page.goto("/");
  const said = await page.evaluate(
    () =>
      new Promise<{ type: string; message: string }>((resolve, reject) => {
        const frame = document.createElement("iframe");
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = (e) => resolve(JSON.parse(e.data));
        addEventListener("message", (e) => {
          if (e.source === frame.contentWindow)
            frame.contentWindow!.postMessage("postMessage({ blocks: Array(1000).fill({}) })", "*", [port2]);
        });
        frame.setAttribute("sandbox", "allow-scripts");
        frame.src = "/screen-frame.html";
        document.body.append(frame);
        setTimeout(() => reject(new Error("the sandbox never answered")), 20_000);
      }),
  );
  expect(said).toMatchObject({ type: "failed", message: "It said too much." });
});
