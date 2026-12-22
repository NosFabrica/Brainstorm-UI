/** The card of a post the chat drafted: what it is for, who it names, where it goes, and what is left once it's out. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { renderWithProviders } from "@/test/utils";

vi.mock("@/hooks/useLiveProfile", async (original) => ({
  ...(await original<typeof import("@/hooks/useLiveProfile")>()),
  useLiveProfiles: () => new Map([["1".repeat(64), { name: "Reader" }]]),
}));

import { PostCard } from "./PostCards";
import type { HeldPost } from "../conversationStore";

const ME = "1".repeat(64);
const theirs = (kind: number, content: string, tags: string[][] = []): NostrEvent => ({
  id: "e".repeat(64),
  pubkey: "a".repeat(64),
  kind,
  created_at: 1_700_000_000,
  content,
  tags,
  sig: "s",
});
const does = { publish: vi.fn(), discard: vi.fn(), remove: vi.fn(), open: vi.fn() };

function Card({ post, published, deleted }: { post?: HeldPost; published?: NostrEvent; deleted?: boolean }) {
  const [now, setNow] = useState(post);
  return (
    <PostCard
      me={ME}
      post={now}
      published={published}
      deleted={!!deleted}
      publishing={null}
      onPublish={() => does.publish(now)}
      onDiscard={does.discard}
      onChange={(change) => setNow((was) => was && { ...was, ...change })}
      onDelete={does.remove}
      onOpen={does.open}
    />
  );
}
const show = (props: Parameters<typeof Card>[0]) => {
  renderWithProviders(<Card {...props} />);
  return userEvent.setup();
};

beforeEach(() => vi.clearAllMocks());

describe("a drafted post's card", () => {
  it("says it's a post, not published yet, and that it is public", () => {
    show({ post: { key: "p", text: "gm" } });
    const card = screen.getByTestId("assistant-post-draft");
    expect(card).toHaveTextContent("Post, not published yet");
    expect(card).toHaveTextContent("Reader");
    expect(within(card).getByTestId("assistant-post-goes")).toHaveTextContent(/Public/);
  });

  it("shows the post a reply answers over the words, and says its author is told", () => {
    show({ post: { key: "p", text: "Yes.", answers: { event: theirs(1, "Does the 28 run late?"), author: "Ana" } } });
    const card = screen.getByTestId("assistant-post-draft");
    expect(card).toHaveTextContent("Reply, not published yet");
    expect(within(card).getByTestId("assistant-post-on")).toHaveTextContent(/^Ana.*Does the 28 run late\?/);
    expect(within(card).getByTestId("assistant-post-goes")).toHaveTextContent("Ana");
  });

  it("names what a comment is on by its title", () => {
    show({
      post: {
        key: "p",
        text: "Lovely.",
        answers: { event: theirs(30023, "# x", [["title", "Trams"]]), author: "Ana" },
      },
    });
    expect(screen.getByTestId("assistant-post-draft")).toHaveTextContent("Comment, not published yet");
    expect(screen.getByTestId("assistant-post-on")).toHaveTextContent("Trams");
  });

  it("shows a quoted post under the words", () => {
    show({ post: { key: "p", text: "Worth it.", quotes: { event: theirs(1, "Trams at night"), author: "Ana" } } });
    expect(screen.getByTestId("assistant-post-draft")).toHaveTextContent(/Worth it\..*Trams at night/);
  });
});

describe("the people a drafted post names", () => {
  const maria: HeldPost = {
    key: "p",
    text: "Thanks @Maria",
    people: [
      {
        name: "Maria",
        pubkey: null,
        choices: [
          { pubkey: "b".repeat(64), name: "Maria Lopes", why: "You follow them" },
          { pubkey: "c".repeat(64), name: "Maria Reis", why: "npub1ccc" },
        ],
      },
    ],
  };

  it("asks which one is meant, and isn't published until that's said", async () => {
    const user = show({ post: maria });
    expect(screen.getByRole("group", { name: "Which Maria do you mean?" })).toBeInTheDocument();
    expect(screen.getByTestId("assistant-post-publish")).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /Maria Lopes/ }));
    await user.click(screen.getByTestId("assistant-post-publish"));
    expect(does.publish.mock.calls[0][0].people[0]).toMatchObject({ pubkey: "b".repeat(64), called: "Maria Lopes" });
  });

  it("can be none of them: the name is then only a word", async () => {
    const user = show({ post: maria });
    await user.click(screen.getByRole("radio", { name: /None of them/ }));
    expect(screen.getByTestId("assistant-post-publish")).toBeEnabled();
    await user.click(screen.getByTestId("assistant-post-publish"));
    expect(does.publish.mock.calls[0][0].people[0].pubkey).toBeNull();
  });

  it("says who a name was taken for, and which were found to be nobody", () => {
    show({
      post: {
        key: "p",
        text: "@ana meet @zed",
        people: [
          { name: "ana", pubkey: "b".repeat(64), called: "Ana Costa", choices: [] },
          { name: "zed", pubkey: null, choices: [] },
        ],
      },
    });
    const names = screen.getByTestId("assistant-post-names");
    expect(names).toHaveTextContent("@ana is Ana Costa");
    expect(names).toHaveTextContent("@zed is plain text");
  });
});

describe("a post once it's out", () => {
  const out = { ...theirs(1, "gm everyone"), pubkey: ME };

  it("can be opened, and deleted at a second press that says what deleting can't do", async () => {
    const user = show({ published: out });
    const card = screen.getByTestId("assistant-post-published");
    expect(card).toHaveTextContent("Post, published");
    expect(card).toHaveTextContent("gm everyone");
    expect(within(card).getByRole("link", { name: "See it" })).toHaveAttribute("href", expect.stringContaining("/e/"));
    await user.click(screen.getByTestId("assistant-post-delete"));
    expect(does.remove).not.toHaveBeenCalled();
    expect(card).toHaveTextContent(/copies may remain/i);
    await user.click(screen.getByTestId("assistant-post-delete-sure"));
    expect(does.remove).toHaveBeenCalledOnce();
  });

  it("says what was asked once it was deleted, and offers nothing more", () => {
    show({ published: out, deleted: true });
    expect(screen.getByTestId("assistant-post-deleted")).toHaveTextContent(/Relays were asked to delete/);
    expect(screen.queryByRole("link", { name: "See it" })).toBeNull();
  });
});
