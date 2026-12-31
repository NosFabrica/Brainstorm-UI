// @vitest-environment jsdom
/** Photos, videos and audio on the Create page: added to a post, or made into one of their own. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { AssistantContext, type Assistant } from "@/hooks/useAssistant";
import { newArticle } from "@/lib/articles/article";
import { articleDrafts, keepArticle } from "@/lib/articles/drafts";
import { keepPostDraft, postDraft, postDrafts, type PostDraft } from "@/lib/postDrafts";
import type { PostFile } from "@/lib/postFiles";

const h = vi.hoisted(() => ({
  note: vi.fn(),
  thread: vi.fn(),
  make: vi.fn(),
  stills: vi.fn(async (): Promise<Blob[]> => []),
  send: vi.fn(),
  remove: vi.fn(async () => true),
  onScreen: vi.fn(),
  flags: { photos: true, chatThreads: true, articles: true },
  recent: {} as Record<string, object[]>,
}));
const me = "a".repeat(64);
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), displayName: "Reader" }),
}));
vi.mock("@/accounts/signing", async (real) => ({
  ...(await real<object>()),
  activeAccount: () => ({ pubkey: "a".repeat(64) }),
}));
vi.mock("@/services/draftSync", () => ({
  useDraftSync: () => ({ state: "synced", long: [] }),
  sendOnLeaving: () => {},
  beforeMeeting: () => () => {},
  asksOutside: () => false,
}));
vi.mock("@/config/featureFlags", async (real) => ({ ...(await real<object>()), FEATURES: h.flags }));
vi.mock("@/hooks/useRecentByKinds", () => ({
  useRecentByKinds: (who: string | null, kinds: number[]) => ({
    events: (who && h.recent[kinds.join()]) || [],
    loading: false,
    settled: true,
  }),
}));
vi.mock("@/services/postFiles", () => ({ makeFile: h.make, stillsOf: h.stills }));
vi.mock("@/services/fileServer", () => ({
  leaveToSend: async (files: File[]) => ({ leave: "yes", hashes: files.map((f) => `#${f.name}`) }),
  sendFile: h.send,
  deleteFiles: h.remove,
}));
vi.mock("@/services/notes", () => ({ publishNote: h.note, publishThread: h.thread, publishArticle: vi.fn() }));
vi.mock("@/components/messages/usePeopleSearch", () => ({
  usePeopleSearch: () => ({ people: [] }),
  personLabel: () => "",
}));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@/components/write/StoryEditor", () => ({
  default: ({ story, onChange }: { story: string; onChange: (s: string) => void }) => (
    <textarea aria-label="Your story" value={story} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import CreatePage from "./CreatePage";

let at: ReturnType<typeof memoryLocation>;
const open = (path: string) => {
  at = memoryLocation({ path, record: true });
  return render(
    <AssistantContext.Provider value={{ open: vi.fn(), setOnScreen: h.onScreen } as unknown as Assistant}>
      <Router hook={at.hook}>
        <CreatePage />
      </Router>
    </AssistantContext.Provider>,
  );
};
const here = () => at.history![at.history!.length - 1];
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const picker = () => screen.getAllByRole("group", { name: "What you're making" })[0];
const turn = (name: string) => fireEvent.click(within(picker()).getByRole("button", { name }));
const kind = () => picker().querySelector("[aria-pressed=true]")?.textContent;
const pick = (...files: File[]) => fireEvent.change(screen.getByTestId("create-files"), { target: { files } });
const pic = (name: string) => new File([name], name, { type: "image/jpeg" });
const film = new File(["f"], "film.mp4", { type: "video/mp4" });
const file = (name: string, more: Partial<PostFile> = {}): PostFile => ({
  kind: "photo",
  url: `https://files.test/${name}`,
  type: "image/jpeg",
  hash: `#${name}`,
  alt: "",
  ...more,
});
const clip = (name: string) => file(name, { kind: "video", type: "video/mp4", secs: 48 });
const draft = (more: Partial<PostDraft>) => keepPostDraft(me, { id: "one", text: "", people: [], ...more });
const kept = () => postDraft(me, "one");
const sent = { id: "e".repeat(64), pubkey: me, kind: 1, tags: [], content: "", created_at: 1, sig: "" };

beforeEach(() => {
  localStorage.clear();
  h.flags.photos = true;
  h.recent = {};
  h.note.mockReset().mockResolvedValue(sent);
  h.thread.mockReset().mockResolvedValue([sent]);
  h.make.mockReset().mockImplementation(async (f: File, k: string) => ({ kind: k, blob: f, type: f.type }));
  h.send.mockReset().mockImplementation(async (f: File) => `https://files.test/${f.name}`);
  h.stills.mockReset().mockResolvedValue([]);
  h.remove.mockClear();
  h.onScreen.mockClear();
  URL.createObjectURL = (blob) => `blob:${(blob as File).name}`;
  URL.revokeObjectURL = () => {};
});
afterEach(cleanup);

it("has none of it while photos are switched off", () => {
  h.flags.photos = false;
  open("/create");
  expect(within(picker()).getAllByRole("button")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Photo" })).toBeNull();
  expect(screen.queryByTestId("create-files")).toBeNull();
  expect(screen.queryByText(/file's address/)).toBeNull();
});

describe("files on a post", () => {
  it("are sent as they are added, wait with the draft, and go out with its words", async () => {
    open("/create");
    pick(pic("tram"), pic("stop"));
    expect(button("Publish").disabled).toBe(true);
    expect(screen.getByText("Adding 2 photos…")).toBeTruthy();
    await waitFor(() => expect(postDrafts(me)[0]?.files).toHaveLength(2));
    expect(here()).toBe(`/create/${postDrafts(me)[0].id}`);
    expect(screen.getByText(/Anyone with a file's address can open it, even before you publish/)).toBeTruthy();
    // Nothing need be said with them.
    expect(button("Publish").disabled).toBe(false);
    type("Your post", "Last one home.");
    press("Publish");
    await waitFor(() => expect(h.note).toHaveBeenCalled());
    expect(h.note).toHaveBeenCalledWith({ text: "Last one home.", people: [], files: [file("tram"), file("stop")] });
    await waitFor(() => expect(postDrafts(me)).toEqual([]));
    expect(h.remove).not.toHaveBeenCalled();
  });

  it("are taken out one by one, and the server is asked to delete them", async () => {
    draft({ text: "Trams", files: [file("tram"), file("stop")] });
    open("/create/one");
    fireEvent.click(screen.getAllByRole("button", { name: "Remove this photo" })[0]);
    await waitFor(() => expect(kept()?.files).toEqual([file("stop")]));
    expect(h.remove).toHaveBeenCalledWith(["#tram"]);
  });

  it("are described, and one that can't be added says why and can be tried again", async () => {
    draft({ text: "Trams", files: [file("tram")] });
    open("/create/one");
    press("Describe");
    type("Description", "A yellow tram at night");
    press("Save");
    await waitFor(() => expect(kept()?.files?.[0].alt).toBe("A yellow tram at night"));
    expect(button("Described")).toBeTruthy();
    h.make.mockRejectedValueOnce(new Error("This browser can't open that photo."));
    pick(pic("bad"));
    expect((await screen.findByRole("alert")).textContent).toContain("This browser can't open that photo.");
    // It would go out without it, unnoticed.
    expect(button("Publish").disabled).toBe(true);
    press("Try again");
    await waitFor(() => expect(kept()?.files).toHaveLength(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("belong to the first of a thread, and stay as they are once that is out", async () => {
    draft({ text: "", then: ["And then."], files: [file("tram")] });
    open("/create/one");
    press("Publish all 2");
    await waitFor(() => expect(h.thread).toHaveBeenCalled());
    expect(h.thread.mock.calls[0][0]).toEqual({ text: "", then: ["And then."], people: [], files: [file("tram")] });
    cleanup();
    draft({ text: "", then: ["And then."], files: [file("tram")], sent: { out: [sent] } });
    open("/create/one");
    expect(screen.queryByRole("button", { name: "Remove this photo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Photo" })).toBeNull();
  });

  it("can be dropped or pasted in", async () => {
    draft({ text: "Trams" });
    open("/create/one");
    fireEvent.drop(screen.getByLabelText("Your post"), { dataTransfer: { files: [pic("dropped")], types: ["Files"] } });
    await waitFor(() => expect(kept()?.files).toHaveLength(1));
    fireEvent.paste(screen.getByLabelText("Your post"), {
      clipboardData: { files: [pic("pasted")], types: ["Files"] },
    });
    await waitFor(() => expect(kept()?.files).toHaveLength(2));
    // Words copied from elsewhere may come with a picture of them.
    fireEvent.paste(screen.getByLabelText("Your post"), {
      clipboardData: { files: [pic("words")], types: ["text/plain", "Files"] },
    });
    expect(screen.queryByText(/Adding/)).toBeNull();
  });

  it("keep what is typed while they are on their way", async () => {
    let made: (v: object) => void = () => {};
    h.make.mockReturnValue(new Promise((done) => (made = done)));
    open("/create");
    pick(pic("tram"));
    type("Your post", "Typed since");
    made({ kind: "photo", blob: pic("tram"), type: "image/jpeg" });
    await waitFor(() => expect(postDrafts(me)[0].files).toHaveLength(1));
    expect(postDrafts(me)[0].text).toBe("Typed since");
    expect((screen.getByLabelText("Your post") as HTMLTextAreaElement).value).toBe("Typed since");
  });
});

describe("a photo set", () => {
  it("needs photos and a title, and is looked over before it goes out", async () => {
    open("/create");
    type("Your post", "One roll.");
    turn("Photos");
    expect((screen.getByLabelText("Your words") as HTMLTextAreaElement).value).toBe("One roll.");
    expect(button("Publish").disabled).toBe(true);
    pick(pic("tram"), pic("stop"));
    await waitFor(() => expect(postDrafts(me)[0]?.files).toHaveLength(2));
    expect(button("Publish").disabled).toBe(true);
    type("Title", "A night with the 28");
    press("Publish");
    expect(h.note).not.toHaveBeenCalled();
    const look = within(await screen.findByRole("dialog"));
    expect(look.getByText(/2 photos have no description/)).toBeTruthy();
    fireEvent.change(look.getByLabelText("Topics"), { target: { value: "Trams, night" } });
    fireEvent.click(look.getByRole("button", { name: "Publish now" }));
    await waitFor(() => expect(h.note).toHaveBeenCalled());
    expect(h.note).toHaveBeenCalledWith({
      text: "One roll.",
      people: [],
      as: "photos",
      title: "A night with the 28",
      topics: ["trams", "night"],
      files: [file("tram"), file("stop")],
    });
  });

  it("starts with its cover, which can be another of them", async () => {
    draft({ as: "photos", title: "A night", files: [file("tram"), file("stop")] });
    open("/create/one");
    expect(kind()).toBe("Photos");
    fireEvent.click(screen.getAllByRole("button", { name: "Describe" })[1]);
    press("Make it the cover");
    await waitFor(() => expect(kept()?.files?.map((f) => f.hash)).toEqual(["#stop", "#tram"]));
  });

  it("is made of a post's photos in one press, and turned back", async () => {
    draft({ text: "Trams", files: [file("tram"), file("stop")] });
    open("/create/one");
    press("Make it a photo set instead");
    expect(kind()).toBe("Photos");
    expect(kept()).toMatchObject({ as: "photos", text: "Trams" });
    turn("Post");
    expect(kept()?.as).toBeUndefined();
    expect(kept()?.files).toHaveLength(2);
  });

  it("says where a video goes instead, and how many photos are the most", async () => {
    draft({ as: "photos", title: "A", files: Array.from({ length: 9 }, (_, i) => file(`p${i}`)) });
    open("/create/one");
    pick(film);
    expect(screen.getByRole("alert").textContent).toContain("That's a video. Pick Video at the top to add it.");
    pick(pic("tenth"), pic("eleventh"));
    expect(screen.getByRole("alert").textContent).toContain("That's the most a post can have: 10 photos.");
    await waitFor(() => expect(kept()?.files).toHaveLength(10));
  });

  it("stays what it was made while its first photo was on its way", async () => {
    let made: (v: object) => void = () => {};
    h.make.mockReturnValue(new Promise((done) => (made = done)));
    open("/create");
    pick(pic("tram"));
    turn("Photos");
    made({ kind: "photo", blob: pic("tram"), type: "image/jpeg" });
    await waitFor(() => expect(postDrafts(me)[0]).toMatchObject({ as: "photos" }));
    expect(kind()).toBe("Photos");
  });
});

describe("a video", () => {
  it("is one at a time, says its location is gone, and takes another of its stills for a cover", async () => {
    h.stills.mockResolvedValue([pic("first"), pic("second")]);
    draft({
      as: "video",
      title: "12:52",
      files: [{ ...clip("old"), cover: { url: "https://files.test/c", hash: "#c" } }],
    });
    open("/create/one");
    expect(screen.getByText("Location removed")).toBeTruthy();
    fireEvent.click((await screen.findAllByRole("button", { name: /^Cover \d/ }))[1]);
    await waitFor(() =>
      expect(kept()?.files?.[0].cover).toEqual({ url: "https://files.test/second", hash: "#second" }),
    );
    expect(h.remove).toHaveBeenCalledWith(["#c"]);
    pick(film);
    await waitFor(() => expect(kept()?.files?.map((f) => f.hash)).toEqual(["#film.mp4"]));
    expect(h.remove).toHaveBeenLastCalledWith(["#old", "#second"]);
  });

  it("waits, said to, where it is made something that can't have it, and isn't sent with that", async () => {
    draft({ text: "Trams", files: [file("tram"), clip("film")] });
    open("/create/one");
    turn("Photos");
    expect(screen.getByText("Your video isn't part of this. It's still here if you switch back.")).toBeTruthy();
    type("Title", "Trams");
    press("Publish");
    fireEvent.click(await screen.findByRole("button", { name: "Publish now" }));
    await waitFor(() => expect(h.note.mock.calls[0]?.[0].files).toEqual([file("tram")]));
    // It went with nothing, so it is let go of.
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith(["#film"]));
  });
});

describe("audio", () => {
  it("goes out as a post in one press, with words or without", async () => {
    draft({ as: "audio", files: [file("sound", { kind: "audio", type: "audio/mp4", secs: 42 })] });
    open("/create/one");
    expect(kind()).toBe("Audio");
    press("Publish");
    await waitFor(() => expect(h.note.mock.calls[0]?.[0]).toMatchObject({ as: "audio", text: "" }));
  });
});

describe("turned into something else", () => {
  it("a thread stays in the drafts as it was, its files with it, beside the photo set begun from it", () => {
    draft({ text: "One", then: ["Two"], files: [file("tram")] });
    open("/create/one");
    turn("Photos");
    expect(kind()).toBe("Photos");
    expect((screen.getByLabelText("Your words") as HTMLTextAreaElement).value).toBe("One\n\nTwo");
    expect(screen.getByText("Your post is still in your drafts, as it was.")).toBeTruthy();
    expect(kept()).toMatchObject({ then: ["Two"], files: [file("tram")] });
  });

  it("an article takes a photo set's title and words, and gives its own back", async () => {
    draft({ as: "photos", title: "A night", text: "One roll.", files: [file("tram")] });
    open("/create/one");
    turn("Article");
    expect((await screen.findByLabelText<HTMLTextAreaElement>("Your story")).value).toBe("One roll.");
    expect((screen.getByLabelText("Title") as HTMLTextAreaElement).value).toBe("A night");
    expect(screen.getByText("Your photo set is still in your drafts, as it was.")).toBeTruthy();
    cleanup();
    keepArticle(me, { ...newArticle("two"), title: "Trams", body: "Why?" });
    open("/create/two");
    await screen.findByLabelText("Your story");
    turn("Video");
    expect((screen.getByLabelText("Title") as HTMLTextAreaElement).value).toBe("Trams");
    expect((screen.getByLabelText("Your words") as HTMLTextAreaElement).value).toBe("Why?");
    expect(articleDrafts(me)).toHaveLength(1);
  });
});

describe("in the lists", () => {
  it("each draft says what it is, and shows it; discarded, its files are asked to be deleted", async () => {
    draft({ as: "photos", title: "A night", files: [file("boat"), file("stop")] });
    keepPostDraft(me, { id: "two", text: "", people: [], as: "audio", files: [file("s", { kind: "audio" })] });
    const page = open("/create/drafts");
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toMatch(/^Audio.*Audio · /);
    expect(rows[1].textContent).toMatch(/^A night.*2 photos · /);
    expect(page.container.querySelector("li img")?.getAttribute("src")).toBe("https://files.test/boat");
    press("Discard A night");
    const ask = within(await screen.findByRole("alertdialog"));
    expect(ask.getByText(/We'll also ask the file server to delete its files\./)).toBeTruthy();
    fireEvent.click(ask.getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith(["#boat", "#stop"]));
  });

  it("never asks for one that went out to be deleted, whatever else has it", async () => {
    draft({ text: "Trams", files: [file("tram")] });
    open("/create/one");
    press("Publish");
    await waitFor(() => expect(postDrafts(me)).toEqual([]));
    cleanup();
    keepPostDraft(me, { id: "twin", text: "Trams", people: [], files: [file("tram")] });
    open("/create/twin");
    press("Remove this photo");
    await waitFor(() => expect(postDraft(me, "twin")?.files).toEqual([]));
    expect(h.remove).not.toHaveBeenCalled();
  });

  it("photo sets and videos are among what they published", () => {
    const made = (k: number, title: string) => ({
      ...sent,
      id: String(k).repeat(32),
      kind: k,
      tags: [["title", title]],
    });
    h.recent = { "20,21,22": [made(20, "A night"), made(22, "12:52")] };
    open("/create/published");
    expect(screen.getAllByRole("listitem").map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^A nightPhotos · /),
      expect.stringMatching(/^12:52Video · /),
    ]);
  });
});

it("tells the chat what is being made, and that it is one text", () => {
  draft({ as: "photos", title: "A night", text: "One roll.", files: [file("tram")] });
  open("/create/one");
  expect(h.onScreen).toHaveBeenLastCalledWith({ kind: "draft", id: "one", begun: true, posts: 1, as: "photos" });
});
