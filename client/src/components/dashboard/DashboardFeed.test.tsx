// @vitest-environment jsdom
/**
 * The dashboard's feed, at two sizes. On a wide screen the feed is the page and
 * what the wider network is reading is one row above it. On a narrower one the
 * two take turns: a Feed tab and a Reading tab, the feed first, with the tab
 * kept in the address so the way back from an article lands where it left.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";

const ME = "f".repeat(64);

let narrow = false;
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => narrow }));
let reading = { articles: [] as unknown[], isLoading: false, hasAuthors: true };
vi.mock("@/hooks/useNetworkArticles", () => ({ useNetworkArticles: () => reading }));
vi.mock("@/components/dashboard/NetworkArticlesStrip", () => ({
  NetworkArticlesStrip: ({ articles, loading }: { articles: unknown[]; loading?: boolean }) =>
    articles.length || loading ? (
      <div data-testid="card-network-strip" data-loading={String(!!loading)}>
        {articles.length} in the row
      </div>
    ) : null,
}));
vi.mock("@/components/dashboard/NetworkArticlesModule", () => ({
  NetworkArticlesModule: () => <div data-testid="card-network-articles" />,
}));
// The feed keeps its place (rows shown, weeks loaded) in its own state: `mounts` counts fresh starts.
let mounts = 0;
vi.mock("@/components/dashboard/NetworkThreadModule", async () => {
  const { useEffect } = await import("react");
  return {
    NetworkThreadModule: ({ empty }: { empty?: ReactNode }) => {
      useEffect(() => {
        mounts += 1;
      }, []);
      return (
        <div data-testid="card-network-thread">
          <div data-testid="thread-empty">{empty}</div>
        </div>
      );
    },
  };
});

import { DashboardFeed } from "./DashboardFeed";

const ARTICLES = Array.from({ length: 23 }, (_, i) => ({ event: { id: String(i) } }));
const before = (a: HTMLElement, b: HTMLElement) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

beforeEach(() => {
  narrow = false;
  mounts = 0;
  reading = { articles: ARTICLES, isLoading: false, hasAuthors: true };
  window.history.replaceState(null, "", "/dashboard");
});

describe("DashboardFeed on a wide screen", () => {
  it("is the feed, with what the network is reading as one row above it and no tabs", () => {
    render(<DashboardFeed observer={ME} enabled />);
    const strip = screen.getByTestId("card-network-strip");
    const feed = screen.getByTestId("card-network-thread");
    expect(strip).toHaveTextContent("23 in the row");
    expect(before(strip, feed)).toBe(true);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByTestId("card-network-articles")).toBeNull();
  });

  it("tells the row its articles are still on their way, so it can hold its place over the feed", () => {
    reading = { articles: [], isLoading: true, hasAuthors: true };
    render(<DashboardFeed observer={ME} enabled />);
    expect(screen.getByTestId("card-network-strip")).toHaveAttribute("data-loading", "true");
  });

  it("shows the feed whatever tab the address names: the tabs are a narrow screen's", () => {
    window.history.replaceState(null, "", "/dashboard?tab=reading");
    render(<DashboardFeed observer={ME} enabled />);
    expect(screen.getByTestId("card-network-thread")).toBeVisible();
  });
});

describe("DashboardFeed on a narrow screen", () => {
  beforeEach(() => {
    narrow = true;
  });

  it("opens on the feed, with Reading a tab away and how many articles wait there", () => {
    render(<DashboardFeed observer={ME} enabled />);
    expect(screen.getByRole("tab", { name: "Feed" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /Reading/ })).toHaveTextContent("23");
    expect(screen.getByTestId("card-network-thread")).toBeVisible();
    expect(screen.getByTestId("card-network-articles")).not.toBeVisible();
    expect(screen.queryByTestId("card-network-strip")).toBeNull();
  });

  it("the Reading tab swaps the feed for the articles, keeps the feed's place, and names itself in the address", () => {
    render(<DashboardFeed observer={ME} enabled />);
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Reading/ }));
    expect(screen.getByRole("tab", { name: /Reading/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("card-network-articles")).toBeVisible();
    expect(screen.getByTestId("card-network-thread")).not.toBeVisible();
    expect(window.location.search).toBe("?tab=reading");

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Feed" }));
    expect(screen.getByTestId("card-network-thread")).toBeVisible();
    expect(window.location.search).toBe("");
    expect(mounts).toBe(1);
  });

  it("comes back to the Reading tab when the address names it: the way back from an article", () => {
    window.history.replaceState(null, "", "/dashboard?tab=reading");
    render(<DashboardFeed observer={ME} enabled />);
    expect(screen.getByRole("tab", { name: /Reading/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("card-network-articles")).toBeVisible();
  });

  it("changing tab replaces the address rather than adding to the way back", () => {
    render(<DashboardFeed observer={ME} enabled />);
    const entries = window.history.length;
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Reading/ }));
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Feed" }));
    expect(window.history.length).toBe(entries);
  });

  it("is the feed alone when the network has nothing to read: no tab that opens on nothing", () => {
    reading = { articles: [], isLoading: false, hasAuthors: true };
    window.history.replaceState(null, "", "/dashboard?tab=reading");
    render(<DashboardFeed observer={ME} enabled />);
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByTestId("card-network-thread")).toBeVisible();
    expect(screen.queryByTestId("card-network-articles")).toBeNull();
  });

  it("says so on the Feed tab when the people the reader follows have been quiet, rather than a blank tab", () => {
    render(<DashboardFeed observer={ME} enabled />);
    expect(screen.getByTestId("thread-empty")).toHaveTextContent("Nothing new from the people you follow");
  });
});

describe("DashboardFeed before the first calculation", () => {
  it("is nothing at all: no shells, no tabs", () => {
    narrow = true;
    const { container } = render(<DashboardFeed observer={ME} enabled={false} />);
    expect(container).toBeEmptyDOMElement();
  });
});
