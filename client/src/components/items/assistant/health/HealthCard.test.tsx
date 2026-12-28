import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { HealthCheck } from "@/lib/accountHealth";

const testSending = vi.hoisted(() => vi.fn());
vi.mock("@/services/assistant/health", () => ({ testSending }));
import { HealthCard } from "./HealthCard";

const relay = (level: HealthCheck["level"], over: Partial<HealthCheck> = {}): HealthCheck => ({
  id: "relay:wss://a.test/",
  area: "found",
  level,
  title: "a.test",
  detail: "What it did.",
  on: { list: "relays", url: "wss://a.test/" },
  ...over,
});
const BACKUP: HealthCheck = {
  id: "backup",
  area: "safety",
  level: "fix",
  urgent: true,
  title: "Your key isn't backed up",
  detail: "Only here.",
  page: "settings-backup",
};
const show = (checks: HealthCheck[], onEntry = vi.fn()) => {
  render(<HealthCard me="m" entry={{ kind: "health", read: { checks, at: 1 } }} onEntry={onEntry} onOpen={vi.fn()} />);
  return onEntry;
};

describe("HealthCard", () => {
  beforeEach(() => {
    testSending.mockReset();
  });

  it("shows what is wrong with where to fix it, and folds away what is fine", () => {
    show([BACKUP, relay("ok")]);
    expect(screen.getByTestId("assistant-health").dataset.verdict).toBe("urgent");
    expect(screen.getByRole("link").getAttribute("href")).toMatch(/^\/settings/);
    expect(screen.getByTestId("assistant-health-fine").textContent).toMatch(/1 check is fine/);
    expect(screen.queryByTestId("assistant-health-test")).toBeNull();
  });

  it("says of one the list does without that it can just go", () => {
    show([relay("fix", { down: true, removable: true }), relay("ok", { id: "b" })]);
    expect(screen.getByText(/stays that way, remove it/)).toBeTruthy();
    expect(screen.getByText("Ask here to remove it.")).toBeTruthy();
  });

  it("tests sending only when pressed, says what goes, and shows what came of it", async () => {
    const read = { checks: [relay("ok")], at: 2, testedAt: 2 };
    testSending.mockResolvedValue(read);
    const onEntry = show([relay("unknown", { untested: true })]);
    expect(testSending).not.toHaveBeenCalled();
    expect(screen.getByText(/Your relays get your latest profile/)).toBeTruthy();
    expect(screen.queryByText(/two tiny files/)).toBeNull();
    fireEvent.click(screen.getByTestId("assistant-health-test"));
    await waitFor(() => expect(onEntry).toHaveBeenCalledWith({ kind: "health", read }));
    expect(testSending).toHaveBeenCalledWith("m", ["relays"]);
  });

  it("names every list it sends to, also those tested before, and can test again", () => {
    const files = relay("ok", { id: "file", on: { list: "file-servers", url: "https://f.test" } });
    const read = { checks: [relay("unknown", { untested: true }), files], at: 2, testedAt: 1 };
    render(<HealthCard me="m" entry={{ kind: "health", read }} onEntry={vi.fn()} onOpen={vi.fn()} />);
    expect(screen.getByText(/two tiny files/)).toBeTruthy();
    expect(screen.getByTestId("assistant-health-test").textContent).toBe("Test again");
  });

  it("says so when the test couldn't be run", async () => {
    testSending.mockRejectedValue(new Error("x"));
    show([relay("unknown", { untested: true })]);
    fireEvent.click(screen.getByTestId("assistant-health-test"));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});
