import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { conceptNostrUserTag } from "@/lib/tagging-sdk/profile-tagging.js";
import { Z_HANDLE_PUBKEYS } from "@/config/tagging";

/** Which tag reads go out together, and what an unanswered one means (services/tags/tagDetail, noteTags). */

const AUTHOR = "a".repeat(64);
const TAGGER = "b".repeat(64);
const HOUSE_TA = "c".repeat(64);
const ELEMENT_ID = "e".repeat(64);
const hex = (n: number) => n.toString(16).padStart(64, "0");
type Filter = Record<string, string[]>;

const h = vi.hoisted(() => ({
  asked: [] as Filter[],
  answers: (_f: Filter): unknown[] => [],
  hubAnswers: true,
  /** Held back until the test lets them go. */
  waiting: [] as Array<{ f: Filter; go: () => void }>,
  hold: false,
}));

// Reads that must be answered go through the same fake relay (services/tags/answered).
vi.mock("@/services/tags/answered", async () => ({
  fetchAnswered: (await import("@/services/nostr")).fetchEventsByFilter,
}));
vi.mock("@/services/nostr", () => ({
  fetchEventsByFilter: async (f: Filter, _r: string[], mustAnswer?: unknown) => {
    h.asked.push(f);
    if (h.hold) await new Promise<void>((go) => h.waiting.push({ f, go }));
    // As the pool does: a dead relay reads as an empty one, unless the caller asks to know.
    if (!h.hubAnswers && Array.isArray(mustAnswer)) throw new Error("No relay answered");
    return h.hubAnswers ? h.answers(f) : [];
  },
}));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => null }));
vi.mock("./trustSource", () => ({
  resolveHouseObserver: async () => "1".repeat(64),
  resolveTrustSource: async () => ({ taPubkey: HOUSE_TA, relay: "wss://scores.example" }),
}));

const element = { id: ELEMENT_ID, kind: 39999, pubkey: AUTHOR, created_at: 1, tags: [["d", "chef"]], content: JSON.stringify({ tag: { name: "Chef" } }) }; // prettier-ignore
const tagging = (n: number, ref: string[]) => ({ id: hex(n), kind: 39999, pubkey: TAGGER, created_at: 5, content: "", tags: [["d", `t${n}`], ref, ["p", hex(n)], ["z", conceptNostrUserTag(Z_HANDLE_PUBKEYS[0])], ["polarity", "1"]] }); // prettier-ignore
const isScores = (f: Filter) => (f.kinds as unknown as number[])?.includes(30382);
const settle = () => new Promise((r) => setTimeout(r, 5));
const release = (match: (f: Filter) => boolean) => {
  for (const w of h.waiting.filter((x) => match(x.f))) w.go();
  h.waiting = h.waiting.filter((x) => !match(x.f));
  return settle();
};

beforeEach(() => {
  vi.resetModules();
  h.asked = [];
  h.waiting = [];
  h.hold = false;
  h.hubAnswers = true;
  h.answers = (f) =>
    isScores(f)
      ? [{ id: "s".repeat(64), kind: 30382, pubkey: HOUSE_TA, created_at: 1, content: "", tags: [["d", TAGGER], ["rank", "50"]] }] // prettier-ignore
      : f["#a"]
        ? [tagging(1, ["a", `39999:${AUTHOR}:chef`])]
        : f["#e"]
          ? [tagging(2, ["e", ELEMENT_ID])]
          : f["#d"]
            ? [element]
            : [];
});
afterEach(() => vi.restoreAllMocks());

describe("a tag's page", () => {
  it("asks for its taggings beside its element, and for scores before the legacy half is in", async () => {
    h.hold = true;
    const { fetchTagDetail } = await import("./tags");
    const page = fetchTagDetail(AUTHOR, "chef");
    await settle();
    expect(h.waiting.map((w) => Object.keys(w.f).find((k) => k[0] === "#" && k !== "#z")).sort()).toEqual(["#a", "#d"]); // prettier-ignore
    await release((f) => !!f["#a"]);
    expect(h.waiting.some((w) => isScores(w.f))).toBe(true);
    await release((f) => !!f["#d"] && !isScores(f));
    expect(h.waiting.some((w) => w.f["#e"])).toBe(true);
    await release(() => true);
    const { status, tag, carriers } = await page;
    expect([status, tag.name, carriers.map((c) => c.pubkey)]).toEqual(["ok", "Chef", [hex(1), hex(2)]]);
    // The legacy tagging names the element by id, which the page already holds.
    expect(h.asked.some((f) => f.ids)).toBe(false);
    expect(h.asked).toHaveLength(4);
  });

  it("is absent only when the hub says so: a dead relay's silence is not an answer", async () => {
    h.answers = () => [];
    const { fetchTagDetail } = await import("./tags");
    expect((await fetchTagDetail(AUTHOR, "made-up")).status).toBe("absent");
    h.hubAnswers = false;
    expect((await fetchTagDetail(AUTHOR, "made-up")).status).toBe("unavailable");
  });
});

describe("a page of notes' tags", () => {
  it("asks three batches at a time, ids and coordinates alike", async () => {
    h.hold = true;
    const { fetchEventTagsBatch } = await import("./tags");
    const ids = Array.from({ length: 700 }, (_, i) => hex(i + 1));
    const read = fetchEventTagsBatch(ids, undefined, "house", { [ids[0]]: `30023:${AUTHOR}:post` });
    await settle();
    expect(h.waiting).toHaveLength(3);
    await release(() => true);
    expect(h.waiting.map((w) => (w.f["#a"] ? "#a" : "#e")).sort()).toEqual(["#a", "#e"]);
    h.hold = false;
    await release(() => true);
    await read;
  });

  it("asks for the headers and the scores together", async () => {
    const header = `39999:${AUTHOR}:tagging:chef-tagging`;
    h.answers = (f) => (f["#e"] ? [{ id: hex(9), kind: 39999, pubkey: TAGGER, created_at: 5, content: "", tags: [["d", "x"], ["e", hex(1)], ["z", header], ["polarity", "1"]] }] : []); // prettier-ignore
    const { fetchEventTagsBatch } = await import("./tags");
    h.hold = true;
    const read = fetchEventTagsBatch([hex(1)]);
    await settle();
    await release(() => true);
    expect(h.waiting.map((w) => (isScores(w.f) ? "scores" : "headers")).sort()).toEqual(["headers", "scores"]);
    h.hold = false;
    await release(() => true);
    await read;
  });
});
