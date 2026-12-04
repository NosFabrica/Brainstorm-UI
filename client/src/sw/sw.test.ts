import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fromNetwork, INSTALL_EXTRAS, notificationPath, strategyFor } from "./sw";

const ORIGIN = "https://brainstorm.world";
const page = { method: "GET", mode: "navigate" };
const fetch = { method: "GET", mode: "cors" };
const at = (path: string) => new URL(path, ORIGIN);

describe("what the worker does with a request", () => {
  it("serves every page load from the shell, whatever the path", () => {
    for (const path of ["/", "/messages/abc", "/p/npub1xyz", "/e/nevent1abc?x=1", "/dashboard"])
      expect(strategyFor(at(path), page, ORIGIN)).toBe("shell");
  });

  it("leaves what nginx answers itself to nginx, page load or not", () => {
    for (const path of [
      "/og/p/abc.png",
      "/link-preview?url=x",
      "/.well-known/nostr.json",
      "/bot",
      "/robots.txt",
      "/built-on/v1.css",
      "/built-on/",
      "/github/users/octocat",
      "/openlibrary/isbn/9780140328721.json",
      "/osm/search?q=Coque",
    ]) {
      expect(strategyFor(at(path), page, ORIGIN)).toBeNull();
      expect(strategyFor(at(path), fetch, ORIGIN)).toBeNull();
    }
  });

  // The MCP's sign-in starts with the AI app opening /oauth/authorize in the person's
  // browser on this host; the kept shell would answer it with the app and sign-in would
  // never reach the server. The same for /mcp itself and its server card.
  it("leaves the Brainstorm MCP's paths to the server, page load or not", () => {
    for (const path of [
      "/oauth/authorize?response_type=code&client_id=x",
      "/oauth/requests/abc",
      "/oauth/token",
      "/mcp",
      "/mcp/",
      "/mcp/server-card",
      "/%6Fauth/authorize",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-protected-resource/mcp",
    ]) {
      expect(strategyFor(at(path), page, ORIGIN)).toBeNull();
      expect(strategyFor(at(path), fetch, ORIGIN)).toBeNull();
    }
    // What the ingress leaves to the UI stays the app's.
    for (const path of ["/mcpfoo", "/mcp-x", "/oauth", "/OAuth/authorize", "/developers/mcp", "/settings/openrouter"])
      expect(strategyFor(at(path), page, ORIGIN)).toBe("shell");
  });

  // nginx forbids framing /connect (the consent page): its answer must be the one
  // that loads, never the shell kept from another path, which carries no such header.
  // Answered from the network by the worker itself, so the navigation preload it
  // already asked for is the answer, not a second request beside it.
  it("answers the consent page's load from nginx, and only that path's", () => {
    for (const path of ["/connect", "/connect/", "/Connect", "/connect?request=abc"])
      expect(strategyFor(at(path), page, ORIGIN)).toBe("network");
    for (const path of ["/connections", "/connect/x"]) expect(strategyFor(at(path), page, ORIGIN)).toBe("shell");
    expect(strategyFor(at("/connect"), fetch, ORIGIN)).toBeNull();
  });

  // wouter decodes the path before routing (decodeURI), and nginx before matching its
  // locations, so `/%63onnect` is the consent page to both: never the kept shell.
  it("knows the consent page however its path is escaped", () => {
    for (const path of ["/%63onnect", "/%43onnect/", "/conn%65ct?request=abc"])
      expect(strategyFor(at(path), page, ORIGIN)).toBe("network");
    // Not a path wouter can decode: it routes it as written, and so does this.
    expect(strategyFor(at("/connect%E0%A4%A"), page, ORIGIN)).toBe("shell");
  });

  it("keeps a thumbnail an image asks for, and leaves one opened as a page to nginx", () => {
    // Kept only once the installed app has run here; the worker decides that, not this.
    expect(strategyFor(at("/img/rs:fill:96/plain/https://x/a.png"), { method: "GET", mode: "no-cors" }, ORIGIN)).toBe(
      "thumbnail",
    );
    expect(strategyFor(at("/img/rs:fill:96/plain/https://x/a.png"), page, ORIGIN)).toBeNull();
  });

  it("keeps hashed assets for good, but not video (range requests)", () => {
    expect(strategyFor(at("/assets/index-abc.js"), fetch, ORIGIN)).toBe("cache-first");
    expect(strategyFor(at("/assets/figtree-latin-wght-normal-abc.woff2"), fetch, ORIGIN)).toBe("cache-first");
    expect(strategyFor(at("/assets/hero-abc.webp"), fetch, ORIGIN)).toBe("cache-first");
    expect(strategyFor(at("/assets/about_hero-abc.mp4"), fetch, ORIGIN)).toBeNull();
  });

  it("asks the network first for what a deploy rewrites", () => {
    expect(strategyFor(at("/config.js"), fetch, ORIGIN)).toBe("network-first");
    expect(strategyFor(at("/site.webmanifest"), fetch, ORIGIN)).toBe("network-first");
  });

  it("answers icons from the cache and refreshes them behind", () => {
    expect(strategyFor(at("/icons/icon-192.png"), fetch, ORIGIN)).toBe("stale-while-revalidate");
    expect(strategyFor(at("/favicon.svg"), fetch, ORIGIN)).toBe("stale-while-revalidate");
    expect(strategyFor(at("/brand/symbol-white.svg"), fetch, ORIGIN)).toBe("stale-while-revalidate");
  });

  it("never touches another origin, a write, or anything it wasn't told about", () => {
    expect(strategyFor(new URL("https://brainstormserver.nosfabrica.com/user/self"), fetch, ORIGIN)).toBeNull();
    expect(strategyFor(at("/assets/index-abc.js"), { method: "POST", mode: "cors" }, ORIGIN)).toBeNull();
    expect(strategyFor(at("/something.json"), fetch, ORIGIN)).toBeNull();
  });
});

describe("what the worker keeps when it installs", () => {
  it("keeps the wordmark, so an installed app's first launch offline isn't missing it", () => {
    for (const file of ["/brand/wordmark.svg", "/brand/wordmark-white.svg", "/brand/wordmark-black.svg"])
      expect(INSTALL_EXTRAS).toContain(file);
  });

  it("names only files the build ships, each one served from what it kept", () => {
    for (const file of INSTALL_EXTRAS) {
      expect(existsSync(resolve(__dirname, "../../public", file.slice(1))), file).toBe(true);
      expect(strategyFor(at(file), fetch, ORIGIN), file).not.toBeNull();
    }
  });
});

describe("where a tapped notification opens", () => {
  it("on the path it names, here", () => {
    expect(notificationPath("/messages/abc", ORIGIN)).toBe("/messages/abc");
    expect(notificationPath("/e/nevent1abc?x=1#reply", ORIGIN)).toBe("/e/nevent1abc?x=1#reply");
  });

  it("never on another site, however the url is spelled", () => {
    for (const url of [
      "//evil.example/",
      "/\\evil.example",
      "/\t/evil.example",
      "/.//evil.example",
      "https://evil.example/",
      "javascript:alert(1)",
      "messages",
      42,
      null,
      undefined,
    ])
      expect(notificationPath(url, ORIGIN), String(url)).toBe("/");
  });
});

describe("a page load the worker answers from the network", () => {
  afterEach(() => vi.unstubAllGlobals());
  const request = new Request(`${ORIGIN}/connect?request=abc`);

  it("is the navigation preload's answer when the browser made one", async () => {
    const preloaded = new Response("from nginx");
    const network = vi.fn();
    vi.stubGlobal("fetch", network);
    expect(await fromNetwork({ request, preloadResponse: Promise.resolve(preloaded) })).toBe(preloaded);
    expect(network).not.toHaveBeenCalled();
  });

  // preloadResponse resolves to undefined when preload is off, or wasn't used for this load.
  it("is fetched when there was no preload", async () => {
    const fetched = new Response("from nginx");
    const network = vi.fn(async () => fetched);
    vi.stubGlobal("fetch", network);
    expect(await fromNetwork({ request, preloadResponse: Promise.resolve(undefined) })).toBe(fetched);
    expect(network).toHaveBeenCalledWith(request);
  });
});
