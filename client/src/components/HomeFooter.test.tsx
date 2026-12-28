// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { HomeFooter } from "./HomeFooter";

const navigate = vi.fn();
vi.mock("wouter", () => ({ useLocation: () => ["/", (to: string) => navigate(to)] }));

describe("HomeFooter", () => {
  beforeEach(() => navigate.mockClear());

  // Privacy and Terms joined the row on 2026-12-22: the home page is where people look for them.
  it("links About · How search works · Developers · Q&A · Privacy · Terms", () => {
    render(<HomeFooter />);
    const labels = Array.from(screen.getByTestId("footer-home").querySelectorAll("button")).map((b) => b.textContent);
    expect(labels).toEqual(["About", "How search works", "Developers", "Q&A", "Privacy", "Terms"]);

    fireEvent.click(screen.getByTestId("footer-home-about"));
    expect(navigate).toHaveBeenLastCalledWith("/about");
    fireEvent.click(screen.getByTestId("footer-home-privacy"));
    expect(navigate).toHaveBeenLastCalledWith("/privacy");
    fireEvent.click(screen.getByTestId("footer-home-terms"));
    expect(navigate).toHaveBeenLastCalledWith("/terms");
  });
});
