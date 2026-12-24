// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from "nostr-tools";
import { areaTags, taggingExtrasOf } from "@/lib/taggingExtras";

/**
 * A tag's tagging header may declare fields a tagging carries besides "this
 * fits" (lib/taggingExtras): News's areas. The picker reads them from the
 * header a new tagging will be filed under, and writes them on the tagging
 * alone; readers take them back from the taggings.
 */
beforeEach(() => vi.stubGlobal("fetch", async () => ({ ok: false, json: async () => ({}) })));
afterEach(() => vi.unstubAllGlobals());

const h = vi.hoisted(() => ({ sk: new Uint8Array(0), published: [] as NostrEvent[] }));
h.sk = generateSecretKey();
const VIEWER = getPublicKey(h.sk);
const NOTE_ID = "9".repeat(64);

// Reads that must be answered go through the same fake relay (services/tags/answered).
vi.mock("@/services/tags/answered", async () => ({
  fetchAnswered: (await import("@/services/nostr")).fetchEventsByFilter,
}));
vi.mock("./nostr", () => ({
  pool: {
    publish: async (relays: string[], event: NostrEvent) => {
      h.published.push(event);
      return relays.map((from) => ({ ok: true, from }));
    },
  },
  // A relay that serves back what was published, filtered as a relay would.
  fetchEventsByFilter: async (filter: Record<string, unknown>) =>
    h.published.filter((e) =>
      Object.entries(filter).every(([k, v]) => {
        if (k === "kinds") return (v as number[]).includes(e.kind);
        if (k === "authors") return (v as string[]).includes(e.pubkey);
        if (k === "ids") return (v as string[]).includes(e.id);
        if (k.startsWith("#")) return e.tags.some((t) => t[0] === k.slice(1) && (v as string[]).includes(t[1]));
        return true;
      }),
    ),
  fetchTrustProviderList: async () => undefined,
  publishToRelays: async () => ({ success: true }),
  PROFILE_RELAYS: ["wss://purplepag.es/"],
}));
vi.mock("@/lib/loaders", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/loaders")>()),
  loadReplaceable: async () => undefined,
}));
vi.mock("@/accounts/signing", () => ({
  activeAccount: () => ({ pubkey: VIEWER }),
  requireActiveAccount: () => ({ pubkey: VIEWER }),
  signAs: async (_account: unknown, template: Parameters<typeof finalizeEvent>[0]) => finalizeEvent(template, h.sk),
}));

beforeEach(() => {
  vi.resetModules();
  h.published = [];
});

const AREAS = { name: "g", requirement: "optional" as const, geoRefs: true };
const isTagging = (e: NostrEvent) => e.tags.some((t) => t[0] === "polarity");
const tagging = () => h.published.filter(isTagging).at(-1)!;

/** Republish the viewer's News header declaring areas, as the News header on the hub does. */
function declareAreas() {
  const header = h.published.find((e) => e.tags.some((t) => t[0] === "d" && t[1] === "tagging:news-tagging"))!;
  h.published.push(
    finalizeEvent(
      {
        kind: header.kind,
        created_at: header.created_at + 1,
        content: header.content,
        tags: [
          ...header.tags,
          ["optional", "g", "Every prefix of each area"],
          ["optional", "i", "Each area, as geo:<geohash>"],
          ["field-type", "g", "geohash"],
        ],
      },
      h.sk,
    ),
  );
}

describe("applyTagToEvent with a header's fields", () => {
  it("writes them on the tagging, and on neither the tag nor its header", async () => {
    const { applyTagToEvent } = await import("./tags");
    const result = await applyTagToEvent({
      tag: { name: "News" },
      target: { id: NOTE_ID },
      extraTags: areaTags(["dr5"], AREAS),
    });
    expect(result.failedAt).toBeFalsy();

    expect(tagging().tags).toEqual(
      expect.arrayContaining([
        ["g", "dr5"],
        ["g", "dr"],
        ["g", "d"],
        ["i", "geo:dr5"],
      ]),
    );
    for (const e of h.published.filter((x) => !isTagging(x))) expect(e.tags.some((t) => t[0] === "g")).toBe(false);
  });

  it("drops them from a dispute, which says the tag doesn't fit, not where", async () => {
    const { applyTagToEvent } = await import("./tags");
    await applyTagToEvent({ tag: { name: "News" }, target: { id: NOTE_ID } });
    await applyTagToEvent({
      tag: { authorPubkey: VIEWER, slug: "news" },
      target: { id: NOTE_ID },
      polarity: -1,
      extraTags: areaTags(["dr5"], AREAS),
    });
    expect(tagging().tags).toContainEqual(["polarity", "-1"]);
    expect(tagging().tags.some((t) => t[0] === "g" || t[0] === "i")).toBe(false);
  });
});

describe("fetchTaggingHeaderFor", () => {
  it("reads the header a tagging of the tag is filed under, newest version, and its fields", async () => {
    const { applyTagToEvent, fetchTaggingHeaderFor } = await import("./tags");
    await applyTagToEvent({ tag: { name: "News" }, target: { id: NOTE_ID } });
    expect(taggingExtrasOf(await fetchTaggingHeaderFor({ authorPubkey: VIEWER, slug: "news" })).areas).toBeNull();

    declareAreas();
    vi.resetModules();
    const fresh = await import("./tags");
    expect(taggingExtrasOf(await fresh.fetchTaggingHeaderFor({ authorPubkey: VIEWER, slug: "news" })).areas).toEqual(
      AREAS,
    );
  });

  it("is null for a tag nobody has put on a post yet", async () => {
    const { fetchTaggingHeaderFor } = await import("./tags");
    expect(await fetchTaggingHeaderFor({ authorPubkey: VIEWER, slug: "nothing" })).toBeNull();
  });
});

describe("reading the areas back", () => {
  it("gives a post's tag the areas its taggings name, and the viewer's own", async () => {
    const tags = await import("./tags");
    await tags.applyTagToEvent({
      tag: { name: "News" },
      target: { id: NOTE_ID },
      extraTags: areaTags(["dr5", "gcp"], AREAS),
    });
    const read = await tags.fetchEventTags(NOTE_ID, VIEWER);
    const news = read.tags.find((t) => t.slug === "news")!;
    expect(news.myAreas).toEqual(["dr5", "gcp"]);
  });

  it("gives each thing on a tag's page the areas named for it", async () => {
    const tags = await import("./tags");
    await tags.applyTagToEvent({
      tag: { name: "News" },
      target: { id: NOTE_ID },
      extraTags: areaTags(["dr5"], AREAS),
    });
    const notes = await tags.fetchTagNotes(VIEWER, "news", VIEWER);
    expect(notes.map((n) => [n.id, n.areas])).toEqual([[NOTE_ID, ["dr5"]]]);
  });
});
