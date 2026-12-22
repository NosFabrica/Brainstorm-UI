/** Answering or quoting the post on screen, with the chat (AnswerPost): offered where it can be done, and only there. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";

const h = vi.hoisted(() => ({
  open: vi.fn(),
  there: true,
  features: { chatReplies: true, chatComments: true, chatQuotes: true },
}));
vi.mock("@/hooks/useAssistant", () => ({
  useAssistant: () => (h.there ? { open: h.open } : null),
}));
vi.mock("@/config/featureFlags", async (original) => ({
  ...(await original<typeof import("@/config/featureFlags")>()),
  FEATURES: h.features,
}));

import { AnswerPost } from "./AnswerPost";

const event = (kind: number, more = {}) => ({
  id: "e".repeat(64),
  pubkey: "a".repeat(64),
  kind,
  created_at: 1,
  content: "gm",
  tags: [] as string[][],
  sig: "s",
  ...more,
});
const show = (on: ReturnType<typeof event>) => renderWithProviders(<AnswerPost event={on} author="Ana" as="buttons" />);
const names = () => screen.queryAllByRole("button").map((b) => b.textContent);

beforeEach(() => {
  h.open.mockReset();
  h.there = true;
  Object.assign(h.features, { chatReplies: true, chatComments: true, chatQuotes: true });
});

describe("answering the post on screen", () => {
  it("opens the chat with it attached", async () => {
    const post = event(1);
    show(post);
    expect(names()).toEqual(["Reply", "Quote"]);
    await userEvent.click(screen.getByRole("button", { name: "Reply" }));
    expect(h.open).toHaveBeenCalledWith({ on: { as: "reply", post: { event: post, author: "Ana" } } });
    await userEvent.click(screen.getByRole("button", { name: "Quote" }));
    expect(h.open).toHaveBeenLastCalledWith({ on: { as: "quote", post: { event: post, author: "Ana" } } });
  });

  it("is a comment on anything that isn't a post", () => {
    show(event(30023, { tags: [["d", "x"]] }));
    expect(names()).toEqual(["Comment", "Quote"]);
  });

  it("offers only what is switched on", () => {
    h.features.chatReplies = false;
    show(event(1));
    expect(names()).toEqual(["Quote"]);
  });

  it.each([
    ["there is no assistant for this reader", () => void (h.there = false), event(1)],
    ["it's a reaction", () => {}, event(7)],
    ["it's in a channel", () => {}, event(9)],
    ["it's private", () => {}, event(14, { sig: "" })],
  ])("offers nothing where %s", (_, given, on) => {
    given();
    show(on);
    expect(names()).toEqual([]);
  });
});
