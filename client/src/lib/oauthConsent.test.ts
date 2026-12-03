// @vitest-environment node
import { describe, expect, it } from "vitest";
import { appWebsite, isLoopbackHost, isRequestGone, returnUrl, shortNpub } from "./oauthConsent";

describe("returnUrl", () => {
  it("follows an http(s) address on the host the person was shown", () => {
    expect(returnUrl("https://claude.ai/api/mcp/auth_callback?code=c&state=s", "claude.ai")).toBe(
      "https://claude.ai/api/mcp/auth_callback?code=c&state=s",
    );
    expect(returnUrl("https://chatgpt.com/connector_platform_oauth_redirect?code=c", "ChatGPT.com")).toBe(
      "https://chatgpt.com/connector_platform_oauth_redirect?code=c",
    );
  });

  it("matches the host with or without its port, as the server may send either", () => {
    expect(returnUrl("http://127.0.0.1:33418/callback?code=c", "127.0.0.1")).toBe(
      "http://127.0.0.1:33418/callback?code=c",
    );
    expect(returnUrl("http://127.0.0.1:33418/callback?code=c", "127.0.0.1:33418")).toBe(
      "http://127.0.0.1:33418/callback?code=c",
    );
    expect(returnUrl("http://[::1]:8080/cb?code=c", "::1")).toBe("http://[::1]:8080/cb?code=c");
    expect(returnUrl("http://[::1]:8080/cb?code=c", "[::1]:8080")).toBe("http://[::1]:8080/cb?code=c");
  });

  it("refuses anything that isn't an http(s) address", () => {
    expect(returnUrl("javascript:alert(1)", "claude.ai")).toBeNull();
    expect(returnUrl("data:text/html,hi", "claude.ai")).toBeNull();
    expect(returnUrl("/relative/path", "claude.ai")).toBeNull();
    expect(returnUrl("", "claude.ai")).toBeNull();
  });

  it("refuses a host the person wasn't shown, look-alikes included", () => {
    expect(returnUrl("https://evil.example/cb", "claude.ai")).toBeNull();
    expect(returnUrl("https://claude.ai.evil.example/cb", "claude.ai")).toBeNull();
    expect(returnUrl("https://claude.ai@evil.example/cb", "claude.ai")).toBeNull();
    expect(returnUrl("http://127.0.0.1:1/cb", "127.0.0.1:2")).toBeNull();
    expect(returnUrl("https://claude.ai/cb", "")).toBeNull();
  });
});

describe("isLoopbackHost", () => {
  it("knows an app on this device", () => {
    for (const host of [
      "localhost",
      "localhost:3000",
      "127.0.0.1",
      "127.0.0.1:33418",
      "::1",
      "[::1]:8080",
      "app.localhost",
    ]) {
      expect(isLoopbackHost(host)).toBe(true);
    }
  });

  it("and a website", () => {
    for (const host of ["claude.ai", "chatgpt.com", "localhost.evil.example", "127.0.0.1.evil.example", "10.0.0.1"]) {
      expect(isLoopbackHost(host)).toBe(false);
    }
  });
});

describe("appWebsite", () => {
  it("links an http(s) home page and prints its host", () => {
    expect(appWebsite("https://claude.ai")).toEqual({ href: "https://claude.ai/", host: "claude.ai" });
  });

  it("drops anything else", () => {
    expect(appWebsite("javascript:alert(1)")).toBeNull();
    expect(appWebsite("claude.ai")).toBeNull();
    expect(appWebsite(null)).toBeNull();
  });
});

describe("isRequestGone", () => {
  it("is a 404 or a 410, nothing else", () => {
    expect(isRequestGone({ status: 404 })).toBe(true);
    expect(isRequestGone({ status: 410 })).toBe(true);
    expect(isRequestGone({ status: 500 })).toBe(false);
    expect(isRequestGone(new Error("x"))).toBe(false);
    expect(isRequestGone(null)).toBe(false);
  });
});

describe("shortNpub", () => {
  it("keeps both ends of a key", () => {
    expect(shortNpub("npub17ngcvm59n9trc5kwam03rs5ts4n7gewxax53m7f2m4f464ls92cqr5qjta")).toBe("npub17ngcvm5…r5qjta");
  });
});
