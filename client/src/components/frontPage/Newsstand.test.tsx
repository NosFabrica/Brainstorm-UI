// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Newsstand, namesOf, type StandPaper } from "./Newsstand";

const papers: StandPaper[] = [
  { day: "today", label: "Today", date: "Tuesday, December 22", near: true, lead: "City library stays open" },
  { day: "2026-12-17", label: "Thursday", date: "Thursday, December 17", near: true, lead: "Jazz returns" },
  { day: "2026-12-06", label: "Dec 6", date: "Sunday, December 6", near: false, lead: null },
];

describe("the list of the reader's papers", () => {
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  it("opens at the paper on the page, and closes again", () => {
    // Chrome gives a promise back from it now, which an effect must not hand on to React.
    const into = vi.fn(async () => {});
    Element.prototype.scrollIntoView = into as unknown as Element["scrollIntoView"];
    const view = render(<Newsstand papers={papers} current="2026-12-06" onPick={() => {}} />);
    expect(into).toHaveBeenCalledTimes(1);
    expect(into.mock.contexts[0]).toBe(screen.getByTestId("front-page-paper-2026-12-06"));
    expect(() => view.unmount()).not.toThrow();
  });

  it("puts this week's by their day and the rest by their date, and gives back the one pressed", () => {
    const onPick = vi.fn();
    render(<Newsstand papers={papers} current="today" onPick={onPick} />);
    const week = screen.getByRole("region", { name: "This week" });
    expect(week).toHaveTextContent("Today · Tuesday, December 22City library stays open");
    // The weekday is said once.
    expect(week).toHaveTextContent("Thursday · December 17Jazz returns");
    expect(screen.getByRole("region", { name: "Earlier" })).toHaveTextContent(/^EarlierSunday, December 6$/);
    fireEvent.click(screen.getByRole("button", { name: /Jazz returns/ }));
    expect(onPick).toHaveBeenCalledWith("2026-12-17");
  });

  it("names two papers of one day apart", () => {
    expect(namesOf({ ...papers[0], label: "Today, 6:00 AM" })).toEqual({
      name: "Today, 6:00 AM",
      rest: "Tuesday, December 22",
    });
  });
});
