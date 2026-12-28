import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SearchChartCard, SearchEntryCard } from "./SearchCards";
import type { SearchChart } from "@/lib/assistant/search/search";

vi.mock("@/hooks/useSavedSearches", () => ({
  useSaveSearch: () => ({ saved: false, busy: false, toggle: () => {} }),
}));

const chart = (over: Partial<SearchChart> = {}): SearchChart => ({
  title: "Coffee posts by day",
  by: "time",
  of: 3,
  query: "coffee sort:recent",
  points: [
    { label: "Dec 1", value: 2 },
    { label: "Dec 2", value: 0 },
    { label: "Dec 3", value: 1 },
  ],
  layout: "columns",
  href: "/?q=coffee&t=notes&f=sort%3Arecent",
  ...over,
});

describe("the chat's search cards", () => {
  it("says what was searched without the ranking tokens, folded, with the way to the whole search", () => {
    render(
      <SearchEntryCard
        query="coffee sort:recent"
        tab="notes"
        href="/?q=coffee&t=notes&f=sort%3Arecent"
        count={30}
        more
        events={[]}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByTestId("assistant-search")).toHaveTextContent("Searched for “coffee” in Notes · 30+ results");
    expect(screen.getByTestId("assistant-search-open")).toHaveAttribute("href", "/?q=coffee&t=notes&f=sort%3Arecent");
    // Nothing kept to show: no toggle that would open onto nothing.
    expect(screen.queryByTestId("assistant-search-toggle")).toBeNull();
    expect(screen.getByRole("button", { name: "Save this search to your dashboard" })).toBeTruthy();
  });

  it("quotes an exact phrase once", () => {
    render(
      <SearchEntryCard
        query={'"night tram" sort:recent'}
        tab="notes"
        href="/?q=x"
        count={3}
        more={false}
        events={[]}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByTestId("assistant-search")).toHaveTextContent("Searched for “night tram” in Notes · 3 results");
  });

  it("says a trending search is trending, its span in words, and what its chart was weighed by", () => {
    const year = new Date().getFullYear();
    render(
      <SearchEntryCard
        query="sort:rank"
        tab="notes"
        href="/"
        count={500}
        more
        events={[]}
        trending
        hours={6}
        onOpen={() => {}}
      />,
    );
    expect(screen.getByTestId("assistant-search")).toHaveTextContent(
      "Trending in Notes in the last 6 hours · 500+ results",
    );
    // What's trending isn't the newest it finds, which is all a dashboard's card shows.
    expect(screen.queryByTestId("save-search")).toBeNull();
    render(
      <SearchEntryCard
        query={`bitcoin sort:rank since:${year}-12-17`}
        tab="notes"
        href="/"
        count={3}
        more={false}
        events={[]}
        onOpen={() => {}}
      />,
    );
    expect(screen.getAllByTestId("assistant-search")[1]).toHaveTextContent(
      "Searched for “bitcoin” in Notes since Dec 17 · 3 results",
    );
    render(
      <SearchChartCard
        chart={chart({
          measures: "talk",
          by: "hashtag-engagement",
          of: 100,
          query: "nostr sort:rank since:2025-12-01 until:2025-12-08",
        })}
        onOpen={() => {}}
      />,
    );
    expect(
      screen.getByText(
        "Replies, reposts, reactions and zaps on 100 results for “nostr” from Dec 1, 2025 to Dec 8, 2025",
      ),
    ).toBeTruthy();
  });

  it("draws a column a bar, reads one out on hover, and has its table a tap away", () => {
    const onOpen = vi.fn();
    render(<SearchChartCard chart={chart()} onOpen={onOpen} />);
    expect(screen.getByText("Counted from 3 results for “coffee”")).toBeTruthy();
    const columns = screen.getAllByTestId("assistant-chart-column");
    expect(columns).toHaveLength(3);
    fireEvent.mouseEnter(columns[2]);
    expect(screen.getByText("Dec 3: 1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("assistant-chart-table-toggle"));
    const table = screen.getByTestId("assistant-chart-table");
    expect(table).toHaveTextContent("Dec 12");
    expect(table).toHaveTextContent("Total3");
  });

  it("draws who and what as rows, each with its count beside its bar", () => {
    render(
      <SearchChartCard
        chart={chart({
          by: "author",
          layout: "rows",
          points: [
            { label: "alice", value: 2 },
            { label: "Others", value: 1 },
          ],
        })}
        onOpen={() => {}}
      />,
    );
    expect(screen.getAllByTestId("assistant-chart-row").map((r) => r.textContent)).toEqual(["alice2", "Others1"]);
  });
});
