import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import { ASSISTANT_PAGES, pageFor } from "./assistantPages";

const HEX = "b".repeat(64);

describe("the pages the Assistant can open", () => {
  it("are all on this site, each with a key of its own", () => {
    const keys = ASSISTANT_PAGES.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of ASSISTANT_PAGES) if (typeof p.path === "string") expect(p.path).toMatch(/^\/(?!\/)/);
  });

  it("opens a person's profile by npub or hex, and nothing for anything else", () => {
    const npub = nip19.npubEncode(HEX);
    expect(pageFor("person", npub)).toEqual({ path: `/p/${npub}`, name: "A profile" });
    expect(pageFor("person", HEX)).toMatchObject({ path: `/p/${npub}` });
    expect(pageFor("person", "javascript:alert(1)")).toHaveProperty("problem");
    expect(pageFor("person")).toHaveProperty("problem");
  });

  it("opens a hashtag and a search, kept to this site", () => {
    expect(pageFor("hashtag", "#Nostr")).toEqual({ path: "/t/nostr", name: "A hashtag" });
    expect(pageFor("hashtag", "../admin")).toHaveProperty("problem");
    expect(pageFor("search", "coffee & tea")).toEqual({ path: "/?q=coffee%20%26%20tea", name: "Search" });
    expect(pageFor("nowhere")).toHaveProperty("problem");
  });
});
