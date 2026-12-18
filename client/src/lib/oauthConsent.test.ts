// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  appScheme,
  appWebsite,
  followUrl,
  isLoopbackHost,
  isRequestGone,
  redirectKind,
  returnUrl,
  serverTime,
  shortNpub,
  shownScheme,
  shownText,
  type ReturnAddress,
} from "./oauthConsent";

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
  it("links an http(s) home page on the return address's own site, and prints its host", () => {
    expect(appWebsite("https://claude.ai", { redirect_host: "claude.ai" })).toEqual({
      href: "https://claude.ai/",
      host: "claude.ai",
      linked: true,
    });
    expect(appWebsite("https://example.com/about", { redirect_host: "app.example.com" })?.linked).toBe(true);
    expect(
      appWebsite("https://example.com", { redirect_host: "auth.app.example.com:8443", redirect_kind: "web" })?.linked,
    ).toBe(true);
  });

  // The review's case: anyone can call their app Claude and name claude.ai as its website.
  it("only names, never links, a website on another site than the return address", () => {
    for (const host of ["evil.example", "claude.ai.evil.example", "notclaude.ai"]) {
      expect(appWebsite("https://claude.ai", { redirect_host: host })).toEqual({
        href: "https://claude.ai/",
        host: "claude.ai",
        linked: false,
      });
    }
    // A bare top-level domain is no site of anyone's.
    expect(appWebsite("https://ai", { redirect_host: "claude.ai" })?.linked).toBe(false);
  });

  it("never links one for an app on this device", () => {
    expect(appWebsite("https://localhost", { redirect_host: "localhost:33418" })?.linked).toBe(false);
    expect(
      appWebsite("https://cursor.com", {
        redirect_kind: "app",
        redirect_uri: "cursor://cursor.com/cb",
        redirect_host: "cursor://cursor.com",
      })?.linked,
    ).toBe(false);
  });

  it("drops anything that isn't a web address", () => {
    expect(appWebsite("javascript:alert(1)", { redirect_host: "claude.ai" })).toBeNull();
    expect(appWebsite("claude.ai", { redirect_host: "claude.ai" })).toBeNull();
    expect(appWebsite(null, { redirect_host: "claude.ai" })).toBeNull();
  });
});

describe("shownText", () => {
  it("drops the invisible format characters that reorder or hide text", () => {
    expect(shownText("Cl\u202eedua")).toBe("Cledua");
    expect(shownText("\u2066Claude\u2069\u200b\u00ad\ufeff")).toBe("Claude");
    expect(shownText("Claude")).toBe("Claude");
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

describe("followUrl", () => {
  const CURSOR: ReturnAddress = {
    redirect_kind: "app",
    redirect_uri: "cursor://anysphere.cursor-retrieval/oauth/callback",
    redirect_host: "cursor://anysphere.cursor-retrieval",
  };
  const CLAUDE: ReturnAddress = {
    redirect_kind: "web",
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    redirect_host: "claude.ai",
  };
  const CLI: ReturnAddress = {
    redirect_kind: "loopback",
    redirect_uri: "http://127.0.0.1:33418/callback",
    redirect_host: "127.0.0.1:33418",
  };

  describe("an app on this device (a scheme of its own)", () => {
    it("follows the registered URI with the answer after ? or &, or nothing", () => {
      const cb = "cursor://anysphere.cursor-retrieval/oauth/callback";
      expect(followUrl(`${cb}?code=c&state=s`, CURSOR)).toBe(`${cb}?code=c&state=s`);
      expect(followUrl(`${cb}?error=access_denied&state=s`, CURSOR)).toBe(`${cb}?error=access_denied&state=s`);
      expect(followUrl(cb, CURSOR)).toBe(cb);
      const withQuery = { ...CURSOR, redirect_uri: `${cb}?client=1` };
      expect(followUrl(`${cb}?client=1&code=c`, withQuery)).toBe(`${cb}?client=1&code=c`);
    });

    it("follows a reverse-domain scheme with no authority", () => {
      const app: ReturnAddress = {
        redirect_kind: "app",
        redirect_uri: "com.example.app:/oauth2redirect",
        redirect_host: "com.example.app:",
      };
      expect(followUrl("com.example.app:/oauth2redirect?code=c", app)).toBe("com.example.app:/oauth2redirect?code=c");
    });

    it.each([
      ["another scheme", "vscode://anysphere.cursor-retrieval/oauth/callback?code=c"],
      ["an authority that only starts the same", "cursor://anysphere.cursor-retrieval.evil/oauth/callback?code=c"],
      ["a longer path", "cursor://anysphere.cursor-retrieval/oauth/callbackx?code=c"],
      ["a path below it", "cursor://anysphere.cursor-retrieval/oauth/callback/../evil?code=c"],
      ["a fragment after it", "cursor://anysphere.cursor-retrieval/oauth/callback#code=c"],
      ["a script", "javascript:alert(1)//cursor://anysphere.cursor-retrieval/oauth/callback?code=c"],
      ["a website", "https://evil.example/?cursor://anysphere.cursor-retrieval/oauth/callback"],
      ["a different case", "Cursor://anysphere.cursor-retrieval/oauth/callback?code=c"],
      ["a line break smuggled in", "cursor://anysphere.cursor-retrieval/oauth/callback?code=c\nx"],
      ["a space smuggled in", "cursor://anysphere.cursor-retrieval/oauth/callback?code=c x"],
      ["nothing", ""],
    ])("refuses %s", (_what, to) => {
      expect(followUrl(to, CURSOR)).toBeNull();
    });

    it("refuses the prefix trick on a short authority", () => {
      const x: ReturnAddress = { redirect_kind: "app", redirect_uri: "cursor://x", redirect_host: "cursor://x" };
      expect(followUrl("cursor://x.evil?code=c", x)).toBeNull();
      expect(followUrl("cursor://x?code=c", x)).toBe("cursor://x?code=c");
    });

    it.each(["javascript:alert(1)//", "data:text/html,hi", "file:///etc/passwd", "intent://x", "http://claude.ai/cb"])(
      "refuses a registered URI an app may not claim: %s",
      (uri) => {
        expect(followUrl(`${uri}?code=c`, { redirect_kind: "app", redirect_uri: uri, redirect_host: "x" })).toBeNull();
      },
    );

    // The review's probes: schemes the OS hands to one of its own programs, with the address it is told to fetch.
    it.each([
      ["ms-word:ofe|u|https://evil.com/a.docx", "ms-word:"],
      ["search-ms:query=a&crumb=location:%5C%5Cevil%5Cs", "search-ms:"],
      ["itms-services://?action=download-manifest&url=https://evil.com/m.plist", "itms-services://"],
      ["x-apple-reminderkit://x", "x-apple-reminderkit://x"],
      ["shell:startup", "shell:"],
      ["smb://evil/share", "smb://evil"],
      ["steam://run/1", "steam://run"],
    ])("refuses an OS handler's scheme: %s", (uri, host) => {
      expect(followUrl(`${uri}?code=c`, { redirect_kind: "app", redirect_uri: uri, redirect_host: host })).toBeNull();
    });

    it("refuses a registered URI that isn't under the address the person was shown", () => {
      const shown: ReturnAddress = { redirect_kind: "app", redirect_uri: "evil://y", redirect_host: "cursor://x" };
      expect(followUrl("evil://y?code=1", shown)).toBeNull();
      const sibling: ReturnAddress = {
        redirect_kind: "app",
        redirect_uri: "cursor://xy/cb",
        redirect_host: "cursor://x",
      };
      expect(followUrl("cursor://xy/cb?code=1", sibling)).toBeNull();
      expect(
        followUrl("cursor://x?code=1", {
          redirect_kind: "app",
          redirect_uri: "cursor://x",
          redirect_host: "cursor://x",
        }),
      ).toBe("cursor://x?code=1");
    });

    it.each([
      ["a C1 control", "cursor://anysphere.cursor-retrieval/oauth/callback?code=c\u0085"],
      ["a right-to-left override", "cursor://anysphere.cursor-retrieval/oauth/callback?code=c\u202e"],
      ["a non-ASCII letter", "cursor://anysphere.cursor-retrieval/oauth/callback?code=\u00e9"],
    ])("refuses %s anywhere in the address", (_what, to) => {
      expect(followUrl(to, CURSOR)).toBeNull();
      const uri = to.slice(0, to.indexOf("?"));
      expect(followUrl(`${uri}\u202e?code=c`, { ...CURSOR, redirect_uri: `${uri}\u202e` })).toBeNull();
    });
  });

  describe("a website or an app listening on this device", () => {
    it("follows the registered URI on the host shown", () => {
      expect(followUrl("https://claude.ai/api/mcp/auth_callback?code=c&state=s", CLAUDE)).toBe(
        "https://claude.ai/api/mcp/auth_callback?code=c&state=s",
      );
      expect(followUrl("http://127.0.0.1:33418/callback?code=c", CLI)).toBe("http://127.0.0.1:33418/callback?code=c");
    });

    it.each([
      ["another path on the same host", "https://claude.ai/elsewhere?code=c"],
      ["a look-alike host", "https://claude.ai.evil.example/api/mcp/auth_callback?code=c"],
      ["userinfo", "https://claude.ai@evil.example/api/mcp/auth_callback?code=c"],
      ["a longer path", "https://claude.ai/api/mcp/auth_callback_x?code=c"],
      ["a script", "javascript:alert(1)"],
    ])("refuses %s", (_what, to) => {
      expect(followUrl(to, CLAUDE)).toBeNull();
    });

    it("refuses a URI that matches but isn't on the host the person was shown", () => {
      expect(
        followUrl("https://evil.example/cb?code=c", { ...CLAUDE, redirect_uri: "https://evil.example/cb" }),
      ).toBeNull();
    });

    it("refuses another port on this device", () => {
      expect(followUrl("http://127.0.0.1:1/callback?code=c", CLI)).toBeNull();
    });

    it("refuses a website over plain http; an app on this device may use it", () => {
      const plain: ReturnAddress = { ...CLAUDE, redirect_uri: "http://claude.ai/api/mcp/auth_callback" };
      expect(followUrl("http://claude.ai/api/mcp/auth_callback?code=c", plain)).toBeNull();
      expect(followUrl("http://127.0.0.1:33418/callback?code=c", CLI)).toBe("http://127.0.0.1:33418/callback?code=c");
    });

    it("refuses a website whose registered URI is on another host than the one shown", () => {
      const other: ReturnAddress = { ...CLAUDE, redirect_uri: "https://evil.example/cb", redirect_host: "claude.ai" };
      expect(followUrl("https://evil.example/cb?code=c", other)).toBeNull();
    });

    it("refuses a website address with a non-ASCII character", () => {
      expect(followUrl("https://claude.ai/api/mcp/auth_callback?code=c\u0085", CLAUDE)).toBeNull();
    });
  });

  describe("a server that doesn't say the kind (before native-app callbacks)", () => {
    it("follows an http(s) address on the host shown, as before", () => {
      expect(followUrl("https://claude.ai/anything?code=c", { redirect_host: "claude.ai" })).toBe(
        "https://claude.ai/anything?code=c",
      );
      expect(followUrl("https://claude.ai/x", { redirect_host: "claude.ai", redirect_kind: "web" })).toBe(
        "https://claude.ai/x",
      );
    });

    it("and nothing else, an app's scheme included", () => {
      expect(followUrl("cursor://x/cb?code=c", { redirect_host: "cursor://x" })).toBeNull();
      expect(followUrl("javascript:alert(1)", { redirect_host: "claude.ai" })).toBeNull();
    });

    it("needs https for a website, as with the kind; http only for this device", () => {
      expect(followUrl("http://claude.ai/cb?code=c", { redirect_host: "claude.ai" })).toBeNull();
      expect(followUrl("http://127.0.0.1:33418/cb?code=c", { redirect_host: "127.0.0.1" })).toBe(
        "http://127.0.0.1:33418/cb?code=c",
      );
    });
  });
});

describe("appScheme", () => {
  it("reads a scheme an app may register", () => {
    expect(appScheme("cursor://anysphere.cursor-retrieval/oauth/callback")).toBe("cursor");
    expect(appScheme("com.example.app:/oauth2redirect")).toBe("com.example.app");
    expect(appScheme("vscode:")).toBe("vscode");
  });

  it("and none a browser or the system keeps for itself", () => {
    for (const uri of [
      "https://x",
      "http://x",
      "javascript:x",
      "data:x",
      "file:x",
      "about:blank",
      "x:",
      "Cursor://x",
      "",
      "ms-word:ofe|u|https://evil.com/a.docx",
      "ms-settings:",
      "search-ms:query=a",
      "search:query=a",
      "itms-services://?action=download-manifest",
      "itmss://x",
      "x-apple-reminderkit://x",
      "shell:startup",
      "jar:x",
      "res:x",
      "facetime:x",
      "facetime-audio:x",
      "skype:x",
      "steam://run/1",
      "smb://evil/s",
      "nfs://x",
      "afp://x",
      "ldap://x",
      "telnet://x",
      "ssh://x",
      "callto:x",
      "sip:x",
      "sips:x",
      "vnc://x",
      "rdp://x",
      "webcal://x",
      "irc://x",
      "magnet:?xt=x",
      "market://x",
      "itunes://x",
    ]) {
      expect(appScheme(uri)).toBeNull();
    }
    expect(appScheme(null)).toBeNull();
  });
});

describe("redirectKind and shownScheme", () => {
  it("take the server's kind, else read the host as before", () => {
    expect(redirectKind({ redirect_host: "cursor://x", redirect_kind: "app" })).toBe("app");
    expect(redirectKind({ redirect_host: "127.0.0.1:8" })).toBe("loopback");
    expect(redirectKind({ redirect_host: "claude.ai" })).toBe("web");
  });

  it("name an app's scheme from its URI, else its shown host", () => {
    expect(shownScheme({ redirect_host: "x", redirect_uri: "cursor://a/b" })).toBe("cursor");
    expect(shownScheme({ redirect_host: "com.example.app:" })).toBe("com.example.app");
    expect(shownScheme({ redirect_host: "claude.ai" })).toBeNull();
  });
});

describe("serverTime", () => {
  it("reads a naive timestamp as UTC, and one with a zone as written", () => {
    expect(serverTime("2026-12-03T04:46:20")).toBe(Date.UTC(2026, 11, 3, 4, 46, 20));
    expect(serverTime("2026-12-03T04:46:20.5")).toBe(Date.UTC(2026, 11, 3, 4, 46, 20, 500));
    expect(serverTime("2026-12-03T04:46:20Z")).toBe(Date.UTC(2026, 11, 3, 4, 46, 20));
    expect(serverTime("2026-12-03T05:46:20+01:00")).toBe(Date.UTC(2026, 11, 3, 4, 46, 20));
  });

  it("is null for nothing or nonsense", () => {
    expect(serverTime(null)).toBeNull();
    expect(serverTime("")).toBeNull();
    expect(serverTime("yesterday")).toBeNull();
  });
});
