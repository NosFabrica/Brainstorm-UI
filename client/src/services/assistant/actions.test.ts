/** Doing what the person pressed, and undoing it (services/assistant/actions): as them, for exactly those ticked. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const ME = "f".repeat(64);
const [ANA, BO, CY] = ["a", "b", "c"].map((c) => c.repeat(64));
const h = vi.hoisted(() => ({
  active: vi.fn(),
  follow: vi.fn(),
  unfollow: vi.fn(),
  mute: vi.fn(),
  unmute: vi.fn(),
  report: vi.fn(),
  contacts: vi.fn(),
  mutes: vi.fn(),
  react: vi.fn(),
  repost: vi.fn(),
  del: vi.fn(),
  load: vi.fn(),
  mine: vi.fn(),
  again: vi.fn(),
  address: vi.fn(),
  replies: vi.fn(),
  probe: vi.fn(),
}));
vi.mock("@/accounts/signing", () => ({
  activeAccount: h.active,
  signingFailure: (e: Error) =>
    e.message === "closed" ? { success: false, cancelled: true } : { success: false, error: e.message },
}));
vi.mock("@/services/socialActions", () => ({
  followPubkeys: h.follow,
  unfollowPubkeys: h.unfollow,
  mutePubkeys: h.mute,
  unmutePubkeys: h.unmute,
  reportUser: h.report,
  fetchContactList: h.contacts,
  fetchMuteList: h.mutes,
  getFollowedPubkeys: (l: NostrEvent | null) => new Set(l?.tags.map((t) => t[1])),
  getMutedPubkeys: (l: NostrEvent | null) => new Set(l?.tags.map((t) => t[1])),
}));
vi.mock("@/lib/replaceableDraft", () => ({ probeReplaceable: h.probe }));
vi.mock("@/services/notes", () => ({
  publishReaction: h.react,
  publishRepost: h.repost,
  deletePosts: h.del,
  sendSigned: h.again,
  Unconfirmed: class extends Error {
    constructor(readonly event: NostrEvent) {
      super("not confirmed");
    }
  },
}));
vi.mock("@/services/nostr", () => ({ fetchEventsByAuthors: h.mine, fetchProfileMap: async () => new Map() }));
vi.mock("@/services/eventPageLoad", () => ({ loadEventForPage: h.load, loadAddressForPage: h.address }));
vi.mock("@/services/assistant/search", () => ({ readRanks: async () => new Map() }));
vi.mock("@/services/threadReplies", () => ({
  askReplies: h.replies,
  repliesKey: (...at: unknown[]) => at.join(),
  REPLIES_WINDOW: { minMs: 0 },
}));

import { afterRun, held, type Act, type Does } from "@/lib/assistant/actions/act";
import { nip19 } from "nostr-tools";
import { findWho, runAct, seePeople, standingOf, threadPeople, undoAct } from "./actions";
import { Unconfirmed } from "@/services/notes";

const post = (id: string, sig = "s"): NostrEvent => ({ id: id.repeat(64), pubkey: ANA, kind: 1, created_at: 1, tags: [], content: id, sig }); // prettier-ignore
const actOf = (does: Does, over: Partial<Act> = {}) =>
  held({ id: "x", does, people: [ANA, BO, CY].map((pubkey) => ({ pubkey, name: pubkey[0] })), posts: [], ...over });
const list = (keys: string[], content = "") => ({ tags: keys.map((k) => ["p", k]), content });

beforeEach(() => {
  vi.resetAllMocks();
  h.active.mockReturnValue({ pubkey: ME });
  h.mine.mockResolvedValue([]);
});

describe("doing an act", () => {
  it("signs a list once for all of them, and undoes it only for whom it changed", async () => {
    h.follow.mockResolvedValue({ success: true, changed: [BO] });
    const act = actOf("follow");
    const ran = await runAct(act, [ANA, BO], ME);
    expect(h.follow).toHaveBeenCalledExactlyOnceWith([ANA, BO], undefined);
    expect(ran).toEqual({ done: [BO], left: [], made: [] });
    h.unfollow.mockResolvedValue({ success: true, changed: [BO] });
    await undoAct(afterRun(act, ran), ME);
    expect(h.unfollow).toHaveBeenCalledExactlyOnceWith([BO]);
  });

  it("stops at the first signature they refuse, and says who is left", async () => {
    h.report.mockResolvedValueOnce({ success: true, event: post("9") }).mockResolvedValue({ success: false, cancelled: true }); // prettier-ignore
    const ran = await runAct(actOf("report", { reason: "spam", note: "bots" }), [ANA, BO, CY], ME);
    expect(h.report).toHaveBeenCalledTimes(2);
    expect(h.report).toHaveBeenCalledWith(ANA, "spam", "bots", expect.anything());
    expect(ran).toMatchObject({ done: [ANA], left: [BO, CY], cancelled: true, made: [{ id: post("9").id }] });
  });

  it("signs nothing as another account than the one it was proposed to", async () => {
    h.active.mockReturnValue({ pubkey: BO });
    expect((await runAct(actOf("mute"), [ANA], ME)).error).toContain("another of your accounts");
    expect(h.mute).not.toHaveBeenCalled();
  });

  it("reads a post again that lost its signature, before reposting it", async () => {
    h.load.mockResolvedValue([post("1")]);
    h.repost.mockResolvedValue(post("9"));
    const act = actOf("repost", { people: [], posts: [{ event: post("1", ""), author: "a" }] });
    const ran = await runAct(act, [post("1").id], ME);
    expect(h.repost).toHaveBeenCalledWith(post("1"), expect.anything());
    h.del.mockResolvedValue(undefined);
    expect(await undoAct(afterRun(act, ran), ME)).toMatchObject({ done: [post("1").id], left: [], made: [] });
    expect(h.del).toHaveBeenCalledWith([post("9")], expect.anything());
  });
});

describe("one no relay answered for", () => {
  it("is sent again as it was signed, never signed anew, and is taken back with the rest", async () => {
    const act = actOf("react", { emoji: "+", people: [], posts: [{ event: post("1"), author: "a" }] });
    h.react.mockRejectedValueOnce(new Unconfirmed(post("9")));
    const first = afterRun(act, await runAct(act, [post("1").id], ME));
    expect(first).toMatchObject({ state: "failed", unsure: { [post("1").id]: post("9") } });
    h.del.mockResolvedValue(undefined);
    await undoAct(first, ME);
    expect(h.del).toHaveBeenCalledWith([post("9")], expect.anything());
    h.again.mockResolvedValue(post("9"));
    const then = afterRun(first, await runAct(first, first.left, ME));
    expect(h.again).toHaveBeenCalledWith(post("9"), expect.anything());
    expect(h.react).toHaveBeenCalledTimes(1);
    expect(then).toMatchObject({ state: "done", made: [post("9")], unsure: undefined });
  });
  it("is so for a report as well", async () => {
    h.report.mockResolvedValue({ success: false, unanswered: true, error: "timed out", event: post("9") });
    expect((await runAct(actOf("report", { reason: "spam" }), [ANA], ME)).unsure).toEqual({ [ANA]: post("9") });
  });
});

describe("undoing an unfollow", () => {
  it("puts back the tags it took, names and relays with them", async () => {
    const removed = [["p", ANA, "wss://her.example", "Annie"]];
    h.unfollow.mockResolvedValue({ success: true, changed: [ANA], removed });
    const act = actOf("unfollow");
    const after = afterRun(act, await runAct(act, [ANA], ME));
    h.follow.mockResolvedValue({ success: true, changed: [ANA] });
    await undoAct(after, ME);
    expect(h.follow).toHaveBeenCalledExactlyOnceWith([ANA], { tags: removed });
  });
});

describe("whom it is so for already", () => {
  it("tells one emoji from another, and a reply from what it answers", async () => {
    const [root, reply] = [post("1").id, post("2").id];
    const mine = (content: string, ...on: string[]) => ({ ...post("8"), pubkey: ME, kind: 7, content, tags: on.map((id) => ["e", id]) }); // prettier-ignore
    h.mine.mockResolvedValue([mine("", root, reply)]);
    expect((await standingOf("react", [root, reply], ME)).already).toEqual(new Set([reply]));
    expect((await standingOf("react", [root, reply], ME, "🔥")).already).toEqual(new Set());
    h.mine.mockClear();
    expect((await standingOf("react", [], ME)).already.size).toBe(0);
    expect(h.mine).not.toHaveBeenCalled();
  });
  it("tells follows apart, and won't guess at a list it couldn't read", async () => {
    h.contacts.mockResolvedValue(list([ANA]));
    expect((await standingOf("follow", [ANA, BO], ME)).already).toEqual(new Set([ANA]));
    expect((await standingOf("unfollow", [ANA, BO], ME)).already).toEqual(new Set([BO]));
    h.contacts.mockResolvedValue(null);
    await expect(standingOf("unfollow", [ANA], ME)).rejects.toThrow(/couldn't be read/);
  });
  it("never says someone isn't muted who may be on the private part", async () => {
    h.mutes.mockResolvedValue(list([ANA], "sealed"));
    expect(await standingOf("unmute", [ANA, BO], ME)).toEqual({ already: new Set(), unseen: new Set([BO]) });
  });
});

describe("people beside the person's own lists", () => {
  const lens = { me: ME, pov: "own" as never };
  it("leaves out what a list that wasn't read would say, and not what one they don't have does", async () => {
    h.contacts.mockResolvedValue(null);
    h.mutes.mockResolvedValue(null);
    h.probe.mockImplementation(async (kind: number) => ({ event: undefined, provenAbsent: kind === 10000 }));
    const [ana] = await seePeople([{ pubkey: ANA, name: "Ana" }], lens);
    expect(ana).toEqual({ pubkey: ANA, name: "Ana", muted: false });
  });

  it("finds everyone under an article, from a comment that names only its address", async () => {
    h.contacts.mockResolvedValue(list([]));
    h.mutes.mockResolvedValue(list([]));
    const at = `30023:${ANA}:tram`;
    const article = { ...post("1"), kind: 30023, tags: [["d", "tram"]] };
    const comment = { ...post("2"), pubkey: BO, kind: 1111, tags: [["A", at], ["K", "30023"], ["a", at], ["k", "30023"]] }; // prettier-ignore
    h.replies.mockResolvedValue([{ ...post("3"), pubkey: CY }]);
    h.address.mockResolvedValue([article]);
    const all = await threadPeople({ event: comment, author: "Bo" }, lens);
    expect(all.map((p) => p.pubkey)).toEqual([ANA, BO, CY]);
    expect(h.replies).toHaveBeenCalledWith(article.id, at, expect.anything());
    // The article itself may not load: who wrote under it is asked for all the same.
    h.address.mockResolvedValue([]);
    await threadPeople({ event: { ...comment, id: "4".repeat(64) }, author: "Bo" }, lens);
    expect(h.replies.mock.lastCall![1]).toBe(at);
  });
});

describe("whom a ref means", () => {
  const names = vi.fn(async () => [{ pubkey: CY, name: "Cy" }]);
  const lookup = {
    known: new Map([[ANA, "Ana"]]),
    post: async (ref: string) => (ref.startsWith("1111") ? { event: post("1"), author: "Ana" } : null),
    names,
  };
  it("is someone met, a key, whoever wrote a post, or a name", async () => {
    expect(await findWho(`person-${ANA.slice(0, 12)}`, lookup)).toEqual([{ pubkey: ANA, name: "Ana" }]);
    expect(await findWho(`person-${BO.slice(0, 12)}`, lookup)).toEqual([]);
    expect((await findWho(nip19.npubEncode(BO), lookup))[0].pubkey).toBe(BO);
    expect((await findWho("11111111", lookup))[0].pubkey).toBe(ANA);
    expect(await findWho("22222222", lookup)).toEqual([]);
    expect((await findWho("@Cy", lookup))[0].pubkey).toBe(CY);
  });
  it("is nobody only where the look was made", async () => {
    const down = { ...lookup, post: async () => Promise.reject(new Error("down")) };
    await expect(findWho("22222222", down)).rejects.toThrow("down");
    // A whole key needs no post.
    expect((await findWho(BO, down))[0].pubkey).toBe(BO);
  });
});
