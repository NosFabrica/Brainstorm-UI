/** Answering or quoting a post where it is read (AnswerRow, AnswerIcons, AnswerPlace): written, published and taken back there. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { nip19, type NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import type { PostWords } from "@/lib/postTemplate";

const ME = "b".repeat(64);
const h = vi.hoisted(() => ({
  me: null as null | { pubkey: string; displayName: string },
  narrow: false,
  unverified: [] as string[],
  publish: vi.fn<(post: unknown) => Promise<unknown>>(),
  thread: vi.fn<(post: unknown, sent: unknown, step: (now: object) => void) => Promise<unknown>>(),
  remove: vi.fn<(...posts: unknown[]) => Promise<void>>(),
  people: [] as { pubkey: string; npub: string; name: string }[],
  assistant: null as null | { open: ReturnType<typeof vi.fn>; help: ReturnType<typeof vi.fn> },
  features: { chatReplies: true, chatComments: true, chatQuotes: true, chatThreads: true, reposts: false },
  repost: vi.fn<(post: unknown) => Promise<unknown>>(),
  reposted: [] as unknown[],
  answers: vi.fn<(id: string, address?: string) => Promise<unknown[]>>(),
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => h.me }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => h.narrow }));
vi.mock("@/hooks/useLiveProfile", () => ({
  useLiveProfiles: (pubkeys: string[]) =>
    new Map(
      pubkeys.flatMap((pk) =>
        h.people.some((p) => p.pubkey === pk) ? [[pk, h.people.find((p) => p.pubkey === pk)!]] : [],
      ),
    ),
  useLiveProfile: () => undefined,
}));
vi.mock("@/services/notes", () => ({
  publishNote: h.publish,
  publishThread: h.thread,
  deletePost: h.remove,
  publishRepost: h.repost,
}));
vi.mock("@/services/replyCounts", () => ({ askAnswersTo: h.answers }));
vi.mock("@/hooks/useCommenterScores", () => ({
  useCommenterScores: () => ({
    scoreOf: (pk: string) => (h.unverified.includes(pk) ? null : 0.5),
    standing: (pk: string) => (h.unverified.includes(pk) ? "below" : "passes"),
  }),
}));
vi.mock("@/hooks/useMyRepost", () => ({ useMyRepost: () => h.reposted[0] ?? null }));
vi.mock("@/hooks/useAssistant", () => ({ useAssistant: () => h.assistant }));
vi.mock("@/components/messages/usePeopleSearch", async (original) => ({
  ...(await original<typeof import("@/components/messages/usePeopleSearch")>()),
  usePeopleSearch: (query: string) => ({
    people: query ? h.people.filter((p) => p.name.toLowerCase().startsWith(query.toLowerCase())) : [],
    searching: false,
  }),
}));
vi.mock("@/components/share/EmbeddedNoteCard", () => ({
  EmbeddedNoteCard: (card: { event: { content: string }; profiles?: Map<string, { name?: string }> }) => (
    <div>
      {card.event.content} {[...(card.profiles?.values() ?? [])].map((p) => `names ${p.name}`)}
    </div>
  ),
}));
vi.mock("@/config/featureFlags", async (original) => ({
  ...(await original<typeof import("@/config/featureFlags")>()),
  FEATURES: h.features,
}));

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { AnswerIcons, AnswerOnCard, AnswerPlace, AnswerRow } from "./Answer";
import { closeAnswer, forgetSaid, openAnswer } from "@/lib/answerBox";
import { answerDrafts } from "@/lib/answerDrafts";

const event = (kind = 1, more: Partial<NostrEvent> = {}): NostrEvent => ({
  id: "e".repeat(64),
  pubkey: "a".repeat(64),
  kind,
  created_at: 1,
  content: "gm",
  tags: [],
  sig: "s",
  ...more,
});
const signed = (content: string, more: Partial<NostrEvent> = {}) =>
  event(1, { id: "f".repeat(64), pubkey: ME, content, ...more });
const box = () => screen.getByRole("textbox");
const row = (on = event(), none = false) => renderWithProviders(<AnswerRow event={on} author="Ana" none={none} />);
/** Presses what opens the box, which is fetched the first time it is wanted. */
const start = async (button: HTMLElement) => {
  await userEvent.click(button);
  await screen.findByRole("textbox");
};
const publish = () => userEvent.click(screen.getByRole("button", { name: "Publish" }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/e/note1x");
  h.me = { pubkey: ME, displayName: "Reader" };
  h.narrow = false;
  h.unverified = [];
  h.people = [];
  h.assistant = null;
  h.publish.mockReset().mockImplementation(async (post) => signed((post as PostWords).text));
  h.thread.mockReset();
  h.remove.mockReset().mockResolvedValue(undefined);
  h.answers.mockReset().mockResolvedValue([]);
  Object.assign(h.features, {
    chatReplies: true,
    chatComments: true,
    chatQuotes: true,
    chatThreads: true,
    reposts: false,
  });
  h.reposted = [];
  h.repost.mockReset().mockResolvedValue(signed("", { kind: 6, id: "6".repeat(64) }));
  act(() => {
    closeAnswer();
    forgetSaid();
  });
});

// The box is fetched when it is wanted, which on a busy machine can take longer than a test waits.
beforeAll(
  async () =>
    void (await Promise.all([
      import("@/components/share/answer/AnswerOpen"),
      import("@/components/share/answer/CardAnswers"),
    ])),
);

describe("answering where it is read", () => {
  it("publishes what is typed as an answer to the post, and shows it there", async () => {
    const post = event();
    row(post);
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    expect(box()).toHaveFocus();
    await userEvent.type(box(), "Well said");
    await publish();
    expect(h.publish).toHaveBeenCalledWith({ text: "Well said", answers: { event: post, author: "Ana" }, people: [] });
    expect(await screen.findByTestId("answer-said")).toHaveTextContent("Well said");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(answerDrafts(ME)).toEqual([]);
  });

  it("shows who it names by name, as soon as it is published", async () => {
    const pubkey = "c".repeat(64);
    h.people = [{ pubkey, name: "Maria" }] as typeof h.people;
    h.publish.mockResolvedValue(signed(`Ask nostr:${nip19.npubEncode(pubkey)}`));
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "Ask her");
    await publish();
    expect(await screen.findByTestId("answer-said")).toHaveTextContent("names Maria");
  });

  it("invites the first answer, named for what it answers", () => {
    const { unmount } = row(event(), true);
    expect(screen.getByRole("button", { name: "Be the first to reply" })).toBeInTheDocument();
    unmount();
    row(event(30023, { tags: [["d", "x"]] }), true);
    expect(screen.getByRole("button", { name: "Be the first to comment" })).toBeInTheDocument();
  });

  it("quotes it, with the quoted post under the words, and links to the new post", async () => {
    const post = event();
    row(post);
    await start(screen.getByRole("button", { name: "Quote" }));
    expect(screen.getByTestId("answer-on")).toHaveTextContent("gm");
    await userEvent.type(box(), "Read this");
    await publish();
    expect(h.publish).toHaveBeenCalledWith({ text: "Read this", quotes: { event: post, author: "Ana" }, people: [] });
    const said = await screen.findByTestId("answer-said");
    expect(said).toHaveTextContent("Quoted");
    expect(within(said).getByRole("link", { name: "See it" })).toHaveAttribute("href", expect.stringContaining("/e/"));
  });

  it("publishes on Cmd or Ctrl and Enter, and Enter alone is a new line", async () => {
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "one{Enter}two");
    expect(h.publish).not.toHaveBeenCalled();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    expect(h.publish).toHaveBeenCalledWith(expect.objectContaining({ text: "one\ntwo" }));
  });

  it("won't publish nothing", async () => {
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "   ");
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
  });

  it("keeps the words where publishing fails, to try again", async () => {
    h.publish.mockRejectedValueOnce(new Error("No relay took the post."));
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "Well said");
    await publish();
    expect(await screen.findByRole("alert")).toHaveTextContent("Your draft is still here");
    expect(box()).toHaveValue("Well said");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("answer-said")).toBeInTheDocument();
    expect(h.publish).toHaveBeenCalledTimes(2);
  });

  it("closed, keeps the words, and says so where it opens", async () => {
    const { unmount } = row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "Half a thought");
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("textbox")).toBeNull();
    unmount();
    row();
    await userEvent.click(screen.getByRole("button", { name: /Half a thought/ }));
    expect(box()).toHaveValue("Half a thought");
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.getByRole("button", { name: "Write a reply…" })).toBeInTheDocument();
    expect(answerDrafts(ME)).toEqual([]);
  });

  it("asks before deleting what was published", async () => {
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "Oops");
    await publish();
    await userEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(h.remove).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete it" }));
    expect(h.remove).toHaveBeenCalledWith(expect.objectContaining({ content: "Oops" }));
    expect(await screen.findByText(/Relays were asked to delete/)).toBeInTheDocument();
  });

  it("opens one box at a time", async () => {
    const other = event(1, { id: "d".repeat(64), content: "other" });
    renderWithProviders(
      <>
        <AnswerIcons event={event()} author="Ana" />
        <AnswerPlace event={event()} author="Ana" />
        <AnswerIcons event={other} author="Rui" />
        <AnswerPlace event={other} author="Rui" />
      </>,
    );
    await start(screen.getByRole("button", { name: "Reply to Ana" }));
    expect(screen.getByText("Replying to Ana")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Reply to Rui" }));
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByText("Replying to Rui")).toBeInTheDocument();
  });

  it("on a phone, comes up from the bottom with the post above it", async () => {
    h.narrow = true;
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByTestId("answer-on")).toHaveTextContent("gm");
    expect(within(sheet).getByRole("textbox")).toBeInTheDocument();
  });

  it("tags someone picked by typing @", async () => {
    h.people = [{ pubkey: "c".repeat(64), npub: "npub1c", name: "Maria Lopes" }];
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "ask @mar");
    await userEvent.click(await screen.findByRole("option", { name: /Maria Lopes/ }));
    expect(box()).toHaveValue("ask @Maria Lopes ");
    await publish();
    expect(h.publish).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "ask @Maria Lopes",
        people: [{ name: "Maria Lopes", pubkey: "c".repeat(64), called: "Maria Lopes", choices: [] }],
      }),
    );
  });

  it("picks from the names by keyboard without publishing or a new line", async () => {
    h.people = [
      { pubkey: "c".repeat(64), npub: "npub1c", name: "Maria Lopes" },
      { pubkey: "d".repeat(64), npub: "npub1d", name: "Marta" },
    ];
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "@mar{ArrowDown}{Enter}");
    expect(box()).toHaveValue("@Marta ");
  });
});

describe("help with the words", () => {
  const open = async () => {
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
  };
  const help = async (what: string) => {
    await userEvent.click(screen.getByRole("button", { name: "Help me write" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: what }));
  };
  beforeEach(() => void (h.assistant = { open: vi.fn(), help: vi.fn(async () => ({ text: "Well said, Ana." })) }));

  it("isn't offered to a reader with no assistant", async () => {
    h.assistant = null;
    await open();
    expect(screen.queryByRole("button", { name: "Help me write" })).toBeNull();
  });

  it("writes in the box, publishes nothing, and can be undone", async () => {
    await open();
    await userEvent.type(box(), "good");
    await help("Make it clearer");
    expect(h.assistant!.help).toHaveBeenCalledWith(
      { how: "clearer", as: "reply", text: "good", on: { event: event(), author: "Ana" } },
      expect.any(AbortSignal),
    );
    await waitFor(() => expect(box()).toHaveValue("Well said, Ana."));
    expect(h.publish).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(box()).toHaveValue("good");
  });

  it("says so where there was nothing to change, with nothing to undo, until they write on", async () => {
    h.assistant!.help.mockResolvedValue({ same: true });
    await open();
    await userEvent.type(box(), "good");
    await help("Make it clearer");
    expect(await screen.findByRole("status")).toHaveTextContent("already reads clearly");
    expect(box()).toHaveValue("good");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    await userEvent.type(box(), "!");
    expect(screen.queryByText(/already reads clearly/)).toBeNull();
  });

  it("offers changes to words there are, and none to write from nothing", async () => {
    await open();
    await userEvent.type(box(), "good");
    await userEvent.click(screen.getByRole("button", { name: "Help me write" }));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual([
      "Other ideas",
      "Write it from my notes",
      "More like me",
      "Make it shorter",
      "Make it clearer",
      "Fix spelling",
      "Continue in chat",
    ]);
  });

  describe("before a word is written", () => {
    const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
    const IDEAS = ["Ha, good to hear!", "See you Tuesday?", "Bring a friend"];
    beforeEach(() => void h.assistant!.help.mockResolvedValue({ ideas: IDEAS, voiced: true }));

    it("gives a few to pick from; one picked is in the box to change, and nothing is published", async () => {
      await open();
      await press("Help me write");
      const ideas = await screen.findByRole("group", { name: "Ideas for your reply" });
      expect(
        within(ideas)
          .getAllByTestId("answer-idea")
          .map((i) => i.textContent),
      ).toEqual(IDEAS);
      expect(ideas).toHaveTextContent("how you write");
      await press("See you Tuesday?");
      expect(box()).toHaveValue("See you Tuesday?");
      expect(box()).toHaveFocus();
      expect(screen.queryByTestId("answer-idea")).toBeNull();
      expect(h.publish).not.toHaveBeenCalled();
      expect(answerDrafts(ME)[0].text).toBe("See you Tuesday?");
    });

    it("undone, one picked gives way to the ideas again", async () => {
      await open();
      await press("Help me write");
      await userEvent.click(await screen.findByRole("button", { name: IDEAS[0] }));
      await press("Undo");
      expect(box()).toHaveValue("");
      expect(screen.getAllByTestId("answer-idea")).toHaveLength(3);
    });

    it("asked for more, says which were seen", async () => {
      await open();
      await press("Help me write");
      await screen.findAllByTestId("answer-idea");
      h.assistant!.help.mockResolvedValue({ ideas: ["Same time?"], voiced: true });
      await press("More ideas");
      expect(await screen.findByRole("button", { name: "Same time?" })).toBeInTheDocument();
      expect(h.assistant!.help).toHaveBeenLastCalledWith(
        expect.objectContaining({ how: "ideas", seen: IDEAS }),
        expect.any(AbortSignal),
      );
      expect(screen.queryByRole("button", { name: IDEAS[0] })).toBeNull();
    });

    it("steps aside for what they type themselves", async () => {
      await open();
      await press("Help me write");
      await screen.findAllByTestId("answer-idea");
      await userEvent.type(box(), "Mine");
      expect(screen.queryByTestId("answer-idea")).toBeNull();
    });

    it("doesn't claim to know how they write where it doesn't", async () => {
      h.assistant!.help.mockResolvedValue({ ideas: IDEAS, voiced: false });
      await open();
      await press("Help me write");
      expect(await screen.findByRole("group", { name: "Ideas for your reply" })).not.toHaveTextContent("how you write");
    });

    it("goes on in the chat from there", async () => {
      await open();
      await press("Help me write");
      await userEvent.click(await screen.findByRole("button", { name: "Continue in chat" }));
      await waitFor(() => expect(h.assistant!.open).toHaveBeenCalled());
      expect(screen.queryByRole("textbox")).toBeNull();
    });
  });

  describe("other ideas than the words there are", () => {
    const IDEAS = ["Ha, good to hear!", "See you Tuesday?"];
    const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));
    const askedOver = async (words: string) => {
      h.assistant!.help.mockResolvedValue({ ideas: IDEAS, voiced: true });
      await open();
      await userEvent.type(box(), words);
      await help("Other ideas");
      await screen.findByRole("group", { name: "Ideas for your reply" });
    };

    it("are shown with the words still there; one picked takes their place, and Undo brings them back", async () => {
      await askedOver("What convinced you?");
      expect(h.assistant!.help).toHaveBeenCalledWith(
        expect.objectContaining({ how: "ideas", text: "What convinced you?" }),
        expect.any(AbortSignal),
      );
      expect(box()).toHaveValue("What convinced you?");
      await press("See you Tuesday?");
      expect(box()).toHaveValue("See you Tuesday?");
      expect(screen.queryByTestId("answer-idea")).toBeNull();
      await press("Undo");
      expect(box()).toHaveValue("What convinced you?");
      expect(screen.getAllByTestId("answer-idea")).toHaveLength(2);
      expect(h.publish).not.toHaveBeenCalled();
    });

    it("can be asked for again, or turned down for the words there are", async () => {
      await askedOver("What convinced you?");
      h.assistant!.help.mockResolvedValue({ ideas: ["Same time?"], voiced: true });
      await press("More ideas");
      expect(await screen.findByRole("button", { name: "Same time?" })).toBeInTheDocument();
      await press("Keep mine");
      expect(screen.queryByTestId("answer-idea")).toBeNull();
      expect(box()).toHaveValue("What convinced you?");
      expect(screen.getByRole("button", { name: "Help me write" })).toBeInTheDocument();
    });
  });

  it("can be stopped, and the words stay as they were", async () => {
    let signal: AbortSignal | undefined;
    h.assistant!.help.mockImplementation((_: unknown, s: AbortSignal) => {
      signal = s;
      return new Promise((_, no) => s.addEventListener("abort", () => no(new DOMException("", "AbortError"))));
    });
    await open();
    await userEvent.type(box(), "good");
    await help("Fix spelling");
    expect(screen.getByRole("button", { name: "Publish" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(signal?.aborted).toBe(true);
    await waitFor(() => expect(box()).toBeEnabled());
    expect(box()).toHaveValue("good");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("with no AI model set up, says where to choose one; writing goes on without", async () => {
    h.assistant!.help.mockResolvedValue({ setup: true });
    await open();
    await userEvent.type(box(), "good");
    await help("Make it shorter");
    await userEvent.click(await screen.findByRole("button", { name: "Choose an AI model" }));
    expect(h.assistant!.open).toHaveBeenCalled();
    expect(answerDrafts(ME)[0].text).toBe("good");
  });

  it("goes on in the chat, with the post and the words so far", async () => {
    await open();
    await userEvent.type(box(), "good");
    await help("Continue in chat");
    await waitFor(() =>
      expect(h.assistant!.open).toHaveBeenCalledWith({
        text: "good",
        on: { as: "reply", post: { event: event(), author: "Ana" } },
      }),
    );
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("going on into a thread", () => {
  const out = ["1", "2", "3"].map((n) => signed(["One", "Two", "Three"][+n - 1], { id: n.repeat(64) }));
  const another = () => userEvent.click(screen.getByRole("button", { name: "Add another post" }));
  const writeThree = async () => {
    await start(screen.getByRole("button", { name: /Write a reply…|Your draft/ }));
    await userEvent.type(box(), "One");
    await another();
    await userEvent.type(screen.getByRole("textbox", { name: "Post 2" }), "Two");
    await another();
    await userEvent.type(screen.getByRole("textbox", { name: "Post 3" }), "Three");
  };
  const publishAll = () => userEvent.click(screen.getByRole("button", { name: "Publish all 3" }));
  const stopsAfterOne = () =>
    h.thread.mockImplementationOnce(async (_post, _sent, step) => {
      step({ out: [out[0]] });
      step({ out: [out[0]], signed: out[1] });
      throw new Error("No relay took the post.");
    });

  it("publishes each after the one before, shows them all there, and deletes them all", async () => {
    h.thread.mockResolvedValue(out);
    const post = event();
    row(post);
    await writeThree();
    await publishAll();
    expect(h.thread.mock.calls[0].slice(0, 2)).toEqual([
      { text: "One", then: ["Two", "Three"], answers: { event: post, author: "Ana" }, people: [] },
      undefined,
    ]);
    expect(h.publish).not.toHaveBeenCalled();
    const said = await screen.findByTestId("answer-said");
    expect(said).toHaveTextContent(/Your thread is published.*One.*Two.*Three/);
    expect(answerDrafts(ME)).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: "Delete all 3" }));
    expect(h.remove).toHaveBeenCalledWith(...out);
    expect(await screen.findByText(/Relays were asked to delete your thread/)).toBeInTheDocument();
  });

  it("is offered once there are words, to a post, where it is switched on", async () => {
    const { unmount } = row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    const offer = () => screen.queryByRole("button", { name: "Add another post" });
    expect(offer()).toBeNull();
    await userEvent.type(box(), "One");
    expect(offer()).not.toBeNull();
    unmount();
    act(closeAnswer);

    // A comment can't begin one: what follows it would not be posts.
    const article = row(event(30023, { id: "9".repeat(64), tags: [["d", "x"]] }));
    await start(screen.getByRole("button", { name: "Write a comment…" }));
    await userEvent.type(box(), "One");
    expect(offer()).toBeNull();
    article.unmount();
    act(closeAnswer);

    h.features.chatThreads = false;
    row(event(1, { id: "8".repeat(64) }));
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "One");
    expect(offer()).toBeNull();
  });

  it("lets go of one taken out or left empty: a single post is published as one", async () => {
    row();
    await writeThree();
    await userEvent.click(screen.getByRole("button", { name: "Take out post 2" }));
    expect(screen.getByRole("textbox", { name: "Post 2" })).toHaveValue("Three");
    await userEvent.clear(screen.getByRole("textbox", { name: "Post 2" }));
    await publish();
    expect(h.publish).toHaveBeenCalledWith(expect.objectContaining({ text: "One" }));
    expect(h.thread).not.toHaveBeenCalled();
  });

  it("is kept whole when closed", async () => {
    row();
    await writeThree();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: /Your draft: One/ }));
    expect(await screen.findByRole("textbox", { name: "Post 3" })).toHaveValue("Three");
  });

  it("stopped partway, says so, keeps what is out as it is, and goes on from there", async () => {
    stopsAfterOne();
    row();
    await writeThree();
    await publishAll();
    expect(await screen.findByText(/1 of 3 published/)).toBeInTheDocument();
    // Closed and opened again: it still knows.
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await start(screen.getByRole("button", { name: /Your draft/ }));
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    await userEvent.type(screen.getByRole("textbox", { name: "Post 3" }), "!");
    h.thread.mockResolvedValueOnce(out);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(h.thread.mock.calls[1].slice(0, 2)).toEqual([
      expect.objectContaining({ text: "One", then: ["Two", "Three!"] }),
      { out: [out[0]], signed: out[1] },
    ]);
    expect(await screen.findByTestId("answer-said")).toBeInTheDocument();
  });

  it("can be left where it stopped", async () => {
    stopsAfterOne();
    row();
    await writeThree();
    await publishAll();
    await userEvent.click(await screen.findByRole("button", { name: "Stop here" }));
    expect(screen.getByTestId("answer-said")).toHaveTextContent("One");
    expect(answerDrafts(ME)).toEqual([]);
  });

  it("closed while it goes out, can't be sent again from a box opened meanwhile", async () => {
    let finish = () => {};
    h.thread.mockImplementationOnce(async (_post, _sent, step) => {
      step({ out: [out[0]] });
      await new Promise<void>((done) => (finish = done));
      return out;
    });
    row();
    await writeThree();
    await publishAll();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    await userEvent.click(screen.getByRole("button", { name: /Your draft/ }));
    expect(await screen.findByRole("button", { name: /Publishing 2 of 3/ })).toBeDisabled();
    await act(async () => finish());
    expect(await screen.findByTestId("answer-said")).toBeInTheDocument();
    expect(h.thread).toHaveBeenCalledTimes(1);
  });

  it("names people in any of its posts", async () => {
    const pubkey = "c".repeat(64);
    h.people = [{ pubkey, npub: "npub1maria", name: "Maria" }];
    h.thread.mockResolvedValue(out);
    row();
    await start(screen.getByRole("button", { name: "Write a reply…" }));
    await userEvent.type(box(), "One");
    await another();
    await userEvent.type(screen.getByRole("textbox", { name: "Post 2" }), "Ask @mar{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Publish all 2" }));
    expect(h.thread.mock.calls[0][0]).toMatchObject({ then: ["Ask @Maria"], people: [{ name: "Maria", pubkey }] });
  });

  it("gets help with the post being written, and Undo is for that one", async () => {
    h.assistant = { open: vi.fn(), help: vi.fn().mockResolvedValue({ text: "2" }) };
    row();
    await writeThree();
    await userEvent.click(screen.getByRole("textbox", { name: "Post 2" }));
    await userEvent.click(screen.getByRole("button", { name: "Help me write" }));
    // Ideas are for what to answer: a later post goes on from one's own words.
    expect(screen.queryByRole("menuitem", { name: "Other ideas" })).toBeNull();
    await userEvent.click(screen.getByRole("menuitem", { name: "Make it shorter" }));
    expect(h.assistant.help.mock.calls[0][0]).toMatchObject({ how: "shorter", text: "Two" });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Post 2" })).toHaveValue("2"));
    expect(screen.getByRole("textbox", { name: "Post 3" })).toHaveValue("Three");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getByRole("textbox", { name: "Post 2" })).toHaveValue("Two");
  });
});

describe("signed out", () => {
  beforeEach(() => void (h.me = null));

  it("asks for sign-in, and opens the same box on the way back", async () => {
    const { unmount } = row();
    await userEvent.click(screen.getByRole("button", { name: "Quote" }));
    expect(window.location.pathname).toBe("/login");
    expect(new URLSearchParams(window.location.search).get("next")).toBe("/e/note1x");
    unmount();
    h.me = { pubkey: ME, displayName: "Reader" };
    window.history.replaceState(null, "", "/e/note1x");
    const { unmount: leave } = row();
    expect(await screen.findByText("Quoting Ana")).toBeInTheDocument();
    leave();
    await act(async () => {});
    row();
    await waitFor(() => expect(screen.queryByRole("textbox")).toBeNull());
  });
});

describe("on a card in a feed", () => {
  const opened = vi.fn();
  const cards = (...posts: NostrEvent[]) =>
    renderWithProviders(
      <>
        {posts.map((post, i) => (
          <div key={i} data-testid="card" onClick={opened}>
            <p>{post.content}</p>
            <AnswerOnCard event={post} author="Ana" />
          </div>
        ))}
      </>,
    );
  const reply = (i = 0) => within(screen.getAllByTestId("card")[i]).getByRole("button", { name: "Reply to Ana" });
  beforeEach(() => void opened.mockReset());

  it("opens the box in the card, says it is replied to, and never opens the card's page", async () => {
    cards(event());
    await start(reply());
    await userEvent.type(box(), "Well said");
    await userEvent.click(box());
    await publish();
    const said = await screen.findByTestId("answer-said");
    expect(said).toHaveTextContent("Replied");
    // The card is the post's: what was said to it is a press away, not drawn in it.
    expect(said).not.toHaveTextContent("Well said");
    expect(within(said).getByRole("link", { name: "See it" })).toHaveAttribute("href", expect.stringContaining("/e/"));
    await userEvent.click(within(said).getByRole("button", { name: "Delete" }));
    await userEvent.click(within(said).getByRole("button", { name: "Delete it" }));
    expect(await screen.findByTestId("answer-deleted")).toBeInTheDocument();
    expect(opened).not.toHaveBeenCalled();
  });

  it("on a phone, closing what came up from the bottom doesn't open the card's page", async () => {
    // jsdom has no pointer capture, which the sheet's drag asks for.
    HTMLElement.prototype.setPointerCapture ??= () => {};
    h.narrow = true;
    cards(event());
    await start(reply());
    await userEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(opened).not.toHaveBeenCalled();
  });

  it("on a phone, takes the cursor from the chat it was opened in", async () => {
    h.narrow = true;
    renderWithProviders(
      <Sheet open>
        <SheetContent aria-describedby={undefined}>
          <SheetTitle>Chat</SheetTitle>
          <AnswerOnCard event={event()} author="Ana" />
        </SheetContent>
      </Sheet>,
    );
    await start(screen.getByRole("button", { name: "Reply to Ana" }));
    await waitFor(() => expect(box()).toHaveFocus());
    await userEvent.keyboard("From the chat");
    expect(box()).toHaveValue("From the chat");
  });

  it("opens under the card pressed, where the same post is on the page twice", async () => {
    cards(event(), event());
    await start(reply(1));
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(within(screen.getAllByTestId("card")[1]).getByRole("textbox")).toBeInTheDocument();
  });

  it("opens under the first of them where no card was pressed: a draft from the tray", async () => {
    cards(event(), event());
    act(() => openAnswer("e".repeat(64), "reply"));
    expect(await within(screen.getAllByTestId("card")[0]).findByRole("textbox")).toBeInTheDocument();
    expect(screen.getAllByRole("textbox")).toHaveLength(1);
  });

  it("finds the author's name itself where the page didn't say it", async () => {
    h.people = [{ pubkey: "a".repeat(64), name: "Rui" }] as typeof h.people;
    renderWithProviders(<AnswerOnCard event={event()} />);
    await start(screen.getByRole("button", { name: "Reply to Rui" }));
    expect(screen.getByText("Replying to Rui")).toBeInTheDocument();
  });

  it("signed out, comes back to the post's own page: the feed will have moved on", async () => {
    h.me = null;
    window.history.replaceState(null, "", "/t/trams");
    cards(event());
    await userEvent.click(reply());
    expect(window.location.pathname).toBe("/login");
    expect(new URLSearchParams(window.location.search).get("next")).toMatch(/^\/e\/nevent1/);
  });
});

describe("what is offered", () => {
  const names = () => screen.queryAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent?.trim());

  it("is a reply to a post or a comment, and a comment on anything else", () => {
    renderWithProviders(
      <>
        <AnswerIcons event={event(1)} author="Ana" />
        <AnswerIcons event={event(1111)} author="Ana" />
        <AnswerIcons event={event(30023, { tags: [["d", "x"]] })} author="Ana" />
      </>,
    );
    expect(names()).toEqual([
      "Reply to Ana",
      "Quote Ana",
      "Reply to Ana",
      "Quote Ana",
      "Comment on Ana's article",
      "Quote Ana",
    ]);
  });

  it("is only what is switched on", () => {
    h.features.chatReplies = false;
    row();
    expect(names()).toEqual(["Quote"]);
  });

  it.each([
    ["a reaction", event(7)],
    ["said in a channel", event(9)],
    ["private", event(14, { sig: "" })],
  ])("is nothing for what is %s", (_, on) => {
    row(on);
    expect(names()).toEqual([]);
  });
});

describe("reposting", () => {
  beforeEach(() => void (h.features.reposts = true));
  const icons = (on = event()) => renderWithProviders(<AnswerOnCard event={on} author="Ana" />);
  const choose = async (name: string) => {
    await userEvent.click(screen.getByRole("button", { name: /^Repost or quote/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name }));
  };
  const repost = () => userEvent.click(screen.getByRole("button", { name: "Repost" }));

  it("asks once, then says so, with a way to see it", async () => {
    const post = event();
    icons(post);
    await choose("Repost");
    const asked = await screen.findByRole("region", { name: "Repost Ana's post?" });
    expect(asked).toHaveTextContent("Public, under your name. Ana is told.");
    expect(h.repost).not.toHaveBeenCalled();
    await repost();
    expect(h.repost).toHaveBeenCalledWith(post);
    const said = await screen.findByTestId("answer-said");
    expect(said).toHaveTextContent("Reposted");
    expect(within(said).getByRole("link", { name: "See it" })).toHaveAttribute("href", expect.stringContaining("/e/"));
    expect(screen.queryByRole("region", { name: "Repost Ana's post?" })).toBeNull();
  });

  it("goes nowhere when they think better of it", async () => {
    icons();
    await choose("Repost");
    await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("answer-place")).toBeNull();
    expect(h.repost).not.toHaveBeenCalled();
  });

  it("still quotes, from the same place", async () => {
    icons();
    await choose("Quote");
    expect(await screen.findByText("Quoting Ana")).toBeInTheDocument();
  });

  it("can be undone", async () => {
    icons();
    await choose("Repost");
    await screen.findByRole("region");
    await repost();
    const said = await screen.findByTestId("answer-said");
    await userEvent.click(within(said).getByRole("button", { name: "Undo" }));
    await userEvent.click(within(said).getByRole("button", { name: "Undo repost" }));
    expect(h.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "6".repeat(64) }));
    expect(await screen.findByTestId("answer-deleted")).toHaveTextContent("Relays were asked to remove your repost.");
  });

  it("says when they already did, another day, and undoes that one", async () => {
    h.reposted = [signed("", { kind: 6, id: "7".repeat(64) })];
    icons();
    await choose("Repost");
    const place = await screen.findByTestId("repost-box");
    expect(place).toHaveTextContent("Reposted");
    expect(screen.queryByRole("button", { name: "Repost" })).toBeNull();
    await userEvent.click(within(place).getByRole("button", { name: "Undo" }));
    await userEvent.click(within(place).getByRole("button", { name: "Undo repost" }));
    expect(h.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "7".repeat(64) }));
    expect(await screen.findByTestId("answer-deleted")).toBeInTheDocument();
    expect(h.repost).not.toHaveBeenCalled();
  });

  it("says why it didn't go out, and can be tried again", async () => {
    h.repost.mockRejectedValueOnce(new Error("No relay took it."));
    icons();
    await choose("Repost");
    await screen.findByRole("region");
    await repost();
    expect(await screen.findByRole("alert")).toHaveTextContent("It wasn't reposted.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByTestId("answer-said")).toHaveTextContent("Reposted");
  });

  it("is on the row under the post a page is about", async () => {
    row();
    await choose("Repost");
    expect(await screen.findByRole("region", { name: "Repost Ana's post?" })).toBeInTheDocument();
  });

  it("asks a signed-out reader to sign in, and asks them on the way back", async () => {
    h.me = null;
    const { unmount } = row();
    await choose("Repost");
    await waitFor(() => expect(window.location.pathname).toBe("/login"));
    unmount();
    h.me = { pubkey: ME, displayName: "Reader" };
    row();
    expect(await screen.findByRole("region", { name: "Repost Ana's post?" })).toBeInTheDocument();
    expect(h.repost).not.toHaveBeenCalled();
  });
});

describe("a card whose post was answered", () => {
  const POST = "e".repeat(64);
  const answers = (n: number) =>
    Array.from({ length: n }, (_, i) => event(1, { id: String(i).padStart(64, "0"), tags: [["e", POST]] }));

  it("says how many replies it has, on the button that shows them", async () => {
    h.answers.mockResolvedValue(answers(3));
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    const reply = await screen.findByRole("button", { name: "3 replies to Ana" });
    expect(reply).toHaveTextContent(/^3$/);
  });

  it("shows no number where nobody has answered", async () => {
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await waitFor(() => expect(h.answers).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "Reply to Ana" })).toHaveTextContent(/^$/);
  });

  const pressed = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));

  it("unfolds what was said under the card, and folds it away again", async () => {
    h.answers.mockResolvedValue([event(1, { id: "1".repeat(64), content: "Lovely", tags: [["e", POST]] })]);
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await pressed("1 reply to Ana");
    expect(await screen.findByText(/Lovely/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("button", { name: "1 reply to Ana" })).toHaveAttribute("aria-expanded", "true");
    await pressed("1 reply to Ana");
    expect(screen.queryByText(/Lovely/)).toBeNull();
  });

  it("shows a few, and leads to the rest", async () => {
    h.answers.mockResolvedValue(answers(12));
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await pressed("12 replies to Ana");
    expect(await screen.findAllByTestId("card-answer")).toHaveLength(3);
    expect(screen.getByRole("link", { name: "See all 12 replies" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/e\//),
    );
  });

  it("has somewhere to write among them, which opens the box", async () => {
    h.answers.mockResolvedValue(answers(1));
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await pressed("1 reply to Ana");
    await pressed("Write a reply…");
    await userEvent.type(await screen.findByRole("textbox"), "Me too");
    // What it answers stays in sight.
    expect(screen.getByTestId("card-answer")).toBeInTheDocument();
    await publish();
    expect(h.publish).toHaveBeenCalledWith(expect.objectContaining({ text: "Me too" }));
  });

  it("leaves out people who aren't verified, but never the reader's own", async () => {
    const other = "c".repeat(64);
    h.unverified = [other, ME];
    const tags = [["e", POST]];
    h.answers.mockResolvedValue([
      event(1, { id: "1".repeat(64), pubkey: other, content: "Buy now", tags }),
      event(1, { id: "2".repeat(64), pubkey: ME, content: "Mine", tags }),
    ]);
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await pressed("2 replies to Ana");
    expect(await screen.findByText(/Mine/)).toBeInTheDocument();
    expect(screen.queryByText(/Buy now/)).toBeNull();
    expect(screen.getByRole("link", { name: "See all 2 replies" })).toBeInTheDocument();
  });

  it("says so where nobody verified answered", async () => {
    h.unverified = ["c".repeat(64)];
    h.answers.mockResolvedValue([
      event(1, { id: "1".repeat(64), pubkey: "c".repeat(64), content: "Buy now", tags: [["e", POST]] }),
    ]);
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await pressed("1 reply to Ana");
    expect(await screen.findByTestId("card-answers-none")).toBeInTheDocument();
    expect(screen.queryByText(/Buy now/)).toBeNull();
  });

  it("lets a signed-out reader read them", async () => {
    h.me = null;
    h.answers.mockResolvedValue(answers(2));
    renderWithProviders(<AnswerOnCard event={event()} author="Ana" />);
    await pressed("2 replies to Ana");
    expect(await screen.findAllByTestId("card-answer")).toHaveLength(2);
  });
});
