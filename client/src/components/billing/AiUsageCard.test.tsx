// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import type { AiActivity, AiUsage } from "@/lib/aiUsage";
import { AiUsageCard } from "./AiUsageCard";

let state: { usage: AiUsage | null; available: boolean; isLoading: boolean; isError: boolean; isFetching: boolean };
const refetch = vi.fn();
const fetchOlder = vi.fn();
let activity: { lines: AiActivity[]; hasOlder: boolean; isFetchingOlder: boolean };
/** Whether the activity was asked for, the last time the card drew. */
let asked: boolean;
vi.mock("@/hooks/useAiUsage", () => ({
  useAiUsage: () => ({ ...state, refetch }),
  useAiActivity: (on: boolean) => {
    asked = on;
    return { ...activity, fetchOlder };
  },
}));

const BASE: AiUsage = { usedTokens: 400, limitTokens: 1000, windowSeconds: 2592000, resetsAt: null, policy: "Free" };

function show(usage: Partial<AiUsage> | null, rest: Partial<typeof state> = {}) {
  state = {
    usage: usage === null ? null : { ...BASE, ...usage },
    available: true,
    isLoading: false,
    isError: false,
    isFetching: false,
    ...rest,
  };
  return renderWithProviders(<AiUsageCard />);
}

describe("AiUsageCard", () => {
  beforeEach(() => {
    refetch.mockReset();
    fetchOlder.mockReset();
    activity = { lines: [], hasOlder: false, isFetchingOlder: false };
  });

  it("shows used against the limit, the window, and a meter", () => {
    show({});
    expect(screen.getByTestId("ai-usage-used").textContent).toBe("400 of 1,000 tokens");
    expect(screen.getByTestId("ai-usage-window").textContent).toBe("last 30 days");
    expect(screen.getByTestId("ai-usage-meter")).toBeTruthy();
    expect(screen.queryByTestId("ai-usage-status")).toBeNull();
    expect(screen.getByTestId("ai-usage-note").textContent).toBe(
      "Tokens you use count for 30 days, then you get them back.",
    );
  });

  it("warns near the limit", () => {
    show({ usedTokens: 850 });
    expect(screen.getByTestId("ai-usage-status").textContent).toBe("Almost used");
  });

  it("at the limit, says so and when more comes", () => {
    show({ usedTokens: 1200, resetsAt: "2027-01-13T12:00:00Z" });
    expect(screen.getByTestId("ai-usage-status").textContent).toBe("Limit reached");
    expect(screen.getByTestId("ai-usage-note").textContent).toMatch(
      /^You've used Free's AI allowance\. You'll get more from .*2027/,
    );
  });

  it("uncapped: the count alone, no meter", () => {
    show({ limitTokens: null, usedTokens: 1234567 });
    expect(screen.getByTestId("ai-usage-used").textContent).toBe("1,234,567 tokens");
    expect(screen.queryByTestId("ai-usage-meter")).toBeNull();
    expect(screen.getByTestId("ai-usage-note").textContent).toBe("No limit on Free.");
  });

  it("a limit of 0: AI isn't part of the plan", () => {
    show({ limitTokens: 0, usedTokens: 0, policy: "Basic" });
    expect(screen.getByTestId("ai-usage-none").textContent).toBe("AI features aren't part of Basic.");
    expect(screen.getByTestId("ai-usage-status").textContent).toBe("Not included");
    expect(screen.queryByTestId("ai-usage-meter")).toBeNull();
  });

  it("is not shown on a server without the AI gateway", () => {
    show(null, { available: false });
    expect(screen.queryByTestId("settings-ai-usage-card")).toBeNull();
  });

  it("is not shown when the read was never made (no Session)", () => {
    show(null);
    expect(screen.queryByTestId("settings-ai-usage-card")).toBeNull();
  });

  it("offers a retry when the read failed", () => {
    show(null, { isError: true });
    fireEvent.click(screen.getByTestId("ai-usage-retry"));
    expect(refetch).toHaveBeenCalled();
  });

  it("says it is checking again, and holds the retry, while the read asked for again is out", () => {
    show(null, { isError: true, isFetching: true });
    const retry = screen.getByTestId("ai-usage-retry");
    expect(retry).toBeDisabled();
    expect(retry.textContent).toMatch(/Checking/);
  });

  it("says it is checking while the read is out", () => {
    show(null, { isLoading: true });
    expect(screen.getByTestId("ai-usage-unknown").textContent).toMatch(/Checking your AI usage/);
  });
});

describe("AiUsageCard, where the server says what the tokens were spent on", () => {
  const NOW = Date.now();
  const SPLIT: AiUsage["split"] = [
    { use: "paper", tokens: 300 },
    { use: "chat", tokens: 80 },
    { use: "words", tokens: 20 },
  ];
  const line = (more: Partial<AiActivity>): AiActivity => ({
    use: "chat",
    scheduled: false,
    at: NOW,
    tokens: 80,
    ...more,
  });

  beforeEach(() => {
    refetch.mockReset();
    fetchOlder.mockReset();
    activity = { lines: [], hasOlder: false, isFetchingOlder: false };
  });

  it("names each use with its tokens and share, and the bar says the same", () => {
    show({ split: SPLIT });
    expect(screen.getAllByTestId("ai-usage-part").map((row) => row.textContent)).toEqual([
      "Observer papers30075%",
      "Chats8020%",
      "Writing help205%",
    ]);
    expect(screen.getByRole("img", { name: "Observer papers 300, Chats 80, Writing help 20, of 1,000 tokens" })).toBe(
      screen.getByTestId("ai-usage-meter"),
    );
  });

  it("is the total alone where the server doesn't say, and nothing more is asked of it", () => {
    show({});
    expect(screen.queryAllByTestId("ai-usage-part")).toHaveLength(0);
    expect(screen.queryByTestId("ai-usage-activity-toggle")).toBeNull();
    expect(asked).toBe(false);
  });

  it("lists recent activity by day once opened, a paper saying how it came to be", () => {
    activity.lines = [
      line({ use: "paper", scheduled: true, tokens: 200 }),
      line({}),
      line({ use: "paper", at: NOW - 86_400_000, tokens: 100 }),
    ];
    show({ split: SPLIT });
    expect(asked).toBe(true);
    expect(screen.queryByText("Today")).toBeNull();
    const toggle = screen.getByTestId("ai-usage-activity-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const lines = screen.getAllByTestId("ai-usage-line").map((row) => row.textContent);
    expect(lines[0]).toMatch(/^Observer paper.* · On your schedule200$/);
    expect(lines[1]).toMatch(/^Chat\d.*80$/);
    expect(lines[2]).toMatch(/^Observer paper.* · Printed by you100$/);
    expect(screen.getByText("Today")).toBeTruthy();
    expect(screen.getByText("Yesterday")).toBeTruthy();
    expect(screen.getByTestId("ai-usage-activity")).toHaveTextContent(
      "Only Brainstorm AI is counted here. What you do on your own AI key isn't.",
    );
    fireEvent.click(toggle);
    expect(screen.queryAllByTestId("ai-usage-line")).toHaveLength(0);
  });

  it("offers no activity where the server keeps none", () => {
    show({ split: SPLIT });
    expect(screen.queryByTestId("ai-usage-activity-toggle")).toBeNull();
  });

  it("brings older activity when asked", () => {
    activity = { lines: [line({})], hasOlder: true, isFetchingOlder: false };
    show({ split: SPLIT });
    fireEvent.click(screen.getByTestId("ai-usage-activity-toggle"));
    fireEvent.click(screen.getByRole("button", { name: "Show older" }));
    expect(fetchOlder).toHaveBeenCalled();
  });

  it("says about how many more papers what is left would make", () => {
    activity.lines = [line({ use: "paper", tokens: 290 })];
    show({ split: SPLIT });
    expect(screen.getByTestId("ai-usage-note").textContent).toBe(
      "Enough left for about 2 more papers. Tokens you use count for 30 days, then you get them back.",
    );
  });

  it("says one paper as one, and when there may be too little for any", () => {
    activity.lines = [line({ use: "paper", tokens: 500 })];
    show({ split: SPLIT });
    expect(screen.getByTestId("ai-usage-note").textContent).toMatch(/^Enough left for about 1 more paper\. /);
    activity.lines = [line({ use: "paper", tokens: 700 })];
    show({ split: SPLIT });
    expect(screen.getAllByTestId("ai-usage-note")[1].textContent).toMatch(
      /^There may not be enough left for another paper\. /,
    );
  });

  it("says what will be here when nothing was used", () => {
    show({ usedTokens: 0, split: [] });
    expect(screen.queryAllByTestId("ai-usage-part")).toHaveLength(0);
    expect(screen.getByTestId("ai-usage-note").textContent).toBe(
      "Printing a paper or chatting with Brainstorm uses tokens. You'll see where they go here.",
    );
  });

  it("splits what was used where there is no limit", () => {
    show({ limitTokens: null, split: SPLIT });
    expect(screen.getByRole("img", { name: "Observer papers 300, Chats 80, Writing help 20 tokens" })).toBeTruthy();
    expect(screen.getByTestId("ai-usage-note").textContent).toBe("No limit on Free.");
  });
});
