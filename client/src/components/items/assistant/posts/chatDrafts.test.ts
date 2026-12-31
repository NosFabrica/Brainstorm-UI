// @vitest-environment jsdom
/** What was drafted in the chat, taken to the Create page to go on with: one draft of it, wherever it is looked for. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { postDrafts } from "@/lib/postDrafts";
import {
  holdSigning,
  loadConversation,
  saveConversation,
  waitingDrafts,
  watchConversation,
  type HeldPost,
  type SavedConversation,
} from "../conversationStore";
import { discardFromChat, toCreate, watchChatDrafts } from "./chatDrafts";

const ME = "1".repeat(64);
const maria = { name: "Maria", pubkey: "b".repeat(64), called: "Maria Lopes", choices: [] };
const chatWith = (...posts: HeldPost[]): SavedConversation => ({
  entries: [
    { kind: "you", text: "write a post" },
    ...posts.map(({ key }) => ({ kind: "post" as const, key })),
    { kind: "assistant", text: "Here it is." },
  ],
  messages: [{ role: "user", text: "write a post" }],
  drafts: [],
  posts,
  added: {},
});

beforeEach(() => localStorage.clear());

describe("a post drafted in the chat", () => {
  it("goes to the Create page whole, and is no longer a draft in its chat, which says where it went", () => {
    saveConversation(ME, "one", chatWith({ key: "p", text: "Ask @Maria", then: ["Then go"], people: [maria] }));
    const told = vi.fn();
    const stop = watchConversation(ME, "one", told);
    const id = toCreate(ME, "one", "p");
    stop();
    expect(postDrafts(ME)).toMatchObject([{ id, text: "Ask @Maria", then: ["Then go"], people: [maria] }]);
    expect(waitingDrafts(ME)).toEqual([]);
    expect(loadConversation(ME, "one").entries).toContainEqual({ kind: "post", key: "p", created: id });
    expect(told).toHaveBeenCalled();
  });

  it("takes an event there whole", () => {
    const makes = { what: "event" as const, date: "2027-01-08", time: "19:00", zone: "Europe/Lisbon" };
    saveConversation(ME, "one", chatWith({ key: "p", text: "Tram night", makes }));
    expect(toCreate(ME, "one", "p")).toBeTruthy();
    expect(postDrafts(ME)[0]).toMatchObject({ text: "Tram night", makes });
  });

  it("keeps how far its thread has got, so nothing goes out twice", () => {
    const out = { id: "e".repeat(64), pubkey: ME, kind: 1, created_at: 1, content: "One", tags: [], sig: "s" };
    saveConversation(ME, "one", chatWith({ key: "p", text: "One", then: ["Two"], sent: { out: [out] } }));
    toCreate(ME, "one", "p");
    expect(postDrafts(ME)[0].sent?.out).toEqual([out]);
  });

  it("stays where it is while it is being signed, or where the browser won't keep it", () => {
    saveConversation(ME, "one", chatWith({ key: "p", text: "gm" }));
    const done = holdSigning(ME, "one", "p")!;
    expect(toCreate(ME, "one", "p")).toBeNull();
    done();
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    expect(toCreate(ME, "one", "p")).toBeNull();
    full.mockRestore();
    expect(waitingDrafts(ME)).toHaveLength(1);
    expect(postDrafts(ME)).toEqual([]);
  });

  it("isn't taken where it answers a post: that is published from the chat", () => {
    const on = {
      event: { id: "e".repeat(64), pubkey: ME, kind: 1, created_at: 1, content: "hi", tags: [], sig: "s" },
      author: "Ana",
    };
    saveConversation(ME, "one", chatWith({ key: "p", text: "gm", answers: on }));
    expect(toCreate(ME, "one", "p")).toBeNull();
    expect(waitingDrafts(ME)).toHaveLength(1);
  });

  it("can be discarded from outside its chat, alone", () => {
    saveConversation(ME, "one", chatWith({ key: "p", text: "gm" }, { key: "q", text: "gn" }));
    discardFromChat(ME, "one", "p");
    expect(waitingDrafts(ME).map((d) => "post" in d && d.post.key)).toEqual(["q"]);
  });

  it("is listed for the page of drafts, saying what it is and whether that page can hold it", () => {
    const on = {
      event: { id: "e".repeat(64), pubkey: ME, kind: 1, created_at: 1, content: "hi", tags: [], sig: "s" },
      author: "Ana",
    };
    const heard = vi.fn();
    const stop = watchChatDrafts(ME, heard);
    expect(heard).toHaveBeenLastCalledWith([]);
    saveConversation(ME, "one", {
      ...chatWith({ key: "p", text: "One", then: ["Two"] }, { key: "q", text: "Me too", answers: on }),
      drafts: [{ key: "i", list: "a-list", values: { name: "Dune" }, tail: "t" }],
    });
    const drafts = heard.mock.lastCall![0];
    expect(drafts).toMatchObject([
      { chat: "one", key: "q", words: "Me too", is: "reply", author: "Ana" },
      { chat: "one", key: "p", words: "One", is: "post", then: 1 },
      { chat: "one", key: "i", words: "Dune", is: "item" },
    ]);
    expect(drafts.map((d: { toCreate?: unknown }) => !!d.toCreate)).toEqual([false, true, false]);
    drafts[2].discard();
    expect(heard.mock.lastCall![0]).toHaveLength(2);
    stop();
  });
});
