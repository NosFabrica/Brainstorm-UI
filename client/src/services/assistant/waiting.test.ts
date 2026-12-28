/** What waits for the person: answers to them, lately, that they haven't answered. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({ notices: vi.fn(), mine: vi.fn() }));
vi.mock("@/services/assistant/notices", () => ({ readNotices: h.notices }));
vi.mock("@/services/nostr", () => ({ fetchEventsByAuthors: h.mine }));

import { readWaiting } from "./waiting";

const ME = "0".repeat(64);
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
let n = 0;
const event = (content: string, over: Partial<NostrEvent> = {}): NostrEvent => ({
  id: (++n).toString(16).padStart(64, "d"),
  pubkey: "a".repeat(64),
  kind: 1,
  created_at: now() - 60,
  content,
  tags: [],
  sig: "s",
  ...over,
});
const shown = (e: NostrEvent, what = "reply", who = "Ana") => ({
  row: { event: e, what, at: e.created_at, people: [e.pubkey], key: e.id },
  who: [who],
  fresh: true,
});
const notices = (...rows: ReturnType<typeof shown>[]) =>
  h.notices.mockResolvedValue({ shown: rows, more: 0, others: 0 });

beforeEach(() => {
  h.notices.mockReset();
  h.mine.mockReset().mockResolvedValue([]);
});

describe("what waits for the person", () => {
  it("is who answered them, newest first as they come, three at most", async () => {
    notices(...["one", "two", "three", "four"].map((t) => shown(event(t))));
    const waiting = await readWaiting(ME);
    expect(waiting.map((w) => w.post.event.content)).toEqual(["one", "two", "three"]);
    expect(waiting[0]).toMatchObject({ what: "reply", post: { author: "Ana" } });
  });

  it("leaves out what they answered already, by an answer to that very post", async () => {
    const [done, open] = [event("done"), event("open")];
    notices(shown(done), shown(open));
    const root = ["e", open.id, "", "root"];
    h.mine.mockResolvedValue([event("Thanks", { pubkey: ME, tags: [root, ["e", done.id, "", "reply"]] })]);
    expect((await readWaiting(ME)).map((w) => w.post.event.content)).toEqual(["open"]);
  });

  it("leaves out what is weeks old, and what was said to someone else in a conversation of theirs", async () => {
    notices(shown(event("old", { created_at: now() - 20 * DAY })), shown(event("to bo"), "thread"), shown(event("hi")));
    expect((await readWaiting(ME)).map((w) => w.post.event.content)).toEqual(["hi"]);
  });

  it("still says who answered where their own answers can't be read", async () => {
    notices(shown(event("hi")));
    h.mine.mockRejectedValue(new Error("no relay"));
    expect(await readWaiting(ME)).toHaveLength(1);
  });
});
