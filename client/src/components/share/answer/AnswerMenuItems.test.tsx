/** Answering or quoting the post on screen from its ⋯ menu: the box under it opens. */
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";

vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: "b".repeat(64) }) }));
vi.mock("@/hooks/useAssistant", () => ({ useAssistant: () => null }));
vi.mock("@/components/messages/usePeopleSearch", () => ({ usePeopleSearch: () => ({ people: [], searching: false }) }));
vi.mock("@/config/featureFlags", async (original) => {
  const real = await original<typeof import("@/config/featureFlags")>();
  return {
    ...real,
    FEATURES: { ...real.FEATURES, chatReplies: true, chatComments: true, chatQuotes: true, reposts: true },
  };
});

import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { closeAnswer } from "@/lib/answerBox";
import { AnswerPlace } from "./Answer";
import { AnswerMenuItems } from "./AnswerMenuItems";

const event = (kind = 1, tags: string[][] = []) => ({
  id: "e".repeat(64),
  pubkey: "a".repeat(64),
  kind,
  created_at: 1,
  content: "gm",
  tags,
  sig: "s",
});
const show = (on = event()) =>
  renderWithProviders(
    <>
      <DropdownMenu>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <AnswerMenuItems event={on} />
        </DropdownMenuContent>
      </DropdownMenu>
      <AnswerPlace event={on} author="Ana" />
    </>,
  );

beforeEach(() => act(() => closeAnswer()));

// The box is fetched when it is wanted, which on a busy machine can take longer than a test waits.
beforeAll(async () => void (await import("@/components/share/answer/AnswerOpen")));

describe("from the post's menu", () => {
  it("opens the box under the post", async () => {
    show();
    await userEvent.click(screen.getByText("More"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Quote" }));
    expect(await screen.findByText("Quoting Ana")).toBeInTheDocument();
    // It takes the focus a moment after it is drawn, which on a busy machine is after this looks.
    await waitFor(() => expect(screen.getByRole("textbox")).toHaveFocus());
  });

  it("comments on what isn't a post", async () => {
    show(event(30023, [["d", "x"]]));
    await userEvent.click(screen.getByText("More"));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual(["Comment", "Repost", "Quote"]);
  });
});
