// @vitest-environment jsdom
/** The Create page (/create): posts, threads and articles, kept as they are typed and published when their writer says. */
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { AssistantContext, type Assistant, type ChatDraft } from "@/hooks/useAssistant";
import { newArticle, type ArticleDraft } from "@/lib/articles/article";
import { articleDraft, articleDrafts, keepArticle, keepSyncRow } from "@/lib/articles/drafts";
import { wordsOf } from "@/lib/articles/sync";
import { answerDrafts, keepAnswerDraft } from "@/lib/answerDrafts";
import { closeAnswer, useOpenAnswer } from "@/lib/answerBox";
import { keepPostDraft, keepPostsMet, postDraft, postDrafts } from "@/lib/postDrafts";
import type { PostOffer } from "@/lib/postOffers";
import { POST_RULES } from "@/lib/postSync";
import { AssistantPageContext, type BesidePage } from "@/hooks/useAssistantPage";

const h = vi.hoisted(() => ({
  publish: vi.fn(),
  note: vi.fn(),
  thread: vi.fn(),
  sync: { state: "synced", long: [] } as { state: string; long: string[] },
  outside: false,
  syncNow: vi.fn(),
  left: vi.fn(),
  flags: { photos: true, chatThreads: true, articles: true, chatReplies: true, chatComments: true, chatQuotes: true },
  open: vi.fn(),
  send: vi.fn(),
  recent: {} as Record<number, object[]>,
  settled: true,
  photoProps: null as null | { send: (f: File) => Promise<string>; onSending: (n: number) => void },
}));
const me = "a".repeat(64);
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), displayName: "Reader" }),
}));
vi.mock("@/services/draftSync", () => ({
  useDraftSync: () => h.sync,
  syncDrafts: h.syncNow,
  sendOnLeaving: h.left,
  beforeMeeting: () => () => {},
  asksOutside: () => h.outside,
}));
vi.mock("@/config/featureFlags", async (real) => ({ ...(await real<object>()), FEATURES: h.flags }));
vi.mock("@/hooks/useRecentByKinds", () => ({
  useRecentByKinds: (_: string, [kind]: number[]) => ({
    events: h.recent[kind] ?? [],
    loading: !h.settled && !h.recent[kind]?.length,
    settled: h.settled,
  }),
}));
vi.mock("@/services/photos", () => ({
  openPhoto: h.open,
  makePhoto: async (file: File, cover?: object) => ({ blob: file, size: { w: 1600, h: 900 }, cover }),
  sendPhoto: h.send,
  toLookAt: async () => "data:image/jpeg;base64,AA",
}));
vi.mock("@/services/notes", () => ({ publishArticle: h.publish, publishNote: h.note, publishThread: h.thread }));
vi.mock("@/components/messages/usePeopleSearch", () => ({
  usePeopleSearch: () => ({ people: [] }),
  personLabel: () => "",
}));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
// The editor itself needs a browser that lays text out: it is tried in one (its state is tested beside it).
vi.mock("@/components/write/StoryEditor", () => ({
  default: ({
    story,
    onChange,
    photos,
  }: {
    story: string;
    onChange: (s: string) => void;
    photos: typeof h.photoProps;
  }) => {
    h.photoProps = photos;
    return <textarea aria-label="Your story" value={story} onChange={(e) => onChange(e.target.value)} />;
  },
}));

import WritePage from "./CreatePage";

let at: ReturnType<typeof memoryLocation>;
const open = (path: string) => {
  at = memoryLocation({ path, record: true });
  return render(
    <Router hook={at.hook}>
      <WritePage />
    </Router>,
  );
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const here = () => at.history![at.history!.length - 1];

beforeEach(() => {
  localStorage.clear();
  h.publish.mockReset();
  h.note.mockReset();
  h.thread.mockReset();
  h.syncNow.mockReset();
  h.left.mockReset();
  h.sync = { state: "synced", long: [] };
  h.outside = false;
  h.recent = {};
  h.settled = true;
  h.flags.photos = true;
  h.send.mockReset();
  h.open.mockReset().mockResolvedValue({ url: "blob:x", size: { w: 1600, h: 1600 }, close: () => {} });
});
afterEach(cleanup);

const post = (n = 1) => screen.getByLabelText<HTMLTextAreaElement>(n > 1 ? `Post ${n}` : "Your post");
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const sentPost = (id: string) => ({ id: id.repeat(64), pubkey: me, kind: 1, tags: [], content: "", created_at: 1 });
const draftPost = (id: string, text: string, more = {}) => keepPostDraft(me, { id, text, people: [], ...more });

describe("writing a post", () => {
  it("is what the page opens on, empty, with nothing kept until something is typed", async () => {
    draftPost("one", "Before");
    open("/create");
    expect(post().value).toBe("");
    expect(screen.getByRole("button", { name: "Publish" })).toHaveProperty("disabled", true);
    expect(postDrafts(me)).toHaveLength(1);
    fireEvent.change(post(), { target: { value: "The last tram left at 12:52." } });
    expect(postDrafts(me)[0]).toMatchObject({ text: "The last tram left at 12:52." });
    expect(here()).toBe(`/create/${postDrafts(me)[0].id}`);
    expect(screen.getByRole("status").textContent).toBe("Saved · only you can see this");
  });

  it("goes out in one press, and is shown; its draft is gone", async () => {
    h.note.mockResolvedValue(sentPost("e"));
    open("/create");
    fireEvent.change(post(), { target: { value: " The last tram. " } });
    press("Publish");
    await waitFor(() => expect(here()).toMatch(/^\/e\/nevent1/));
    expect(h.note).toHaveBeenCalledWith({ text: "The last tram.", people: [] });
    expect(postDrafts(me)).toEqual([]);
  });

  it("stays, and says why, where it isn't published", async () => {
    h.note.mockRejectedValue(new Error("No relay took the post."));
    open("/create");
    fireEvent.change(post(), { target: { value: "The last tram." } });
    press("Publish");
    expect((await screen.findByRole("alert")).textContent).toMatch(/wasn't published/);
    expect(postDrafts(me)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveProperty("disabled", false);
  });

  it("says so where the browser won't keep it", () => {
    open("/create");
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    fireEvent.change(post(), { target: { value: "The last tram." } });
    expect(screen.getByText(/^Not saved/)).toBeTruthy();
    full.mockRestore();
  });

  it("goes on into a thread, and where that stops partway goes on from there", async () => {
    h.thread.mockImplementation(async (_: unknown, __: unknown, step: (now: object) => void) => {
      step({ out: [sentPost("a")] });
      throw new Error("No relay took the post.");
    });
    const page = open("/create");
    fireEvent.change(post(), { target: { value: "One" } });
    press("Add another post");
    fireEvent.change(post(2), { target: { value: "Two" } });
    press("Publish all 2");
    expect(await screen.findByText(/1 of 2 published/)).toBeTruthy();
    expect(screen.queryByLabelText("Your post")).toBeNull();
    page.unmount();
    open(`/create/${postDrafts(me)[0].id}`);
    h.thread.mockResolvedValue([sentPost("a"), sentPost("b")]);
    press("Continue");
    await waitFor(() => expect(here()).toMatch(/^\/e\/nevent1/));
    expect(h.thread.mock.lastCall![0]).toMatchObject({ text: "One", then: ["Two"] });
    expect(h.thread.mock.lastCall![1]).toMatchObject({ out: [{ id: "a".repeat(64) }] });
    expect(h.note).not.toHaveBeenCalled();
  });

  it("isn't sent twice by coming back to it while it is on its way", async () => {
    let done: (e: object) => void = () => {};
    h.note.mockReturnValue(new Promise((r) => (done = r)));
    const page = open("/create");
    fireEvent.change(post(), { target: { value: "One" } });
    press("Publish");
    const { id } = postDrafts(me)[0];
    page.unmount();
    open(`/create/${id}`);
    expect(screen.getByRole("button", { name: /Publishing/ })).toHaveProperty("disabled", true);
    await act(async () => done(sentPost("e")));
    expect(postDrafts(me)).toEqual([]);
  });
});

describe("writing an article", () => {
  it("opens empty, and keeps it as it is typed", async () => {
    open("/create/article");
    await screen.findByLabelText("Your story");
    expect(articleDrafts(me)).toEqual([]);
    type("Title", "Night trams");
    type("Subtitle", "Who chose the hour?");
    type("Your story", "The 28 stops at 12:52.");
    expect(await screen.findByText(/^Saved/)).toBeTruthy();
    expect(articleDrafts(me)[0]).toMatchObject({
      title: "Night trams",
      subtitle: "Who chose the hour?",
      body: "The 28 stops at 12:52.",
    });
    expect(here()).toBe(`/create/${articleDrafts(me)[0].id}`);
  });

  it("keeps the last words where the page is left before they were", async () => {
    const page = open("/create/article");
    await screen.findByLabelText("Your story");
    type("Title", "Night trams");
    page.unmount();
    expect(articleDrafts(me)[0].title).toBe("Night trams");
  });

  it("says so where the browser won't keep it", async () => {
    open("/create/article");
    await screen.findByLabelText("Your story");
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    type("Title", "Night trams");
    expect(await screen.findByText(/^Not saved/)).toBeTruthy();
    full.mockRestore();
  });
});

describe("choosing what it is", () => {
  // There twice: in the bar, and on a phone under it.
  const picker = () => screen.getAllByRole("group", { name: "What you're making" })[0];
  const kind = () => picker().querySelector("[aria-pressed=true]")?.textContent;
  const turn = (name: string) => fireEvent.click(within(picker()).getByRole("button", { name }));
  const story = async () => (await screen.findByLabelText<HTMLTextAreaElement>("Your story")).value;

  it("keeps the words, and one draft of them", async () => {
    open("/create");
    expect(kind()).toBe("Post");
    fireEvent.change(post(), { target: { value: "Night trams" } });
    turn("Article");
    expect(await story()).toBe("Night trams");
    expect(kind()).toBe("Article");
    type("Your story", "Night trams, and why");
    await waitFor(() => expect(articleDrafts(me)).toHaveLength(1));
    expect(postDrafts(me)).toEqual([]);
    expect(here()).toBe(`/create/${articleDrafts(me)[0].id}`);
    turn("Post");
    expect(post().value).toBe("Night trams, and why");
  });

  it("isn't taken for leaving the article once its words are kept", async () => {
    draftPost("one", "Night trams");
    open("/create/one");
    turn("Article");
    await story();
    type("Your story", "Night trams, and why");
    await waitFor(() => expect(postDrafts(me)).toEqual([]));
    expect(h.left).not.toHaveBeenCalled();
  });

  it("looked at and left, changes nothing", async () => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "**Loud** words" });
    open("/create/one");
    await story();
    turn("Post");
    expect(post().value).toBe("Night trams\n\nLoud words");
    turn("Article");
    expect(await story()).toBe("**Loud** words");
    expect(postDrafts(me)).toEqual([]);
    expect(articleDrafts(me)).toHaveLength(1);
  });

  it("never lets go of what the other can't hold, and says so", async () => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "**Loud** words" });
    open("/create/one");
    await story();
    turn("Post");
    expect(screen.getByText("Your article is still in your drafts, as it was.")).toBeTruthy();
    fireEvent.change(post(), { target: { value: "Shorter" } });
    expect(postDrafts(me)).toHaveLength(1);
    expect(articleDraft(me, "one")).toMatchObject({ title: "Night trams", body: "**Loud** words" });
  });

  it("publishes one as it was turned, untouched", async () => {
    h.note.mockResolvedValue(sentPost("e"));
    keepArticle(me, { ...newArticle("one"), body: "Plain words" });
    open("/create/one");
    await story();
    turn("Post");
    press("Publish");
    await waitFor(() => expect(here()).toMatch(/^\/e\/nevent1/));
    expect(h.note).toHaveBeenCalledWith({ text: "Plain words", people: [] });
    expect([...postDrafts(me), ...articleDrafts(me)]).toEqual([]);
  });

  it("isn't offered for changes to what is published, or a thread partly out", async () => {
    const published = { d: "x", at: 1, tags: [] };
    keepArticle(me, { ...newArticle("one"), title: "T", body: "B", published });
    const page = open("/create/one");
    await story();
    expect(screen.queryByRole("group", { name: "What you're making" })).toBeNull();
    page.unmount();
    draftPost("two", "One", { then: ["Two"], sent: { out: [sentPost("a")] } });
    open("/create/two");
    expect(screen.queryByRole("group", { name: "What you're making" })).toBeNull();
  });
});

describe("drafts already begun", () => {
  beforeEach(() => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Three words here" });
  });
  it("are counted beside a new one, the one being written among them", () => {
    draftPost("two", "Hello");
    open("/create");
    expect(screen.getAllByRole("link", { name: "Drafts 2" })[0].getAttribute("href")).toBe("/create/drafts");
  });
  it("are listed whatever they are, the last written first", () => {
    draftPost("two", "First words\nand more", { then: ["b", "c"] });
    open("/create/drafts");
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toMatch(/First words.*Thread of 3/);
    expect(screen.getByRole("link", { name: /First words/ }).getAttribute("href")).toBe("/create/two");
    fireEvent.click(screen.getByRole("link", { name: /First words/ }));
    expect(post().value).toBe("First words\nand more");
  });
  it("offers to sync them, posts too", () => {
    h.sync = { state: "off", long: [] };
    localStorage.clear();
    draftPost("two", "Hello");
    open("/create/drafts");
    expect(screen.getByRole("button", { name: "Sync my drafts" })).toBeTruthy();
  });
  it("say what stays, where a thread partly out is discarded", async () => {
    draftPost("two", "One", { then: ["Two"], sent: { out: [sentPost("a")] } });
    open("/create/drafts");
    press("Discard One");
    expect(await screen.findByText(/already published stay up/)).toBeTruthy();
    press("Discard");
    await waitFor(() => expect(postDrafts(me)).toEqual([]));
  });
  it("are listed, to go on with or discard, beside a new one", async () => {
    open("/create/drafts");
    expect(screen.getByRole("link", { name: /Night trams/ }).getAttribute("href")).toBe("/create/one");
    expect(screen.getByRole("link", { name: "Create" }).getAttribute("href")).toBe("/create");
    fireEvent.click(screen.getByRole("button", { name: "Discard Night trams" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(articleDrafts(me)).toEqual([]));
  });
  it("open where they were left", async () => {
    open("/create/one");
    expect(((await screen.findByLabelText("Your story")) as HTMLTextAreaElement).value).toBe("Three words here");
    expect((screen.getByLabelText("Title") as HTMLTextAreaElement).value).toBe("Night trams");
  });
  it("don't include a published one opened and left as it was, until something is changed", async () => {
    keepArticle(me, { ...newArticle("two"), title: "Walks", body: "Words", untouched: true });
    const page = open("/create/drafts");
    expect(screen.queryByRole("link", { name: /Walks/ })).toBeNull();
    page.unmount();
    const editing = open("/create/two");
    await screen.findByLabelText("Your story");
    type("Subtitle", "Mine");
    editing.unmount();
    open("/create/drafts");
    expect(screen.getByRole("link", { name: /Walks/ })).toBeTruthy();
  });
  it("say so where this browser hasn't one", () => {
    open("/create/gone");
    expect(screen.getByText("That draft isn't in this browser.")).toBeTruthy();
  });
});

describe("publishing", () => {
  const begin = async () => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Words." });
    open("/create/one");
    await screen.findByLabelText("Your story");
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    return screen.findByRole("dialog");
  };
  const press = () => {
    const buttons = screen.getAllByRole("button", { name: "Publish now" });
    fireEvent.click(buttons[buttons.length - 1]);
  };

  it("asks first, then publishes what is written with its topics, lets the draft go and shows the article", async () => {
    h.publish.mockResolvedValue({ id: "e".repeat(64), pubkey: me, kind: 30023, tags: [["d", "night-trams-one"]] });
    await begin();
    expect(h.publish).not.toHaveBeenCalled();
    type("Topics", "#Trams, lisbon");
    press();
    await waitFor(() => expect(here()).toMatch(/^\/e\/naddr1/));
    expect(h.publish).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Night trams", topics: ["trams", "lisbon"] }),
    );
    expect(articleDrafts(me)).toEqual([]);
  });

  it("keeps the draft and says why where it isn't published", async () => {
    h.publish.mockRejectedValue(new Error("No relay took the article."));
    await begin();
    press();
    expect(await screen.findByText("No relay took the article.")).toBeTruthy();
    expect(articleDrafts(me)).toHaveLength(1);
  });

  it("isn't offered until there is a title and a story", async () => {
    open("/create/article");
    await screen.findByLabelText("Your story");
    expect(screen.getByRole("button", { name: "Publish" })).toHaveProperty("disabled", true);
    type("Title", "T");
    act(() => type("Your story", "S"));
    expect(screen.getByRole("button", { name: "Publish" })).toHaveProperty("disabled", false);
  });
});

describe("with the assistant beside it", () => {
  const story = () => screen.getByLabelText<HTMLTextAreaElement>("Your story").value;
  const suggest = (changes: ArticleDraft["changes"]) =>
    act(() => void keepArticle(me, { ...articleDrafts(me)[0], changes }));
  const heads = (texts: string[]) =>
    texts.map((text, i) => ({ id: `t${i}`, part: "title" as const, was: "Night trams", text }));
  beforeEach(() => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "One." });
  });

  it("takes up other titles as they come, and one is picked or the writer's stays", async () => {
    open("/create/one");
    await screen.findByLabelText("Your story");
    suggest(heads(["Last tram", "One o'clock"]));
    fireEvent.click(screen.getByRole("button", { name: /One o'clock/ }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Title").value).toBe("One o'clock");
    expect(articleDrafts(me)[0]).toMatchObject({ title: "One o'clock", changes: [] });
    suggest(heads(["Last tram"]));
    fireEvent.click(screen.getByRole("button", { name: "Keep my title" }));
    expect(screen.queryByRole("group", { name: /Other titles/ })).toBeNull();
    expect(articleDrafts(me)[0].title).toBe("One o'clock");
  });

  it("keeps the words being typed when a suggestion comes in the middle of them", async () => {
    open("/create/one");
    await screen.findByLabelText("Your story");
    type("Your story", "One. Two");
    suggest(heads(["Last tram"]));
    expect(story()).toBe("One. Two");
    expect(screen.getByRole("button", { name: /Last tram/ })).toBeTruthy();
    fireEvent.blur(screen.getByLabelText("Your story"));
    expect(articleDrafts(me)[0]).toMatchObject({ body: "One. Two", changes: [{ text: "Last tram" }] });
  });

  it("shows what was drafted into an empty one, and says which article is on screen", async () => {
    const setOnScreen = vi.fn();
    at = memoryLocation({ path: "/create/article", record: true });
    render(
      <AssistantContext.Provider value={{ setOnScreen } as unknown as Assistant}>
        <Router hook={at.hook}>
          <WritePage />
        </Router>
      </AssistantContext.Provider>,
    );
    await screen.findByLabelText("Your story");
    const on = setOnScreen.mock.lastCall![0];
    expect(on).toMatchObject({ kind: "article", begun: false });
    act(() => void keepArticle(me, { ...newArticle(on.id), title: "Trams", body: "Drafted." }));
    expect(story()).toBe("Drafted.");
    expect(here()).toBe(`/create/${on.id}`);
    expect(setOnScreen.mock.lastCall![0]).toMatchObject({ id: on.id, title: "Trams", begun: true });
  });
});

describe("a post, with Brainstorm beside it", () => {
  const offer = (offers: PostOffer[]) => act(() => void keepPostDraft(me, { ...postDraft(me, "one")!, offers }));
  const one = (post: number, ...ways: string[]): PostOffer => ({ post, ways: ways.map((w) => [w]), people: [] });
  const beside = (path: string) => {
    const setOnScreen = vi.fn();
    const room = vi.fn();
    const assistant = { setOnScreen, open: () => (room.mock.lastCall![0] as BesidePage).open() };
    at = memoryLocation({ path, record: true });
    render(
      <AssistantContext.Provider value={assistant as unknown as Assistant}>
        <AssistantPageContext.Provider value={{ beside: room, hold: () => {} }}>
          <Router hook={at.hook}>
            <WritePage />
          </Router>
        </AssistantPageContext.Provider>
      </AssistantContext.Provider>,
    );
    return { on: () => setOnScreen.mock.lastCall![0] };
  };

  it("offers other words under it, and leaves the writer's until one is used", () => {
    draftPost("one", "The last tram left early.");
    open("/create/one");
    offer([one(0, "Early again.", "It left early.")]);
    expect(post().value).toBe("The last tram left early.");
    press(/It left early/);
    expect(post().value).toBe("It left early.");
    expect(postDraft(me, "one")).toMatchObject({ text: "It left early.", offers: [] });
    expect(screen.queryByRole("button", { name: /Early again/ })).toBeNull();
    press("Undo");
    expect(post().value).toBe("The last tram left early.");
    expect(screen.getByRole("button", { name: /Early again/ })).toBeTruthy();
  });

  it("leaves the keyboard up as something in it is pressed, so the phone's bar doesn't come back under the finger", () => {
    draftPost("one", "One");
    open("/create/one");
    offer([one(0, "Uno")]);
    for (const name of ["Keep mine", "Add another post"])
      expect(fireEvent.mouseDown(screen.getByRole("button", { name }))).toBe(false);
    expect(fireEvent.mouseDown(post())).toBe(true);
  });

  it("undoes without losing what was offered since", () => {
    draftPost("one", "One");
    open("/create/one");
    offer([one(0, "Uno")]);
    press(/Uno/);
    offer([{ ways: [["First", "Second"]], people: [] }]);
    press("Undo");
    expect(post().value).toBe("One");
    expect(screen.getByText("As a thread of 2")).toBeTruthy();
  });

  it("can't undo into a thread that is partly out", async () => {
    draftPost("one", "One");
    open("/create/one");
    offer([{ ways: [["First", "Second"]], people: [] }]);
    press(/Use this$/);
    h.thread.mockImplementation(async (_: unknown, __: unknown, step: (now: object) => void) => {
      step({ out: [sentPost("a")] });
      throw new Error("No relay took the post.");
    });
    press(/Publish all/);
    await screen.findByText(/1 of 2 published/);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("stays with its post as empty ones are dropped, and one that comes meanwhile is kept", async () => {
    draftPost("one", "", { then: ["Two", "Three"], offers: [one(1, "2")] });
    open("/create/one");
    let fail = (_: Error) => {};
    h.thread.mockImplementation(() => new Promise((_, no) => (fail = no)));
    press(/Publish all/);
    expect(postDraft(me, "one")).toMatchObject({ text: "Two", then: ["Three"], offers: [one(0, "2")] });
    offer([one(0, "2"), one(1, "3")]);
    await act(async () => fail(new Error("No relay took the post.")));
    press(/^3/);
    expect(postDraft(me, "one")).toMatchObject({ text: "Two", then: ["3"], offers: [one(0, "2")] });
  });

  it("is there again when an article it was looked at as is a post again", async () => {
    draftPost("one", "One", { offers: [one(0, "Uno")] });
    open("/create/one");
    fireEvent.click(screen.getAllByRole("button", { name: "Article" })[0]);
    await screen.findByLabelText("Your story");
    fireEvent.click(screen.getAllByRole("button", { name: "Post" })[0]);
    expect(screen.getByRole("button", { name: /Uno/ })).toBeTruthy();
  });

  it("has nothing to undo once it was written further on elsewhere", () => {
    draftPost("one", "One");
    open("/create/one");
    offer([one(0, "Uno")]);
    press(/Uno/);
    act(() => void keepPostDraft(me, { ...postDraft(me, "one")!, text: "From the phone" }));
    expect(post().value).toBe("From the phone");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("keeps the writer's own, and what is typed meanwhile", () => {
    draftPost("one", "One");
    open("/create/one");
    offer([one(0, "Uno")]);
    fireEvent.change(post(), { target: { value: "One, and more" } });
    expect(screen.getByRole("button", { name: /Uno/ })).toBeTruthy();
    press("Keep mine");
    expect(postDraft(me, "one")).toMatchObject({ text: "One, and more", offers: [] });
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("puts a thread in its place, whom it names with it", () => {
    draftPost("one", "All of it");
    open("/create/one");
    const people = [{ name: "Maria", pubkey: "b".repeat(64), choices: [] }];
    offer([{ ways: [["First @Maria", "Second"]], people }]);
    expect(screen.getByText("As a thread of 2")).toBeTruthy();
    press(/Use this$/);
    expect(post(2).value).toBe("Second");
    expect(postDraft(me, "one")).toMatchObject({ text: "First @Maria", then: ["Second"], people });
  });

  it("follows its post in a thread as another is taken out", () => {
    draftPost("one", "One", { then: ["Two", "Three"] });
    open("/create/one");
    offer([one(2, "3")]);
    press("Take out post 2");
    press(/^3/);
    expect(postDraft(me, "one")).toMatchObject({ text: "One", then: ["3"] });
  });

  it("shows what was drafted into an empty one, under its address, and says what is on screen", () => {
    const { on } = beside("/create");
    expect(on()).toMatchObject({ kind: "draft", begun: false, posts: 1 });
    const { id } = on();
    act(() => void draftPost(id, "Drafted.", { then: ["More."] }));
    expect(post().value).toBe("Drafted.");
    expect(here()).toBe(`/create/${id}`);
    expect(on()).toEqual({ kind: "draft", id, begun: true, posts: 2 });
  });

  it("opens from Help, and stays open as the post becomes an article", async () => {
    beside("/create");
    press("Help");
    expect(screen.getByRole("complementary", { name: "Help from Brainstorm" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Article" })[0]);
    await screen.findByLabelText("Your story");
    expect(screen.getByRole("complementary", { name: "Help from Brainstorm" })).toBeTruthy();
    // Gone from what is being written, the next one opens without it.
    act(() => at.navigate("/create/drafts"));
    act(() => at.navigate("/create"));
    expect(post().value).toBe("");
    expect(screen.queryByRole("complementary", { name: "Help from Brainstorm" })).toBeNull();
  });

  it("has no Help where there is no assistant", () => {
    open("/create");
    expect(screen.queryByRole("button", { name: "Help" })).toBeNull();
  });
});

describe("on the writer's other devices", () => {
  const keep = () => keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Words." });
  const cloud = async (name: RegExp) => fireEvent.click(await screen.findByRole("button", { name }));

  it("says once it is there too, and that only its writer can read it", async () => {
    keep();
    keepSyncRow(me, { drafts: { one: { event: "e", at: 1, words: wordsOf(articleDraft(me, "one")!) } } });
    open("/create/one");
    await cloud(/On all your devices/);
    expect(await screen.findByText(/only you can read it/)).toBeTruthy();
    await screen.findByLabelText("Your story");
    type("Title", "Night trams, later");
    expect(await screen.findByRole("button", { name: /Not synced yet/ })).toBeTruthy();
  });

  it("goes there as it is left for the list, with its last words", async () => {
    open("/create/article");
    await screen.findByLabelText("Your story");
    type("Title", "Night trams");
    h.left.mockImplementation(() => expect(articleDrafts(me)[0].title).toBe("Night trams"));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await screen.findByRole("heading", { name: "Your drafts" });
    expect(h.left).toHaveBeenCalledWith(me);
  });

  it("asks nothing of an outside signer until its owner presses", async () => {
    keep();
    h.sync = { state: "off", long: [] };
    h.outside = true;
    open("/create/one");
    await cloud(/Only in this browser/);
    expect(await screen.findByText(/Your signer may ask you/)).toBeTruthy();
    expect(h.syncNow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sync my drafts" }));
    expect(h.syncNow).toHaveBeenCalledWith(me, { asked: true });
  });

  it("says it is safe here where the relays don't answer, and tries again", async () => {
    keep();
    h.sync = { state: "waiting", long: [] };
    open("/create/one");
    await cloud(/Not synced yet/);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(h.syncNow).toHaveBeenCalled();
  });

  it("says which is too long to go", async () => {
    keep();
    h.sync = { state: "synced", long: ["one"] };
    open("/create/one");
    expect(await screen.findByRole("button", { name: /Too long to sync/ })).toBeTruthy();
  });

  it("looks for them before saying there are none, on a device that never had any", async () => {
    h.sync = { state: "syncing", long: [] };
    const page = open("/create/drafts");
    expect(screen.getByText(/Looking for your drafts/)).toBeTruthy();
    expect(screen.queryByText("No drafts yet")).toBeNull();
    page.unmount();
    keepSyncRow(me, { met: 1 });
    open("/create/drafts");
    expect(screen.getByText("No drafts yet")).toBeTruthy();
  });

  it("tells another device's version from the one it was kept beside, and what discarding does", async () => {
    keep();
    keepArticle(me, { ...newArticle("two"), title: "Night trams", body: "Other words.", copy: true });
    keepSyncRow(me, { drafts: { two: { event: "e", at: 1, words: "w" } } });
    open("/create/drafts");
    expect(screen.getByText(/From your other device/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Discard Night trams" })[0]);
    expect(await screen.findByText(/deletes it from all your devices/)).toBeTruthy();
  });
});

describe("one home for every draft", () => {
  const trams = {
    id: "c".repeat(64),
    pubkey: "b".repeat(64),
    kind: 1,
    tags: [],
    content: "Trams stop at one.",
    created_at: 1,
    sig: "s",
  };
  let waiting: ChatDraft[] = [];
  let hear = (_: ChatDraft[]) => {};
  /** What Brainstorm drafted: the page hears of it from the assistant, and never reads its chats. */
  const drafted = (key: string, words: string, more: Partial<ChatDraft> = {}) => {
    const gone = () => {
      waiting = waiting.filter((d) => d.key !== key);
      hear(waiting);
    };
    const draft: ChatDraft = { chat: "one", key, at: Date.now(), words, is: "post", discard: gone, ...more };
    if (draft.is === "post")
      draft.toCreate = () => (keepPostDraft(me, { id: "moved", text: words, people: [] }), gone(), "moved");
    waiting = [draft, ...waiting];
    hear(waiting);
  };
  beforeEach(() => {
    waiting = [];
    hear = () => {};
  });
  const withChat = (path: string) => {
    const opened = vi.fn();
    const watchDrafts = (told: typeof hear) => {
      hear = told;
      told(waiting);
      return () => void (hear = () => {});
    };
    at = memoryLocation({ path, record: true });
    render(
      <AssistantContext.Provider value={{ open: opened, setOnScreen: vi.fn(), watchDrafts } as unknown as Assistant}>
        <Router hook={at.hook}>
          <WritePage />
        </Router>
      </AssistantContext.Provider>,
    );
    return opened;
  };
  const row = (words: RegExp) => screen.getAllByRole("listitem").find((r) => words.test(r.textContent ?? ""))!;

  it("has those Brainstorm drafted, and one is taken here to go on with", async () => {
    drafted("p", "From the chat", { then: 1 });
    withChat("/create/drafts");
    expect(row(/From the chat/).textContent).toMatch(/Thread of 2 · From Brainstorm/);
    fireEvent.click(within(row(/From the chat/)).getByRole("button", { name: /Open in Create/ }));
    expect(post().value).toBe("From the chat");
    expect(waiting).toEqual([]);
    expect(here()).toBe("/create/moved");
  });

  it("opens one it can't hold where it is published from: at its card in its chat", () => {
    drafted("p", "Me too", { is: "reply", author: "Ana" });
    const opened = withChat("/create/drafts");
    expect(row(/Me too/).textContent).toMatch(/Reply to Ana · From Brainstorm/);
    fireEvent.click(within(row(/Me too/)).getByRole("button", { name: /Open in chat/ }));
    expect(opened).toHaveBeenCalledWith({ draft: { chat: "one", key: "p" } });
    expect(waiting).toHaveLength(1);
  });

  it("has the answers begun under posts, each opening at its post", () => {
    keepAnswerDraft(me, { as: "reply", on: { event: trams, author: "Ana" }, text: "until one", people: [] });
    withChat("/create/drafts");
    expect(row(/until one/).textContent).toMatch(/Reply to Ana/);
    fireEvent.click(within(row(/until one/)).getByRole("button", { name: /Open the post/ }));
    expect(here()).toMatch(/^\/e\//);
    expect(renderHook(() => useOpenAnswer()).result.current).toEqual({ on: trams.id, as: "reply" });
    act(() => closeAnswer());
  });

  it("discards either, saying it is only in this browser", async () => {
    drafted("p", "From the chat");
    keepAnswerDraft(me, { as: "reply", on: { event: trams, author: "Ana" }, text: "until one", people: [] });
    withChat("/create/drafts");
    press("Discard From the chat");
    expect(await screen.findByText(/only saved in this browser/)).toBeTruthy();
    press("Discard");
    await waitFor(() => expect(waiting).toEqual([]));
    await waitFor(() => expect(screen.queryByRole("alertdialog") ?? screen.queryByRole("dialog")).toBeNull());
    press("Discard until one");
    await screen.findByText(/only saved in this browser/);
    press("Discard");
    await waitFor(() => expect(answerDrafts(me)).toEqual([]));
  });

  it("counts them all beside what is being written, and hears of one drafted meanwhile", async () => {
    drafted("p", "From the chat");
    draftPost("two", "Hello");
    withChat("/create");
    expect(screen.getAllByRole("link", { name: "Drafts 2" }).length).toBeGreaterThan(0);
    act(() => drafted("q", "Another"));
    expect(screen.getAllByRole("link", { name: "Drafts 3" }).length).toBeGreaterThan(0);
  });

  it("says a post is on their other devices, and that discarding it takes it from them", async () => {
    draftPost("two", "Hello");
    keepPostsMet(me, { drafts: { two: { event: "e", at: 1, words: POST_RULES.wordsOf(postDraft(me, "two")!) } } });
    const page = open("/create/two");
    expect(screen.getByRole("button", { name: "On all your devices" })).toBeTruthy();
    page.unmount();
    expect(h.left).toHaveBeenCalledWith(me);
    open("/create/drafts");
    press("Discard Hello");
    expect(await screen.findByText(/deletes it from all your devices/)).toBeTruthy();
  });

  it("takes in what another device wrote into the post on screen", () => {
    draftPost("two", "Hello");
    open("/create/two");
    act(() => void draftPost("two", "Hello from the phone", { then: ["and more"] }));
    expect(post().value).toBe("Hello from the phone");
    expect(post(2).value).toBe("and more");
    fireEvent.change(post(2), { target: { value: "and more here" } });
    expect(postDraft(me, "two")).toMatchObject({ text: "Hello from the phone", then: ["and more here"] });
  });
});

describe("what they published", () => {
  const note = (id: string, content: string, created_at: number, tags: string[][] = []) => ({
    ...sentPost(id),
    content,
    created_at,
    tags,
  });
  const article = {
    ...sentPost("d"),
    kind: 30023,
    content: "The 28 stops here.\n\n## Nights\n\n**Late.**",
    created_at: 1_700_000_300,
    tags: [
      ["d", "night-trams"],
      ["title", "Night trams"],
    ],
  };

  it("is a tab beside the drafts: their posts and articles, the newest first, and no replies", () => {
    h.recent = {
      1: [
        note("a", "The last tram left.\nMore", 1_700_000_400),
        note("b", "A reply", 1_700_000_350, [["e", "f".repeat(64), "", "root"]]),
      ],
      30023: [article],
    };
    open("/create/drafts");
    press("Published");
    expect(here()).toBe("/create/published");
    const rows = screen.getAllByRole("listitem").map((r) => r.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/^The last tram left\.Post/),
      expect.stringMatching(/^Night tramsArticle/),
    ]);
    expect(screen.getByRole("link", { name: /The last tram/ }).getAttribute("href")).toMatch(/^\/e\//);
    expect(screen.queryByText(/Scheduled/)).toBeNull();
  });

  it("opens an article to be changed", () => {
    h.recent = { 30023: [article] };
    open("/create/published");
    press("Edit Night trams");
    expect(here()).toBe(`/create/${articleDrafts(me)[0].id}`);
    expect(articleDrafts(me)[0]).toMatchObject({ title: "Night trams", published: { d: "night-trams" } });
  });

  it("says it is looking, and then that there is nothing", () => {
    h.settled = false;
    const page = open("/create/published");
    expect(screen.getByText(/Looking for what you've published/)).toBeTruthy();
    page.unmount();
    h.settled = true;
    open("/create/published");
    expect(screen.getByText("Nothing published yet")).toBeTruthy();
  });
});

describe("photos", () => {
  const url = "https://photos.test/a.jpg";
  const tag = ["imeta", `url ${url}`, "m image/jpeg", "dim 1600x900", "x aa"];
  const file = new File(["x"], "tram.jpg", { type: "image/jpeg" });
  const begin = async (over: Partial<ArticleDraft> = {}, help = vi.fn()) => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Words.", ...over });
    at = memoryLocation({ path: "/create/one", record: true });
    render(
      <AssistantContext.Provider value={{ open: vi.fn(), setOnScreen: vi.fn(), help } as unknown as Assistant}>
        <Router hook={at.hook}>
          <WritePage />
        </Router>
      </AssistantContext.Provider>,
    );
    await screen.findByLabelText("Your story");
  };
  const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
  const choose = () => fireEvent.change(screen.getByLabelText("Cover photo"), { target: { files: [file] } });
  const kept = () => articleDraft(me, "one")!;

  it("aren't there at all while they are switched off", async () => {
    h.flags.photos = false;
    await begin();
    expect(screen.queryByRole("button", { name: /cover/i })).toBeNull();
    expect(screen.queryByText(/Photos are public/)).toBeNull();
    expect(h.photoProps).toBeUndefined();
  });

  it("are said to be public before any is chosen, and still are with a cover on", async () => {
    await begin();
    const line = "Photos are public as soon as you add them, even before you publish.";
    expect(screen.getByText(line)).toBeTruthy();
    cleanup();
    await begin({ cover: { url, alt: "" } });
    expect(screen.getByText(line)).toBeTruthy();
  });

  it("a cover is cut to a shape, sent, and kept with the article until it's taken off", async () => {
    h.send.mockResolvedValue({ url, tag });
    await begin();
    choose();
    fireEvent.click(await screen.findByRole("radio", { name: "Wide" }));
    fireEvent.change(screen.getByRole("slider", { name: /top to bottom/ }), { target: { value: "100" } });
    expect(h.send).not.toHaveBeenCalled();
    press("Use this cover");
    await waitFor(() => expect(kept().cover).toEqual({ url, alt: "" }));
    expect(h.send).toHaveBeenCalledWith(expect.objectContaining({ cover: { shape: "wide", at: 1 } }));
    expect(kept().photos).toEqual([tag]);
    press("Remove cover");
    await waitFor(() => expect(kept().cover).toBeUndefined());
    expect(kept().body).toBe("Words.");
  });

  it("a cover that isn't taken says why, and can be tried again", async () => {
    h.send.mockRejectedValue(new Error("This photo wasn't accepted."));
    await begin();
    choose();
    fireEvent.click(await screen.findByRole("button", { name: "Use this cover" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This photo wasn't accepted.");
    expect((screen.getByRole("button", { name: "Use this cover" }) as HTMLButtonElement).disabled).toBe(false);
    expect(kept().cover).toBeUndefined();
  });

  it("nothing is published while one is on its way, and its size is kept with the article", async () => {
    let sent: (photo: object) => void = () => {};
    h.send.mockReturnValue(new Promise((done) => (sent = done)));
    await begin();
    const button = () => screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    act(() => h.photoProps!.onSending(1));
    expect(button().disabled).toBe(true);
    expect(screen.getByText("Adding your photo…")).toBeTruthy();
    await act(async () => {
      const going = h.photoProps!.send(file);
      sent({ url, tag });
      expect(await going).toBe(url);
      h.photoProps!.onSending(0);
    });
    expect(button().disabled).toBe(false);
    await waitFor(() => expect(kept().photos).toEqual([tag]));
  });

  it("what one shows is suggested only when asked for, is the writer's to change, and its lack is said at the end", async () => {
    const help = vi.fn().mockResolvedValue({ text: "A yellow tram at night." });
    await begin({ cover: { url, alt: "" }, photos: [tag] }, help);
    press("Publish");
    expect(await screen.findByText(/^One photo has no description/)).toBeTruthy();
    press("Keep writing");
    press("Add a description");
    expect(help).not.toHaveBeenCalled();
    press("Suggest one");
    const box = (await screen.findByLabelText("Description")) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe("A yellow tram at night."));
    expect(help.mock.calls[0][0]).toEqual({ photo: "data:image/jpeg;base64,AA", title: "Night trams", caption: "" });
    fireEvent.change(box, { target: { value: "The 28 at night." } });
    press("Save");
    await waitFor(() => expect(kept().cover).toEqual({ url, alt: "The 28 at night." }));
  });
});
