import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { INSTALL_EXTRAS, notificationPath, strategyFor } from "./sw";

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
    ]) {
      expect(strategyFor(at(path), page, ORIGIN)).toBeNull();
      expect(strategyFor(at(path), fetch, ORIGIN)).toBeNull();
    }
  });

  // nginx forbids framing /connect (the consent page): its answer must be the one
  // that loads, never the shell kept from another path, which carries no such header.
  it("leaves the consent page's load to nginx, and only that path", () => {
    for (const path of ["/connect", "/connect/", "/Connect", "/connect?request=abc"])
      expect(strategyFor(at(path), page, ORIGIN)).toBeNull();
    for (const path of ["/connections", "/connect/x"]) expect(strategyFor(at(path), page, ORIGIN)).toBe("shell");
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
