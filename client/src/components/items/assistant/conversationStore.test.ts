// @vitest-environment jsdom
/**
 * The conversations an Account has had with its Brainstorm Assistant, kept in
 * this browser: several of them, each to go back to, and none of them
 * anyone else's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accountKey } from "@/lib/accountStorage";
import {
  EMPTY,
  deleteChat,
  hasConversation,
  holdConversation,
  holdSigning,
  isWorking,
  listChats,
  loadConversation,
  newChatId,
  saveConversation,
  signingIn,
  testKeysFor,
  waitingDrafts,
  watchChats,
  watchConversation,
  watchWorking,
  type SavedConversation,
} from "./conversationStore";

const ME = "1".repeat(64);
const SOMEONE_ELSE = "2".repeat(64);

const saying = (text: string, drafts = 0): SavedConversation => ({
  entries: [
    { kind: "you", text },
    { kind: "assistant", text: "Here it is." },
  ],
  messages: [{ role: "user", text }],
  drafts: Array.from({ length: drafts }, (_, i) => ({ key: `k${i}`, list: "a-list", values: {}, tail: `t${i}` })),
  added: {},
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-02T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the conversations kept for an Account", () => {
  it("keeps each conversation to go back to, the last one written first, named by the first thing said in it", () => {
    saveConversation(ME, "one", saying("add octocat"));
    vi.advanceTimersByTime(60_000);
    saveConversation(ME, "two", saying("  add Dune\nby Frank Herbert  ", 2));

    expect(listChats(ME)).toEqual([
      { id: "two", title: "add Dune by Frank Herbert", at: Date.parse("2026-12-02T10:01:00Z"), drafts: 2 },
      { id: "one", title: "add octocat", at: Date.parse("2026-12-02T10:00:00Z"), drafts: 0 },
    ]);
    expect(loadConversation(ME, "one")).toEqual(saying("add octocat"));
    expect(loadConversation(ME, "never")).toEqual(EMPTY);
    // And none of them is another Account's.
    expect(listChats(SOMEONE_ELSE)).toEqual([]);
    expect(loadConversation(SOMEONE_ELSE, "one")).toEqual(EMPTY);
  });

  it("doesn't count a conversation as written again for being opened and saved as it was", () => {
    saveConversation(ME, "one", saying("add octocat"));
    vi.advanceTimersByTime(60_000);
    saveConversation(ME, "two", saying("add Dune"));
    vi.advanceTimersByTime(60_000);
    saveConversation(ME, "one", saying("add octocat"));
    expect(listChats(ME).map((chat) => chat.id)).toEqual(["two", "one"]);
  });

  it("names a long first line by its start", () => {
    saveConversation(ME, "one", saying(`add ${"a very long name ".repeat(10)}`));
    const [{ title }] = listChats(ME);
    expect(title.length).toBeLessThanOrEqual(61);
    expect(title.endsWith("…")).toBe(true);
  });

  it("keeps nothing of a conversation with nothing in it, and lets one go when asked", () => {
    saveConversation(ME, "one", saying("add octocat"));
    saveConversation(ME, "two", saying("add Dune"));
    saveConversation(ME, "one", EMPTY);
    expect(listChats(ME).map((chat) => chat.id)).toEqual(["two"]);
    expect(hasConversation(ME, "one")).toBe(false);

    deleteChat(ME, "two");
    expect(listChats(ME)).toEqual([]);
    expect(loadConversation(ME, "two")).toEqual(EMPTY);
    expect(Object.keys(localStorage).filter((key) => key.includes(":chat:"))).toEqual([]);
  });

  it("brings along the one conversation an older version kept, as the first of them", () => {
    localStorage.setItem(accountKey("brainstorm_assistant_chat", ME), JSON.stringify(saying("add hubot", 1)));
    const chats = listChats(ME);
    expect(chats).toMatchObject([{ title: "add hubot", drafts: 1 }]);
    expect(loadConversation(ME, chats[0].id)).toEqual(saying("add hubot", 1));
    // Brought along once: the old row is gone, and asking again doesn't make a second.
    expect(localStorage.getItem(accountKey("brainstorm_assistant_chat", ME))).toBeNull();
    expect(listChats(ME)).toHaveLength(1);
  });

  it("lets the oldest go past a number of them, but never one that holds a draft", () => {
    saveConversation(ME, "with-a-draft", saying("add octocat", 1));
    for (let i = 0; i < 31; i++) {
      vi.advanceTimersByTime(1000);
      saveConversation(ME, `chat-${i}`, saying(`add thing ${i}`));
    }
    const kept = listChats(ME).map((chat) => chat.id);
    expect(kept).toHaveLength(30);
    expect(kept).toContain("with-a-draft");
    expect(kept).not.toContain("chat-0");
    expect(hasConversation(ME, "chat-0")).toBe(false);
  });

  it("never lets go of the one just written, though every other holds a draft", () => {
    for (let i = 0; i < 30; i++) {
      vi.advanceTimersByTime(1000);
      saveConversation(ME, `chat-${i}`, saying(`add thing ${i}`, 1));
    }
    vi.advanceTimersByTime(1000);
    saveConversation(ME, "the-new-one", saying("add octocat"));
    expect(hasConversation(ME, "the-new-one")).toBe(true);
    expect(listChats(ME)[0].id).toBe("the-new-one");
  });

  it("never lets go of one that is on screen or has a turn working in it, however old", () => {
    saveConversation(ME, "on-screen", saying("add octocat"));
    vi.advanceTimersByTime(1000);
    saveConversation(ME, "working", saying("add hubot"));
    const stopShowing = watchConversation(ME, "on-screen", () => {});
    const done = holdConversation(ME, "working");
    for (let i = 0; i < 31; i++) {
      vi.advanceTimersByTime(1000);
      saveConversation(ME, `chat-${i}`, saying(`add thing ${i}`));
    }
    expect(hasConversation(ME, "on-screen")).toBe(true);
    expect(hasConversation(ME, "working")).toBe(true);
    // The oldest that nobody is in went in their place.
    expect(hasConversation(ME, "chat-0")).toBe(false);

    // Left, they are as any other.
    stopShowing();
    done();
    for (let i = 31; i < 36; i++) {
      vi.advanceTimersByTime(1000);
      saveConversation(ME, `chat-${i}`, saying(`add thing ${i}`));
    }
    expect(hasConversation(ME, "on-screen")).toBe(false);
    expect(hasConversation(ME, "working")).toBe(false);
    expect(listChats(ME)).toHaveLength(30);
  });

  it("says a turn is working in a conversation until it's done, to whoever shows it then", () => {
    // Whoever shows the conversation may not be who sent the turn: the assistant can be drawn anew meanwhile.
    const changed = vi.fn();
    const stop = watchWorking(ME, "a-chat", changed);
    expect(isWorking(ME, "a-chat")).toBe(false);

    const done = holdConversation(ME, "a-chat");
    expect(isWorking(ME, "a-chat")).toBe(true);
    expect(isWorking(ME, "another")).toBe(false);
    expect(isWorking(SOMEONE_ELSE, "a-chat")).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);

    done();
    expect(isWorking(ME, "a-chat")).toBe(false);
    expect(changed).toHaveBeenCalledTimes(2);
    // Done is done once, however often it's said.
    done();
    expect(changed).toHaveBeenCalledTimes(2);

    stop();
    holdConversation(ME, "a-chat")();
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("says which draft's signing is asked for in a conversation, one at a time, to whoever shows it", () => {
    const changed = vi.fn();
    const stop = watchWorking(ME, "a-chat", changed);
    expect(signingIn(ME, "a-chat")).toBeNull();

    const done = holdSigning(ME, "a-chat", "octocat");
    expect(signingIn(ME, "a-chat")).toBe("octocat");
    expect(changed).toHaveBeenCalledTimes(1);
    // A second isn't asked for over the first, though another conversation's is its own.
    expect(holdSigning(ME, "a-chat", "hubot")).toBeNull();
    const elsewhere = holdSigning(ME, "another", "hubot");
    expect(elsewhere).not.toBeNull();
    expect(signingIn(ME, "a-chat")).toBe("octocat");

    done!();
    expect(signingIn(ME, "a-chat")).toBeNull();
    expect(changed).toHaveBeenCalledTimes(2);
    elsewhere!();
    stop();
  });

  it("tells whoever lists them when one is written or let go", () => {
    const changed = vi.fn();
    const stop = watchChats(ME, changed);
    saveConversation(ME, "one", saying("add octocat"));
    expect(changed).toHaveBeenCalledTimes(1);
    deleteChat(ME, "one");
    expect(changed).toHaveBeenCalledTimes(2);
    stop();
    saveConversation(ME, "two", saying("add Dune"));
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("makes a new conversation an id of its own", () => {
    expect(newChatId()).not.toBe(newChatId());
    expect(newChatId()).toMatch(/^[a-z0-9]+$/);
  });

  it("keeps the posts of the latest feed reads only, and no signatures", () => {
    const note = (id: string) => ({
      id,
      pubkey: "a".repeat(64),
      kind: 1,
      created_at: 1,
      content: "hi",
      tags: [],
      sig: "f".repeat(128),
    });
    const feeds = ["1", "2", "3", "4"].map((n) => ({ kind: "feed" as const, notes: [note(`${n}a`), note(`${n}b`)] }));
    const id = newChatId();
    saveConversation(ME, id, { ...saying("what's new?"), entries: [{ kind: "you", text: "what's new?" }, ...feeds] });
    const kept = loadConversation(ME, id).entries.filter((e) => e.kind === "feed");
    expect(kept[0]).toEqual({ kind: "feed", notes: [], ids: ["1a", "1b"] });
    expect(kept.slice(1).map((e) => (e.kind === "feed" ? e.notes.map((n) => n.id) : []))).toEqual([
      ["2a", "2b"],
      ["3a", "3b"],
      ["4a", "4b"],
    ]);
    expect(kept.slice(1).every((e) => e.kind === "feed" && e.notes.every((n) => n.sig === ""))).toBe(true);
  });
});

describe("a conversation's test keys", () => {
  it("are kept with it, the same keys after a reload, and go when it does", () => {
    const id = newChatId();
    saveConversation(ME, id, saying("check my relays"));
    const key = new Uint8Array(32).fill(7);
    testKeysFor(ME, id).set("bob", key);
    const row = `${accountKey("brainstorm_assistant_chat", ME)}:testkeys:${id}`;
    expect(JSON.parse(localStorage.getItem(row)!)).toEqual({ bob: "07".repeat(32) });

    deleteChat(ME, id);
    expect(localStorage.getItem(row)).toBeNull();
    // Gone from this page too: the same id starts with none.
    expect(testKeysFor(ME, id).size).toBe(0);
  });

  it("are read back from what was kept", () => {
    const id = newChatId();
    localStorage.setItem(
      `${accountKey("brainstorm_assistant_chat", ME)}:testkeys:${id}`,
      JSON.stringify({ alice: "0a".repeat(32), junk: "nothex" }),
    );
    const keys = testKeysFor(ME, id);
    expect([...keys.keys()]).toEqual(["alice"]);
    expect(keys.get("alice")).toEqual(new Uint8Array(32).fill(10));
  });
});

describe("the drafts that wait", () => {
  it("are found in whichever conversation each is in, the newest first", () => {
    saveConversation(ME, "one", { ...saying("add octocat", 1), posts: [{ key: "p0", text: "gm" }] });
    vi.advanceTimersByTime(60_000);
    saveConversation(ME, "two", saying("what's new?"));
    vi.advanceTimersByTime(60_000);
    saveConversation(ME, "three", {
      ...saying("write a post"),
      posts: [
        { key: "p1", text: "first" },
        { key: "p2", text: "second" },
      ],
    });
    expect(waitingDrafts(ME).map((d) => [d.chat.id, "post" in d ? d.post.key : d.item.key])).toEqual([
      ["three", "p2"],
      ["three", "p1"],
      ["one", "p0"],
      ["one", "k0"],
    ]);
    expect(waitingDrafts(SOMEONE_ELSE)).toEqual([]);
  });

  it("keep what each is for, and which were deleted once out", () => {
    const event = {
      id: "e".repeat(64),
      pubkey: "a".repeat(64),
      kind: 1,
      created_at: 1,
      content: "?",
      tags: [],
      sig: "s",
    };
    const posts = [{ key: "p0", text: "Yes.", answers: { event, author: "Ana" } }];
    saveConversation(ME, "one", { ...saying("reply"), posts, deleted: ["p9"] });
    expect(loadConversation(ME, "one")).toMatchObject({ posts, deleted: ["p9"] });
  });
});
