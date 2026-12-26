// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import type { AiUsage } from "@/lib/aiUsage";
import { AiUsageCard } from "./AiUsageCard";

let state: { usage: AiUsage | null; available: boolean; isLoading: boolean; isError: boolean; isFetching: boolean };
const refetch = vi.fn();
vi.mock("@/hooks/useAiUsage", () => ({ useAiUsage: () => ({ ...state, refetch }) }));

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
  beforeEach(() => refetch.mockReset());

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
