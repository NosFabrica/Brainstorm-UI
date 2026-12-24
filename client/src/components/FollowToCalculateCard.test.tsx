import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";

import { renderWithProviders } from "@/test/utils";
import { scoringNotice } from "@/lib/scoringStart";

const PUBKEY = "a".repeat(64);

const toast = vi.fn();
const trigger = vi.fn(async (..._a: unknown[]): Promise<{ status: string }> => ({ status: "queued" }));
const followPubkeys = vi.fn(
  async (_pks: string[], _opts?: { allowFromScratch?: boolean }): Promise<Record<string, unknown>> => ({
    success: true,
  }),
);

vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: PUBKEY, npub: "npub1lira", displayName: "Lira" }),
}));
vi.mock("@/services/socialActions", () => ({
  followPubkeys: (...a: unknown[]) => followPubkeys(...(a as [string[]])),
  recoverFollowListFromRelay: vi.fn(async () => ({ found: false })),
}));
vi.mock("@/services/trustAnchor", () => ({
  triggerScoringAndAnchor: (...a: unknown[]) => trigger(...a),
  publishBrainstormTrustAnchor: vi.fn(async () => ({ status: "success" })),
  checkExistingTrustProvider: vi.fn(async () => "none"),
}));
vi.mock("@/hooks/useSelf", () => ({
  useSelfHistory: () => ({ data: undefined, isSuccess: false }),
}));
vi.mock("@/lib/nip85Activation", () => ({ isNip85Activated: () => false }));
const suggestProfiles = vi.fn(
  async (_q: string, _params: { pov: string }, _opts?: { limit?: number }) => [] as { pubkey: string }[],
);
vi.mock("@/services/search", () => ({
  HOUSE_POV: "nosfabrica",
  suggestProfiles: (q: string, params: { pov: string }, opts?: { limit?: number }) => suggestProfiles(q, params, opts),
}));
vi.mock("@/services/nostr", async () => ({
  ...(await import("@/test/fakeNostr")).nostrReadDefaults,
  fetchProfileMap: vi.fn(async () => new Map()),
  SEED_FOLLOW_HEX: "b".repeat(64),
}));
vi.mock("@/components/PersonRow", () => ({
  PersonRow: ({ person }: { person: { pubkey: string } }) => <div data-testid={`row-${person.pubkey.slice(0, 8)}`} />,
}));

import { FollowToCalculateCard } from "./FollowToCalculateCard";

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  followPubkeys.mockResolvedValue({ success: true, followList: Promise.resolve("ingested") });
  trigger.mockResolvedValue({ status: "queued" });
});

describe("after the follows are saved", () => {
  it("a queued run says it's calculating", async () => {
    renderWithProviders(<FollowToCalculateCard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Calculating — about 5 minutes." })),
    );
  });

  it("asks for no calculation until the server has the follows", async () => {
    let take!: (delivery: string) => void;
    followPubkeys.mockResolvedValue({ success: true, followList: new Promise((resolve) => (take = resolve)) });
    renderWithProviders(<FollowToCalculateCard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));
    await waitFor(() => expect(followPubkeys).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(trigger).not.toHaveBeenCalled();

    take("ingested");
    await waitFor(() => expect(trigger).toHaveBeenCalled());
  });

  it("follows the server didn't take in: no trigger, scores left to start on their own", async () => {
    followPubkeys.mockResolvedValue({ success: true, followList: Promise.resolve("notIngested") });
    renderWithProviders(<FollowToCalculateCard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: "Your scores will start automatically." }),
      ),
    );
    expect(trigger).not.toHaveBeenCalled();
  });

  it("picks all already followed: nothing new reached the server, so no trigger", async () => {
    followPubkeys.mockResolvedValue({ success: true, followList: Promise.resolve("unchanged") });
    const onDone = vi.fn();
    renderWithProviders(<FollowToCalculateCard onDone={onDone} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ status: "followsNotReady" }));
    expect(trigger).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(scoringNotice({ status: "followsNotReady" }));
  });

  it("tells the dashboard what the trigger came to, so only a queued run reads as calculating", async () => {
    const onDone = vi.fn();
    renderWithProviders(<FollowToCalculateCard onDone={onDone} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith({ status: "queued" }));
  });

  it.each([[{ status: "tooRecent" }], [{ status: "rateLimited" }], [{ status: "failed", message: "nope" }]])(
    "a run that didn't start (%o) reaches the dashboard as such, and the card is usable again",
    async (start) => {
      trigger.mockResolvedValue(start);
      const onDone = vi.fn();
      renderWithProviders(<FollowToCalculateCard onDone={onDone} />);
      fireEvent.click(screen.getByTestId("follow-card-commit"));
      await waitFor(() => expect(onDone).toHaveBeenCalledWith(start));
      expect(screen.getByTestId("follow-card-commit")).not.toBeDisabled();
    },
  );

  it("never marks a calculation itself; a refused run leaves no Calculating behind", async () => {
    trigger.mockResolvedValue({ status: "tooRecent" });
    renderWithProviders(<FollowToCalculateCard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() => expect(trigger).toHaveBeenCalled());
    expect(localStorage.getItem(`brainstorm_calc_triggered_at:${PUBKEY}`)).toBeNull();
  });

  it("a run the server can't start yet says the scores will start on their own", async () => {
    trigger.mockResolvedValue({ status: "followsNotReady" });
    renderWithProviders(<FollowToCalculateCard onDone={vi.fn()} />);
    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "Your follows are on their way",
        description: "Your scores will start automatically.",
      }),
    );
    expect(JSON.stringify(toast.mock.calls)).not.toMatch(/calculating/i);
  });
});

/**
 * The from-scratch confirmation, end to end from the card: `followPubkeys`
 * refusing with `needsBaseConfirmation` must surface the dialog rather than a
 * generic failure, and only an explicit confirm may retry with
 * `allowFromScratch` — cancel leaves everything unpublished.
 */
describe("the first-follow-list confirmation", () => {
  it("opens the dialog instead of toasting a failure", async () => {
    followPubkeys.mockResolvedValue({ success: false, needsBaseConfirmation: true, error: "unconfirmed" });
    const onDone = vi.fn();
    renderWithProviders(<FollowToCalculateCard onDone={onDone} />);

    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() => expect(screen.getByTestId("dialog-confirm-new-follow-list")).toBeInTheDocument());
    expect(onDone).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
  });

  it("confirm retries with allowFromScratch and completes the flow", async () => {
    followPubkeys.mockResolvedValueOnce({ success: false, needsBaseConfirmation: true, error: "unconfirmed" });
    const onDone = vi.fn();
    renderWithProviders(<FollowToCalculateCard onDone={onDone} />);

    fireEvent.click(screen.getByTestId("follow-card-commit"));
    await waitFor(() => expect(screen.getByTestId("dialog-confirm-new-follow-list")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("button-new-follow-list-confirm"));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(followPubkeys).toHaveBeenLastCalledWith(expect.any(Array), { allowFromScratch: true });
  });

  it("cancel closes the dialog and publishes nothing", async () => {
    followPubkeys.mockResolvedValue({ success: false, needsBaseConfirmation: true, error: "unconfirmed" });
    const onDone = vi.fn();
    renderWithProviders(<FollowToCalculateCard onDone={onDone} />);

    fireEvent.click(screen.getByTestId("follow-card-commit"));
    await waitFor(() => expect(screen.getByTestId("dialog-confirm-new-follow-list")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("button-new-follow-list-cancel"));

    await waitFor(() => expect(screen.queryByTestId("dialog-confirm-new-follow-list")).not.toBeInTheDocument());
    expect(followPubkeys).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a plain success never shows the dialog", async () => {
    const onDone = vi.fn();
    renderWithProviders(<FollowToCalculateCard onDone={onDone} />);

    fireEvent.click(screen.getByTestId("follow-card-commit"));

    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(screen.queryByTestId("dialog-confirm-new-follow-list")).not.toBeInTheDocument();
    expect(followPubkeys).toHaveBeenCalledWith(expect.any(Array), undefined);
  });
});

describe("search", () => {
  it("suggests people the way the main search box does, from the house Perspective", async () => {
    const FOUND = "c".repeat(64);
    suggestProfiles.mockResolvedValue([{ pubkey: FOUND }]);
    renderWithProviders(<FollowToCalculateCard onDone={vi.fn()} />);

    fireEvent.change(screen.getByTestId("follow-card-search"), { target: { value: "lira" } });

    expect(await screen.findByTestId(`row-${FOUND.slice(0, 8)}`)).toBeInTheDocument();
    expect(suggestProfiles).toHaveBeenCalledWith("lira", { pov: "nosfabrica" }, { limit: 12 });
  });
});
