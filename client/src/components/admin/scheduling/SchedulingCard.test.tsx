import { describe, it, expect, vi, afterEach } from "vitest";
import { act, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { apiClient, type SchedulingItem } from "@/services/api";
import { SchedulingCard } from "./SchedulingCard";
import { Toaster } from "@/components/ui/toaster";

// The enriched assigned-users list + AssignUsersDialog resolve kind-0 profiles
// and search Nostr over relays — stub those so tests stay offline/deterministic.
// Plain functions, not vi.fn(): the factory runs once, so afterEach's
// restoreAllMocks would strip a vi.fn()'s implementation for every later test.
vi.mock("@/services/nostr", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/nostr")>();
  return {
    ...actual,
    fetchProfileMap: async () => new Map(),
    searchNostrProfiles: async () => [],
  };
});

const WEEKLY: SchedulingItem = {
  id: 1,
  name: "Weekly",
  schedule_interval_seconds: 604800,
  priority: 0,
  enabled: true,
  is_default: true,
  manual_quota_limit: 20,
  manual_quota_window_seconds: 604800,
};
const DAILY: SchedulingItem = {
  id: 2,
  name: "Daily",
  schedule_interval_seconds: 86400,
  priority: 10,
  enabled: true,
  is_default: false,
  manual_quota_limit: 20,
  manual_quota_window_seconds: 86400,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SchedulingCard", () => {
  it("renders a row per policy", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([WEEKLY, DAILY]);

    renderWithProviders(<SchedulingCard active />);

    expect(await screen.findByText("Weekly")).toBeInTheDocument();
    expect(screen.getByText("Daily")).toBeInTheDocument();
  });

  it("marks only the default policy with a 'Default' badge", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([WEEKLY, DAILY]);

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Weekly");

    const badges = screen.getAllByText("Default");
    expect(badges).toHaveLength(1);
    // the badge sits in the same row as the default policy's name
    expect(badges[0].closest("tr")).toHaveTextContent("Weekly");
  });

  it("says which policies may be sold, and warns where a paid one may not", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([
      { ...WEEKLY, is_public: true },
      { ...DAILY, is_public: false },
    ]);

    renderWithProviders(<SchedulingCard active />);

    await screen.findByText("Weekly");
    expect(screen.getByTestId(`policy-public-${WEEKLY.id}`)).toBeInTheDocument();
    expect(screen.queryByTestId(`policy-public-${DAILY.id}`)).toBeNull();
  });

  it("marks the policies that include priority support", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([{ ...WEEKLY, support_included: true }, DAILY]);

    renderWithProviders(<SchedulingCard active />);

    await screen.findByText("Weekly");
    expect(screen.getByTestId(`policy-support-${WEEKLY.id}`)).toHaveTextContent("Support");
    expect(screen.queryByTestId(`policy-support-${DAILY.id}`)).toBeNull();
  });

  it("marks the policies that include score tuning", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([{ ...WEEKLY, score_tuning_included: true }, DAILY]);

    renderWithProviders(<SchedulingCard active />);

    await screen.findByText("Weekly");
    expect(screen.getByTestId(`policy-tuning-${WEEKLY.id}`)).toHaveTextContent("Tuning");
    expect(screen.queryByTestId(`policy-tuning-${DAILY.id}`)).toBeNull();
  });

  it("renders the schedule interval human-readable", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([WEEKLY, DAILY]);

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Weekly");

    expect(screen.getByText("Weekly").closest("tr")).toHaveTextContent("7d");
    expect(screen.getByText("Daily").closest("tr")).toHaveTextContent("1d");
  });

  it("renders priority, manual quota and enabled state per policy", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([DAILY]);

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const row = screen.getByText("Daily").closest("tr");

    expect(row).toHaveTextContent("10"); // priority
    expect(row).toHaveTextContent("20 / 1d"); // manual quota limit / window
    expect(row).toHaveTextContent(/enabled/i);
  });

  it("shows each policy's Brainstorm AI allowance", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([
      { ...DAILY, id: 11, name: "Metered", ai_token_limit: 200000, ai_token_window_seconds: 2592000 },
      { ...DAILY, id: 12, name: "Open", ai_token_limit: null, ai_token_window_seconds: 2592000 },
      { ...DAILY, id: 13, name: "Free", ai_token_limit: 0, ai_token_window_seconds: 2592000 },
      { ...DAILY, id: 14, name: "Old server" },
    ]);

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Metered");

    expect(screen.getByTestId("policy-ai-11")).toHaveTextContent("200K tokens / 30d");
    expect(screen.getByTestId("policy-ai-12")).toHaveTextContent("No limit");
    expect(screen.getByTestId("policy-ai-13")).toHaveTextContent("Off");
    expect(screen.getByTestId("policy-ai-14")).toHaveTextContent("—");
  });

  it("shows an empty state when there are no policies", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([]);

    renderWithProviders(<SchedulingCard active />);

    expect(await screen.findByText(/no scheduling policies/i)).toBeInTheDocument();
  });

  it("shows a loading state while policies are fetching", () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockReturnValue(new Promise(() => {}));

    renderWithProviders(<SchedulingCard active />);

    expect(screen.getByText(/loading/i)).toBeInTheDocument();
  });

  it("shows an error state with a retry that refetches", async () => {
    const spy = vi
      .spyOn(apiClient, "getSchedulingPolicies")
      .mockRejectedValueOnce(new Error("nope"))
      .mockResolvedValueOnce([WEEKLY]);

    renderWithProviders(<SchedulingCard active />);

    expect(await screen.findByText(/failed to load/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));

    expect(await screen.findByText("Weekly")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("creates a policy via the New Policy dialog and refreshes the list", async () => {
    const created: SchedulingItem = {
      id: 3,
      name: "Hourly",
      schedule_interval_seconds: 3600,
      priority: 0,
      enabled: true,
      is_default: false,
      manual_quota_limit: 20,
      manual_quota_window_seconds: 604800,
    };
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValueOnce([WEEKLY]).mockResolvedValue([WEEKLY, created]);
    const createSpy = vi.spyOn(apiClient, "createSchedulingPolicy").mockResolvedValue(created);

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Weekly");

    fireEvent.click(screen.getByRole("button", { name: /new policy/i }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hourly" } });
    fireEvent.change(screen.getByLabelText("Recalculation interval"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Interval unit"), { target: { value: "3600" } });
    fireEvent.click(screen.getByRole("button", { name: /create policy/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalledTimes(1));
    expect(createSpy.mock.calls[0][0]).toMatchObject({ name: "Hourly", schedule_interval_seconds: 3600 });
    expect(await screen.findByText("Hourly")).toBeInTheDocument();
  });

  it("edits a policy via the row Edit action, sending only changed fields", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies")
      .mockResolvedValueOnce([DAILY])
      .mockResolvedValue([{ ...DAILY, name: "Renamed" }]);
    const updateSpy = vi.spyOn(apiClient, "updateSchedulingPolicy").mockResolvedValue({ ...DAILY, name: "Renamed" });

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");

    fireEvent.click(screen.getByRole("button", { name: /edit/i }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith(2, { name: "Renamed" }));
    expect(await screen.findByText("Renamed")).toBeInTheDocument();
  });

  it("toggles enabled from the row switch", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies")
      .mockResolvedValueOnce([DAILY])
      .mockResolvedValue([{ ...DAILY, enabled: false }]);
    const updateSpy = vi.spyOn(apiClient, "updateSchedulingPolicy").mockResolvedValue({ ...DAILY, enabled: false });

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const row = screen.getByText("Daily").closest("tr")!;

    fireEvent.click(within(row).getByRole("switch"));

    await waitFor(() => expect(updateSpy).toHaveBeenCalledWith(2, { enabled: false }));
  });

  it("sends a quick double toggle one PATCH at a time, ending on the last intent", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([DAILY]);
    const answers: Array<() => void> = [];
    const updateSpy = vi
      .spyOn(apiClient, "updateSchedulingPolicy")
      .mockImplementation((_id, body) => new Promise((r) => answers.push(() => r({ ...DAILY, ...body }))));

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const row = screen.getByText("Daily").closest("tr")!;

    fireEvent.click(within(row).getByRole("switch"));
    fireEvent.click(within(row).getByRole("switch"));

    // The second waits for the first: two in flight could land in either order.
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(1));
    expect(updateSpy).toHaveBeenLastCalledWith(2, { enabled: false });
    expect(within(row).getByRole("switch")).toHaveAttribute("aria-checked", "true");
    await act(async () => answers[0]());
    await waitFor(() => expect(updateSpy).toHaveBeenCalledTimes(2));
    expect(updateSpy).toHaveBeenLastCalledWith(2, { enabled: true });
    await act(async () => answers[1]());
    expect(updateSpy).toHaveBeenCalledTimes(2);
  });

  it("reverts the enabled toggle when the update fails", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([DAILY]);
    vi.spyOn(apiClient, "updateSchedulingPolicy").mockRejectedValue(new Error("nope"));

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const row = screen.getByText("Daily").closest("tr")!;

    fireEvent.click(within(row).getByRole("switch"));

    await waitFor(() => expect(within(row).getByRole("switch")).toHaveAttribute("aria-checked", "true"));
  });

  it("disables Delete for the default policy only", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([WEEKLY, DAILY]);

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Weekly");
    const weeklyRow = screen.getByText("Weekly").closest("tr")!;
    const dailyRow = screen.getByText("Daily").closest("tr")!;

    expect(within(weeklyRow).getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(within(dailyRow).getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("deletes a non-default policy after confirmation", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValueOnce([WEEKLY, DAILY]).mockResolvedValue([WEEKLY]);
    const delSpy = vi.spyOn(apiClient, "deleteSchedulingPolicy").mockResolvedValue();

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const dailyRow = screen.getByText("Daily").closest("tr")!;
    fireEvent.click(within(dailyRow).getByRole("button", { name: "Delete" }));

    fireEvent.click(screen.getByRole("button", { name: "Delete policy" }));

    await waitFor(() => expect(delSpy).toHaveBeenCalledWith(2));
    await waitFor(() => expect(screen.queryByText("Daily")).not.toBeInTheDocument());
  });

  it("surfaces the 409 reason when deletion is blocked", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([WEEKLY, DAILY]);
    vi.spyOn(apiClient, "deleteSchedulingPolicy").mockRejectedValue(
      new Error("Policy is assigned to users; reassign them first"),
    );

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const dailyRow = screen.getByText("Daily").closest("tr")!;
    fireEvent.click(within(dailyRow).getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete policy" }));

    expect(await screen.findByText(/assigned to users/i)).toBeInTheDocument();
  });

  it("expands a row to show its assigned users inline", async () => {
    const A = "a".repeat(64);
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([DAILY]);
    vi.spyOn(apiClient, "getSchedulingPolicyUsers").mockResolvedValue({
      items: [{ pubkey: A, last_time_published_graperank: null }],
      total: 1,
      page: 1,
      size: 20,
      pages: 1,
    });

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const row = screen.getByText("Daily").closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: /manage/i }));

    // enriched list shows the assigned count and a user row (name falls back to
    // "Unknown" when no kind-0 profile resolves in the test env)
    expect(await screen.findByText(/1 total/i)).toBeInTheDocument();
    expect(await screen.findByText("Unknown")).toBeInTheDocument();
  });

  async function moveToDefault(landsOn: { scheduling_id: number; scheduling_name: string }) {
    const A = "a".repeat(64);
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([WEEKLY, DAILY]);
    vi.spyOn(apiClient, "getSchedulingPolicyUsers").mockResolvedValue({
      items: [{ pubkey: A, last_time_published_graperank: null }],
      total: 1,
      page: 1,
      size: 20,
      pages: 1,
    });
    const assign = vi.spyOn(apiClient, "assignUserScheduling").mockResolvedValue(undefined);
    const release = vi.spyOn(apiClient, "clearUserSchedulingOverride").mockResolvedValue({ pubkey: A, ...landsOn });

    renderWithProviders(
      <>
        <SchedulingCard active />
        <Toaster />
      </>,
    );
    const row = (await screen.findByText("Daily")).closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: /manage/i }));
    fireEvent.click(await screen.findByRole("button", { name: "Move to default tier" }));
    fireEvent.click(await screen.findByRole("button", { name: "Move to Weekly" }));
    await waitFor(() => expect(release).toHaveBeenCalledWith(A));
    return { assign };
  }

  it("moves a user to the default tier by releasing them, never by an admin assign", async () => {
    const { assign } = await moveToDefault({ scheduling_id: WEEKLY.id, scheduling_name: "Weekly" });

    expect(assign).not.toHaveBeenCalled();
    expect(await screen.findByText("Moved to Weekly")).toBeInTheDocument();
  });

  it("says so when billing put a paying subscriber straight back", async () => {
    await moveToDefault({ scheduling_id: DAILY.id, scheduling_name: "Daily" });

    expect(await screen.findByText("Still on Daily")).toBeInTheDocument();
  });

  it("opens the Assign-users dialog (with paste box) from an expanded row", async () => {
    vi.spyOn(apiClient, "getSchedulingPolicies").mockResolvedValue([DAILY]);
    vi.spyOn(apiClient, "getSchedulingPolicyUsers").mockResolvedValue({
      items: [],
      total: 0,
      page: 1,
      size: 20,
      pages: 1,
    });

    renderWithProviders(<SchedulingCard active />);
    await screen.findByText("Daily");
    const row = screen.getByText("Daily").closest("tr")!;
    fireEvent.click(within(row).getByRole("button", { name: /manage/i }));

    fireEvent.click(await screen.findByRole("button", { name: /add users/i }));
    expect(await screen.findByText(/assign users to/i)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("assign-paste-toggle"));
    expect(await screen.findByLabelText(/pubkeys/i)).toBeInTheDocument();
  });
});
