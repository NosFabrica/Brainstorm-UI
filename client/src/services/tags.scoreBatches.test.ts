import { beforeEach, describe, expect, it, vi } from "vitest";
import { conceptNostrUserTag } from "@/lib/tagging-sdk/profile-tagging.js";
import { Z_HANDLE_PUBKEYS } from "@/config/tagging";

/** The catalogue's batches: tag-elements by id, and scores, several at a time (services/tags/trust, assertions). */

const HOUSE = "1".repeat(64);
const HOUSE_TA = "2".repeat(64);
const READER = "3".repeat(64);
const READER_TA = "4".repeat(64);
const hex = (n: number) => n.toString(16).padStart(64, "0");

const h = vi.hoisted(() => ({
  events: [] as Array<{ id: string }>,
  /** Whom each TA scores. */
  scores: {} as Record<string, Record<string, number>>,
  reads: [] as Array<Record<string, string[]>>,
  fails: (_f: Record<string, string[]>): boolean => false,
  /** Reads that end without an EOSE, by how many events had come. */
  cuts: (_f: Record<string, string[]>): number | undefined => undefined,
  out: 0,
  most: 0,
}));

/** As `fetchAnswered` ends a read to the end that stopped after `count` events. */
function cutShort<T>(count: number | undefined, events: T[]): T[] {
  if (count !== undefined) throw Object.assign(new Error("Cut short"), { came: events.slice(0, count) });
  return events;
}

// Reads that must be answered go through the same fake relay (services/tags/answered).
vi.mock("@/services/tags/answered", async () => ({
  fetchAnswered: (await import("@/services/nostr")).fetchEventsByFilter,
}));
vi.mock("@/services/nostr", () => ({
  fetchEventsByFilter: async (f: Record<string, string[]> & { until?: number }) => {
    h.reads.push(f);
    h.most = Math.max(h.most, ++h.out);
    await new Promise((r) => setTimeout(r, 1));
    h.out--;
    if (h.fails(f)) throw new Error("No relay answered");
    if ((f.kinds as unknown as number[])?.includes(30382))
      return cutShort(
        h.cuts(f),
        f["#d"]
          .filter((d) => h.scores[f.authors[0]]?.[d] !== undefined)
          .map((d) => ({ id: `${d}s`, kind: 30382, pubkey: f.authors[0], created_at: 1, content: "", tags: [["d", d], ["rank", String(h.scores[f.authors[0]][d])]] })), // prettier-ignore
      );
    if (f.ids) return cutShort(h.cuts(f), h.events.filter((e) => f.ids.includes(e.id))); // prettier-ignore
    if (h.cuts(f) !== undefined) return cutShort(h.cuts(f), []);
    if (f["#z"] && !f.until) return h.events.filter((e) => (e as unknown as { tagging?: boolean }).tagging);
    return [];
  },
}));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => null }));
vi.mock("./trustSource", () => ({
  resolveHouseObserver: async () => HOUSE,
  resolveTrustSource: async (pk: string) => ({ taPubkey: pk === HOUSE ? HOUSE_TA : READER_TA, relay: `wss://${pk[0]}.example` }), // prettier-ignore
}));

/** `count` tags, each made by its own creator and put on somebody by its own tagger, naming the tag by element id alone. */
function corpus(count: number) {
  h.events = Array.from({ length: count }, (_, i) => [
    { id: hex(10_000 + i), kind: 39999, pubkey: hex(20_000 + i), created_at: 1, tags: [["d", `t${i}`]], content: JSON.stringify({ tag: { name: `Tag ${i}` } }) }, // prettier-ignore
    { id: hex(30_000 + i), kind: 39999, pubkey: hex(40_000 + i), created_at: 5, tagging: true, content: "", tags: [["d", `x${i}`], ["e", hex(10_000 + i)], ["p", hex(7)], ["z", conceptNostrUserTag(Z_HANDLE_PUBKEYS[0])], ["polarity", "1"]] }, // prettier-ignore
  ]).flat();
}
const scoreReads = () => h.reads.filter((f) => (f.kinds as unknown as number[])?.includes(30382));

beforeEach(() => {
  vi.resetModules();
  h.reads = [];
  h.scores = { [HOUSE_TA]: {}, [READER_TA]: {} };
  h.fails = () => false;
  h.cuts = () => undefined;
  h.out = h.most = 0;
});

describe("the catalogue's batches", () => {
  it("asks several at a time, and about nobody twice in the house's view", async () => {
    corpus(450);
    for (let i = 0; i < 450; i++) h.scores[HOUSE_TA][hex(40_000 + i)] = 50;
    h.scores[HOUSE_TA][hex(20_003)] = 50;
    const { fetchTagIndex, isWholeCatalogue } = await import("./tags");
    const tags = await fetchTagIndex();
    expect(tags).toHaveLength(450);
    expect(tags.filter((t) => !t.unverified).map((t) => t.name)).toEqual(["Tag 3"]);
    const asked = scoreReads().flatMap((f) => f["#d"]);
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked).toHaveLength(900);
    expect(h.most).toBeGreaterThan(1);
    expect(h.most).toBeLessThanOrEqual(6);
    expect(isWholeCatalogue(tags)).toBe(true);
  });

  it("loses only a failed batch's people, and asks about them again next time", async () => {
    corpus(450);
    for (let i = 0; i < 450; i++) h.scores[HOUSE_TA][hex(40_000 + i)] = 50;
    const lost = hex(40_150);
    h.fails = (f) => !!f["#d"]?.includes(lost);
    const { fetchTagIndex, isWholeCatalogue } = await import("./tags");
    const partly = await fetchTagIndex();
    expect(partly).toHaveLength(350);
    expect(isWholeCatalogue(partly)).toBe(false);

    h.fails = () => false;
    h.reads = [];
    expect(await fetchTagIndex()).toHaveLength(450);
    expect(scoreReads().flatMap((f) => f["#d"])).toHaveLength(100);
  });

  it("counts those a cut read named, and asks again about the rest rather than calling them unscored", async () => {
    corpus(2);
    h.scores[HOUSE_TA] = { [hex(40_000)]: 50, [hex(40_001)]: 50 };
    h.cuts = (f) => (f["#d"] ? 1 : undefined);
    const { fetchTagIndex, isWholeCatalogue } = await import("./tags");
    const partly = await fetchTagIndex();
    expect(partly.map((t) => t.name)).toEqual(["Tag 0"]);
    expect(isWholeCatalogue(partly)).toBe(false);

    h.cuts = () => undefined;
    h.reads = [];
    const after = await fetchTagIndex();
    expect(after.map((t) => t.name)).toEqual(["Tag 0", "Tag 1"]);
    expect(isWholeCatalogue(after)).toBe(true);
    expect(scoreReads().flatMap((f) => f["#d"])).not.toContain(hex(40_000));
  });

  it("isn't whole when a tag's own definition, or its creator's standing, couldn't be read", async () => {
    corpus(2);
    h.scores[HOUSE_TA] = { [hex(40_000)]: 50, [hex(40_001)]: 50 };
    h.scores[READER_TA] = { [hex(40_000)]: 50, [hex(40_001)]: 50 };
    const catalogue = async (observer: string) => {
      vi.resetModules();
      const { fetchTagIndex, isWholeCatalogue } = await import("./tags");
      return isWholeCatalogue(await fetchTagIndex(READER, observer));
    };
    expect(await catalogue(READER)).toBe(true);
    // One of the two tags' definitions never comes.
    h.cuts = (f) => (f.ids ? 1 : undefined);
    expect(await catalogue("house")).toBe(false);
    h.cuts = () => undefined;
    h.fails = (f) => f.authors?.[0] === HOUSE_TA;
    expect(await catalogue(READER)).toBe(false);
  });

  it("counts by the reader's own scorer and vets creators by the house's", async () => {
    corpus(2);
    h.scores[READER_TA][hex(40_000)] = 50;
    h.scores[READER_TA][hex(20_000)] = 50;
    h.scores[HOUSE_TA][hex(40_001)] = 50;
    const { fetchTagIndex } = await import("./tags");
    // Counted (the reader's scorer knows the tagger); its creator is scored there but not by the house.
    expect((await fetchTagIndex(READER, READER)).map((t) => [t.name, t.unverified])).toEqual([["Tag 0", true]]);
  });
});
