// @vitest-environment jsdom
/** The roadmap says what is live, what is being improved and what is still to come, and never mixes them. */
import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import app from "@/App.tsx?raw";
import RoadmapPage from "./RoadmapPage";

vi.mock("@/components/InfoPageLayout", () => ({
  InfoPageLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const stage = (name: string) => within(screen.getByRole("region", { name }));

describe("the roadmap", () => {
  it("says what is live today, each with a way to try it", () => {
    renderWithProviders(<RoadmapPage />);
    const live = stage("Live now");
    for (const name of [
      /search what people wrote/i,
      /ranked by the people you trust/i,
      /the observer/i,
      /assistant/i,
      /messages/i,
      /shop/i,
      /music/i,
      /places/i,
      /passkey/i,
    ])
      expect(live.getByRole("link", { name })).toHaveAttribute("href", expect.stringMatching(/^\//));
  });

  it("puts what the Observer does a first version of under Improving now", () => {
    renderWithProviders(<RoadmapPage />);
    const improving = stage("Improving now");
    expect(improving.getByText(/watches your network while you're away/i)).toBeInTheDocument();
    expect(improving.getByText(/what's moving in your corner of nostr/i)).toBeInTheDocument();
    expect(improving.getByText(/tell it what to watch for/i)).toBeInTheDocument();
  });

  it("keeps what isn't built under Next, and nothing that is", () => {
    renderWithProviders(<RoadmapPage />);
    const next = stage("Next");
    expect(next.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Save a search and hear when something new matches it",
      "Hear the moment someone starts copying your profile",
      "Choose whose follows your scores start from",
      "Decide how much a mute or a report counts",
      "Decide how far trust travels from you",
      "Try a change and see who it moves, before you keep it",
    ]);
    expect(next.queryByRole("link")).not.toBeInTheDocument();
  });

  it("links only to pages the app has", () => {
    renderWithProviders(<RoadmapPage />);
    for (const link of screen.getAllByRole("link")) {
      const { pathname } = new URL(link.getAttribute("href")!, "https://app.test");
      expect(app, pathname).toContain(`<Route path="${pathname}"`);
    }
  });
});
