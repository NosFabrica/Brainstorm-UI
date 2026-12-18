import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import { ASSISTANT_PAGES, LEFT_OUT, pageFor } from "@/lib/assistant/pages/catalog";
import { SHORT_LINK_ROUTE } from "@/lib/shortLink";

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
    // An nprofile's relays are left behind: the model may have read them in someone's post.
    const nprofile = nip19.nprofileEncode({ pubkey: HEX, relays: ["wss://evil.example.com"] });
    expect(pageFor("person", nprofile)).toMatchObject({ path: `/p/${npub}` });
    expect(pageFor("person")).toHaveProperty("problem");
  });

  it("opens a hashtag and a search, kept to this site", () => {
    expect(pageFor("hashtag", "#Nostr")).toEqual({ path: "/t/nostr", name: "A hashtag" });
    expect(pageFor("hashtag", "../admin")).toHaveProperty("problem");
    expect(pageFor("search", "coffee & tea")).toEqual({ path: "/?q=coffee%20%26%20tea", name: "Search" });
    expect(pageFor("nowhere")).toHaveProperty("problem");
  });
});

describe("the pages and the app's routes", () => {
  /** Every route App.tsx draws, as its `path` reads (a constant's by its value). */
  const routes = [
    ...readFileSync(new URL("../../../App.tsx", import.meta.url), "utf8").matchAll(
      /<Route path=(?:"([^"]*)"|\{(\w+)\})/g,
    ),
  ].map((m) => {
    if (m[1] !== undefined) return m[1];
    if (m[2] === "SHORT_LINK_ROUTE") return SHORT_LINK_ROUTE;
    throw new Error(`A route's path is the constant ${m[2]}: read its value here.`);
  });
  const matches = (route: string, pathname: string) =>
    new RegExp(`^${route.replace(/:\w+/g, "[^/]+")}$`).test(pathname);
  /** Where each page lands: a page of something, at a thing it could be of. */
  const SAMPLE: Record<string, string> = { person: "a".repeat(64), hashtag: "nostr", search: "coffee" };
  const landings = ASSISTANT_PAGES.map((p) => {
    const at = pageFor(p.key, SAMPLE[p.key]);
    if ("problem" in at) throw new Error(`${p.key}: ${at.problem}`);
    return { key: p.key, pathname: new URL(at.path, "https://x.test").pathname };
  });

  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(40);
  });

  it("has every route of the app either as a page to open or left out, with why", () => {
    const missing = routes.filter((r) => !(r in LEFT_OUT) && !landings.some((l) => matches(r, l.pathname)));
    // A new page of the app: add it to ASSISTANT_PAGES with what is done there, or to LEFT_OUT with why not.
    expect(missing).toEqual([]);
  });

  it("opens no page the app doesn't have, and leaves out no route it doesn't", () => {
    // The catch-all "/:entity" would match any one-word path: a page is judged by the other routes.
    const real = routes.filter((r) => r !== "/:entity");
    expect(landings.filter((l) => !real.some((r) => matches(r, l.pathname))).map((l) => l.key)).toEqual([]);
    expect(Object.keys(LEFT_OUT).filter((r) => !routes.includes(r))).toEqual([]);
  });
});
