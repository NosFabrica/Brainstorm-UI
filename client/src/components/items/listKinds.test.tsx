// @vitest-environment jsdom
/**
 * The kinds the app's root hands to search stand in for ListKindSearch's own,
 * which load on first draw: they must say the same about each kind, and a
 * part must become the real one once its chunk is here.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/components/items/ListKindSearch", () => ({
  KIND_PARTS: Object.fromEntries(
    ["places", "books", "github"].map((key) => [
      key,
      {
        Preview: () => null,
        Panel: () => null,
        PersonMark: () => null,
        Page: ({ query }: { query: string }) => <p data-testid="real-page">{`${key}: ${query}`}</p>,
        Warm: () => <i data-testid={`warm-${key}`} />,
        Suggestion: () => null,
      },
    ]),
  ),
}));

import { KIND_INFO, LIST_KINDS } from "./listKinds";

describe("the kinds the root hands to search", () => {
  it("are the kinds, in order, with the parts each one draws", () => {
    expect(LIST_KINDS.map((k) => [k.key, k.label, k.group, !!k.Panel, !!k.PersonMark])).toEqual([
      ["places", "Places", "Out & about", true, false],
      ["books", "Books", "Read & listen", false, false],
      ["github", "GitHub accounts", "Build", false, true],
    ]);
    expect(LIST_KINDS.map((k) => k.community)).toEqual(KIND_INFO.map((k) => k.community));
  });

  it("say they're reading until a kind's page arrives, then draw it", async () => {
    const Page = LIST_KINDS.find((k) => k.key === "books")!.Page;
    render(<Page query="dune" />);
    expect(screen.getByTestId("kind-page-loading")).toHaveTextContent("Reading the books…");
    expect(await screen.findByTestId("real-page")).toHaveTextContent("books: dune");
  });

  // Reading the lists is 1–2 MB of signatures to check: not in front of a reader who hasn't started.
  it("warm a list once the reader touches the page, or it has sat a while, not at the first idle moment", async () => {
    vi.useFakeTimers();
    try {
      const Warm = LIST_KINDS.find((k) => k.key === "books")!.Warm;
      const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
      const untouched = render(<Warm />);
      await wait(4500);
      expect(screen.queryByTestId("warm-books")).toBeNull();
      await wait(1000);
      await wait(2500);
      expect(screen.getByTestId("warm-books")).toBeInTheDocument();
      untouched.unmount();

      render(<Warm />);
      fireEvent.pointerDown(document.body);
      await wait(2500);
      expect(screen.getByTestId("warm-books")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
