// @vitest-environment jsdom
/** Writing an article (/write): kept as it is typed, published when its writer says, begun from one published before. */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { AssistantContext, type Assistant } from "@/hooks/useAssistant";
import { newArticle, type ArticleDraft } from "@/lib/articles/article";
import { articleDraft, articleDrafts, keepArticle, keepSyncRow } from "@/lib/articles/drafts";
import { wordsOf } from "@/lib/articles/sync";

const h = vi.hoisted(() => ({
  publish: vi.fn(),
  sync: { state: "synced", long: [] } as { state: string; long: string[] },
  outside: false,
  syncNow: vi.fn(),
  left: vi.fn(),
}));
const me = "a".repeat(64);
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), displayName: "Reader" }),
}));
vi.mock("@/services/articleSync", () => ({
  useArticleSync: () => h.sync,
  syncArticles: h.syncNow,
  sendOnLeaving: h.left,
  beforeMeeting: () => () => {},
  asksOutside: () => h.outside,
}));
vi.mock("@/services/notes", () => ({ publishArticle: h.publish }));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
// The editor itself needs a browser that lays text out: it is tried in one (its state is tested beside it).
vi.mock("@/components/write/StoryEditor", () => ({
  default: ({ story, onChange }: { story: string; onChange: (s: string) => void }) => (
    <textarea aria-label="Your story" value={story} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import WritePage from "./WritePage";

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
  h.syncNow.mockReset();
  h.left.mockReset();
  h.sync = { state: "synced", long: [] };
  h.outside = false;
});
afterEach(cleanup);

describe("writing", () => {
  it("opens on an empty article with nothing begun, and keeps it as it is typed", async () => {
    open("/write");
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
    expect(here()).toBe(`/write/${articleDrafts(me)[0].id}`);
  });

  it("keeps the last words where the page is left before they were", async () => {
    const page = open("/write/new");
    await screen.findByLabelText("Your story");
    type("Title", "Night trams");
    page.unmount();
    expect(articleDrafts(me)[0].title).toBe("Night trams");
  });

  it("says so where the browser won't keep it", async () => {
    open("/write/new");
    await screen.findByLabelText("Your story");
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    type("Title", "Night trams");
    expect(await screen.findByText(/^Not saved/)).toBeTruthy();
    full.mockRestore();
  });
});

describe("articles already begun", () => {
  beforeEach(() => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Three words here" });
  });
  it("are listed, to go on with or discard, beside a new one", async () => {
    open("/write");
    expect(screen.getByRole("link", { name: /Night trams/ }).getAttribute("href")).toBe("/write/one");
    expect(screen.getByRole("link", { name: /New article/ }).getAttribute("href")).toBe("/write/new");
    fireEvent.click(screen.getByRole("button", { name: "Discard Night trams" }));
    fireEvent.click(await screen.findByRole("button", { name: "Discard" }));
    await waitFor(() => expect(articleDrafts(me)).toEqual([]));
  });
  it("open where they were left", async () => {
    open("/write/one");
    expect(((await screen.findByLabelText("Your story")) as HTMLTextAreaElement).value).toBe("Three words here");
    expect((screen.getByLabelText("Title") as HTMLTextAreaElement).value).toBe("Night trams");
  });
  it("don't include a published one opened and left as it was, until something is changed", async () => {
    keepArticle(me, { ...newArticle("two"), title: "Walks", body: "Words", untouched: true });
    const page = open("/write");
    expect(screen.queryByRole("link", { name: /Walks/ })).toBeNull();
    page.unmount();
    const editing = open("/write/two");
    await screen.findByLabelText("Your story");
    type("Subtitle", "Mine");
    editing.unmount();
    open("/write");
    expect(screen.getByRole("link", { name: /Walks/ })).toBeTruthy();
  });
  it("say so where this browser hasn't one", () => {
    open("/write/gone");
    expect(screen.getByText("That draft isn't in this browser.")).toBeTruthy();
  });
});

describe("publishing", () => {
  const begin = async () => {
    keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Words." });
    open("/write/one");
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
    open("/write/new");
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
    open("/write/one");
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
    open("/write/one");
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
    at = memoryLocation({ path: "/write/new", record: true });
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
    expect(here()).toBe(`/write/${on.id}`);
    expect(setOnScreen.mock.lastCall![0]).toMatchObject({ id: on.id, title: "Trams", begun: true });
  });
});

describe("on the writer's other devices", () => {
  const keep = () => keepArticle(me, { ...newArticle("one"), title: "Night trams", body: "Words." });
  const cloud = async (name: RegExp) => fireEvent.click(await screen.findByRole("button", { name }));

  it("says once it is there too, and that only its writer can read it", async () => {
    keep();
    keepSyncRow(me, { drafts: { one: { event: "e", at: 1, words: wordsOf(articleDraft(me, "one")!) } } });
    open("/write/one");
    await cloud(/On all your devices/);
    expect(await screen.findByText(/only you can read it/)).toBeTruthy();
    await screen.findByLabelText("Your story");
    type("Title", "Night trams, later");
    expect(await screen.findByRole("button", { name: /Not synced yet/ })).toBeTruthy();
  });

  it("goes there as it is left for the list, with its last words", async () => {
    open("/write/new");
    await screen.findByLabelText("Your story");
    type("Title", "Night trams");
    h.left.mockImplementation(() => expect(articleDrafts(me)[0].title).toBe("Night trams"));
    fireEvent.click(screen.getByRole("link", { name: "Back" }));
    await screen.findByRole("heading", { name: "Your drafts" });
    expect(h.left).toHaveBeenCalledWith(me);
  });

  it("asks nothing of an outside signer until its owner presses", async () => {
    keep();
    h.sync = { state: "off", long: [] };
    h.outside = true;
    open("/write/one");
    await cloud(/Only in this browser/);
    expect(await screen.findByText(/Your signer may ask you/)).toBeTruthy();
    expect(h.syncNow).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sync my drafts" }));
    expect(h.syncNow).toHaveBeenCalledWith(me, { asked: true });
  });

  it("says it is safe here where the relays don't answer, and tries again", async () => {
    keep();
    h.sync = { state: "waiting", long: [] };
    open("/write/one");
    await cloud(/Not synced yet/);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(h.syncNow).toHaveBeenCalled();
  });

  it("says which is too long to go", async () => {
    keep();
    h.sync = { state: "synced", long: ["one"] };
    open("/write/one");
    expect(await screen.findByRole("button", { name: /Too long to sync/ })).toBeTruthy();
  });

  it("looks for them before opening an empty one, on a device that never had any", async () => {
    h.sync = { state: "syncing", long: [] };
    const page = open("/write");
    expect(screen.getByText(/Looking for your drafts/)).toBeTruthy();
    expect(screen.queryByLabelText("Title")).toBeNull();
    page.unmount();
    keepSyncRow(me, { met: 1 });
    open("/write");
    expect(await screen.findByLabelText("Title")).toBeTruthy();
  });

  it("tells another device's version from the one it was kept beside, and what discarding does", async () => {
    keep();
    keepArticle(me, { ...newArticle("two"), title: "Night trams", body: "Other words.", copy: true });
    keepSyncRow(me, { drafts: { two: { event: "e", at: 1, words: "w" } } });
    open("/write");
    expect(screen.getByText(/From your other device/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Discard Night trams" })[0]);
    expect(await screen.findByText(/goes from all your devices/)).toBeTruthy();
  });
});
