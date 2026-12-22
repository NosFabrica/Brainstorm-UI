// @vitest-environment jsdom
/** The About page's opening slides agree with its own list of what is live. */
import { beforeEach, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import AboutPage from "./AboutPage";

vi.mock("@/components/InfoPageLayout", () => ({
  InfoPageLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

beforeEach(() => {
  HTMLMediaElement.prototype.play = vi.fn(() => Promise.resolve());
  HTMLMediaElement.prototype.pause = vi.fn();
});

it("says vendors and music are here, and only communities are still to come", async () => {
  renderWithProviders(<AboutPage />);
  await userEvent.click(screen.getByTestId("hero-dot-2"));
  expect(
    await screen.findByText(
      "It starts with finding real people. Vendors and music are here too, and communities are coming next.",
    ),
  ).toBeInTheDocument();
});
