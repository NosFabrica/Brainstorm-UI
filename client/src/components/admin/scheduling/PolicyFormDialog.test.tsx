import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { SchedulingItem } from "@/services/api";
import { PolicyFormDialog } from "./PolicyFormDialog";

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

describe("PolicyFormDialog", () => {
  it("submits a full body in create mode with computed seconds", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PolicyFormDialog open mode="create" onOpenChange={() => {}} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Hourly" } });
    fireEvent.change(screen.getByLabelText("Recalculation interval"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Interval unit"), { target: { value: "3600" } });
    fireEvent.click(screen.getByRole("button", { name: /create/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({
      name: "Hourly",
      schedule_interval_seconds: 3600,
      priority: 0,
      enabled: true,
      is_default: false,
      is_public: false,
      support_included: false,
      score_tuning_included: false,
      manual_quota_limit: 20,
      manual_quota_window_seconds: 604800,
      ai_token_limit: null,
      ai_token_window_seconds: 2592000,
    });
  });

  it("submits only the changed fields in edit mode", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PolicyFormDialog open mode="edit" initial={DAILY} onOpenChange={() => {}} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Renamed" });
  });

  // A policy is off the pricing page until someone says otherwise (the server
  // defaults it off), and until this control existed nobody could say so.
  it("offers the public choice, off by default, and sends it when it is made", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PolicyFormDialog open mode="create" onOpenChange={() => {}} onSubmit={onSubmit} />);

    const toggle = screen.getByLabelText("Public");
    expect(toggle).not.toBeChecked();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Priority" } });
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /create/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ is_public: true });
  });

  it("sends the public change on its own, and nothing when it is untouched", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const first = render(
      <PolicyFormDialog open mode="edit" initial={DAILY} onOpenChange={() => {}} onSubmit={onSubmit} />,
    );
    fireEvent.click(screen.getByLabelText("Public"));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ is_public: true });

    // A server too old to report it must not be told it changed.
    onSubmit.mockClear();
    first.unmount();
    render(
      <PolicyFormDialog open mode="edit" initial={{ ...DAILY, id: 3 }} onOpenChange={() => {}} onSubmit={onSubmit} />,
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Renamed" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ name: "Renamed" });
  });

  it("shows a policy that is already public as public", () => {
    render(
      <PolicyFormDialog
        open
        mode="edit"
        initial={{ ...DAILY, is_public: true }}
        onOpenChange={() => {}}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Public")).toBeChecked();
  });

  it("toggles priority support, sending only that change", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PolicyFormDialog open mode="edit" initial={DAILY} onOpenChange={() => {}} onSubmit={onSubmit} />);

    const toggle = screen.getByLabelText("Includes priority support");
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ support_included: true });
  });

  it("toggles score tuning, sending only that change", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PolicyFormDialog open mode="edit" initial={DAILY} onOpenChange={() => {}} onSubmit={onSubmit} />);

    const toggle = screen.getByLabelText("Includes score tuning");
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith({ score_tuning_included: true });
  });

  it("shows a policy that already includes score tuning as ticked", () => {
    render(
      <PolicyFormDialog
        open
        mode="edit"
        initial={{ ...DAILY, score_tuning_included: true }}
        onOpenChange={() => {}}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Includes score tuning")).toBeChecked();
  });

  it("shows a policy that already includes support as ticked", () => {
    render(
      <PolicyFormDialog
        open
        mode="edit"
        initial={{ ...DAILY, support_included: true }}
        onOpenChange={() => {}}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Includes priority support")).toBeChecked();
  });

  it("rejects a priority outside 0–10", async () => {
    const onSubmit = vi.fn();
    render(<PolicyFormDialog open mode="create" onOpenChange={() => {}} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "X" } });
    fireEvent.change(screen.getByLabelText("Recalculation interval"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "11" } });
    fireEvent.click(screen.getByRole("button", { name: /create/i }));

    expect(await screen.findByText(/priority must be between 0 and 10/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("blocks submit and shows an error when the name is empty", async () => {
    const onSubmit = vi.fn();
    render(<PolicyFormDialog open mode="create" onOpenChange={() => {}} onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("Recalculation interval"), { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: /create/i }));

    expect(await screen.findByText(/name is required/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  describe("Brainstorm AI allowance", () => {
    const METERED: SchedulingItem = { ...DAILY, ai_token_limit: 200000, ai_token_window_seconds: 2592000 };

    function save() {
      fireEvent.click(screen.getByRole("button", { name: /save/i }));
    }

    it("starts a new policy with no limit over 30 days", () => {
      render(<PolicyFormDialog open mode="create" onOpenChange={() => {}} onSubmit={vi.fn()} />);
      expect(screen.getByLabelText("AI token limit")).toHaveValue(null);
      expect(screen.getByLabelText("AI token limit")).toHaveAttribute("placeholder", "No limit");
      expect(screen.getByLabelText("AI window")).toHaveValue(30);
      expect(screen.getByLabelText("AI window unit")).toHaveValue("86400");
      expect(screen.getByText(/0 turns Brainstorm AI off/)).toBeInTheDocument();
    });

    it("creates a policy with a limit and a window in hours", async () => {
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(<PolicyFormDialog open mode="create" onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pro" } });
      fireEvent.change(screen.getByLabelText("AI token limit"), { target: { value: "500000" } });
      fireEvent.change(screen.getByLabelText("AI window"), { target: { value: "12" } });
      fireEvent.change(screen.getByLabelText("AI window unit"), { target: { value: "3600" } });
      fireEvent.click(screen.getByRole("button", { name: /create/i }));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit.mock.calls[0][0]).toMatchObject({ ai_token_limit: 500000, ai_token_window_seconds: 43200 });
    });

    it("sends 0 as 0: no AI, not no limit", async () => {
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(<PolicyFormDialog open mode="edit" initial={METERED} onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("AI token limit"), { target: { value: "0" } });
      save();
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit).toHaveBeenCalledWith({ ai_token_limit: 0 });
    });

    it("sends an explicit null when the limit is cleared", async () => {
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(<PolicyFormDialog open mode="edit" initial={METERED} onOpenChange={() => {}} onSubmit={onSubmit} />);
      expect(screen.getByLabelText("AI token limit")).toHaveValue(200000);
      fireEvent.change(screen.getByLabelText("AI token limit"), { target: { value: "" } });
      save();
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit).toHaveBeenCalledWith({ ai_token_limit: null });
    });

    it("sends only the window when only the window changes", async () => {
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(<PolicyFormDialog open mode="edit" initial={METERED} onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("AI window"), { target: { value: "7" } });
      save();
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit).toHaveBeenCalledWith({ ai_token_window_seconds: 604800 });
    });

    it("shows a policy that has AI off as 0", () => {
      render(
        <PolicyFormDialog
          open
          mode="edit"
          initial={{ ...METERED, ai_token_limit: 0 }}
          onOpenChange={() => {}}
          onSubmit={vi.fn()}
        />,
      );
      expect(screen.getByLabelText("AI token limit")).toHaveValue(0);
    });

    // DAILY has neither field, as a server older than the gateway sends it.
    it("tells a server that reports no AI fields nothing about them", async () => {
      const onSubmit = vi.fn().mockResolvedValue(undefined);
      render(<PolicyFormDialog open mode="edit" initial={DAILY} onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Renamed" } });
      save();
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      expect(onSubmit).toHaveBeenCalledWith({ name: "Renamed" });
    });

    it.each([
      ["-1", /whole number of tokens/],
      ["2147483648", /at most 2,147,483,647 tokens/i],
    ])("refuses a limit of %s", async (value, message) => {
      const onSubmit = vi.fn();
      render(<PolicyFormDialog open mode="edit" initial={METERED} onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("AI token limit"), { target: { value } });
      save();
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });

    // A number field's own step check stops a fraction before the form's does.
    it("doesn't send a fractional limit", async () => {
      const onSubmit = vi.fn();
      render(<PolicyFormDialog open mode="edit" initial={METERED} onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("AI token limit"), { target: { value: "1.5" } });
      save();
      await new Promise((r) => setTimeout(r, 20));
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("refuses an empty or too-long window", async () => {
      const onSubmit = vi.fn();
      render(<PolicyFormDialog open mode="edit" initial={METERED} onOpenChange={() => {}} onSubmit={onSubmit} />);
      fireEvent.change(screen.getByLabelText("AI window"), { target: { value: "0" } });
      save();
      expect(await screen.findByText(/window must be at least 1 second/i)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("AI window"), { target: { value: "30000" } });
      save();
      expect(await screen.findByText(/window must be under 68 years/i)).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    });
  });
});
