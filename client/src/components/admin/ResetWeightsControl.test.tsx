import { describe, it, expect, vi, afterEach } from "vitest";
import { screen, fireEvent, waitFor } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { apiClient } from "@/services/api";
import { ResetWeightsControl } from "./ResetWeightsControl";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));

const PK = "a".repeat(64);

afterEach(() => {
  vi.restoreAllMocks();
  toast.mockClear();
});

describe("ResetWeightsControl", () => {
  it("resets the account's weights on confirm and says what it was on", async () => {
    const spy = vi.spyOn(apiClient, "resetScoreSettings").mockResolvedValue({
      pubkey: PK,
      preset_before: "CUSTOM",
      had_custom_weights: true,
      preset: "DEFAULT",
    });
    const onOpenChange = vi.fn();

    renderWithProviders(<ResetWeightsControl pubkey={PK} open onOpenChange={onOpenChange} />);
    expect(screen.getByText(/algorithm is left as it is/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /reset weights/i }));

    await waitFor(() => expect(spy).toHaveBeenCalledWith(PK));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Weights reset to Default",
        description: expect.stringMatching(/was on Custom; custom weights removed/),
      }),
    );
  });

  it("shows the backend reason and keeps the dialog open on failure", async () => {
    vi.spyOn(apiClient, "resetScoreSettings").mockRejectedValue(new Error("No such account"));
    const onOpenChange = vi.fn();

    renderWithProviders(<ResetWeightsControl pubkey={PK} open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole("button", { name: /reset weights/i }));

    expect(await screen.findByText(/No such account/i)).toBeInTheDocument();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});
