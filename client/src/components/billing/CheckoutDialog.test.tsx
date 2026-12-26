// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, fireEvent, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { CheckoutDialog } from "./CheckoutDialog";
import type { BillingPlan } from "@/services/subscription";

// Offline: the plans list (GET /billing/plans); these tests hand the dialog its plan.
vi.mock("@/services/subscription", async (orig) => ({
  ...(await orig<typeof import("@/services/subscription")>()),
  fetchPlans: async () => [],
}));

const PUBKEY = "a".repeat(64);

vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => true }));
vi.mock("@/hooks/useHasAccount", () => ({ useHasAccount: () => true }));
const me = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () =>
    me.signedIn ? { pubkey: "a".repeat(64), name: "Test", npub: "npub1test", picture: null, nip05: null } : null,
}));
const poll = vi.hoisted(() => vi.fn());
vi.mock("@/lib/checkoutPoll", async (orig) => ({
  ...(await orig<typeof import("@/lib/checkoutPoll")>()),
  startCheckoutPoll: (...args: unknown[]) => poll(...args),
}));

const PLAN: BillingPlan = {
  policyId: 2,
  policyName: "Priority",
  scheduleIntervalSeconds: 7 * 86_400,
  isDefault: false,
  planId: "019e",
  planName: "Monthly",
  billingInterval: "monthly",
  amountMinor: 200,
  currency: "USD",
  checkoutUrl: "https://vault.example/signup/svc/plan?redirect_uri=x",
  description: null,
  features: null,
  notIncluded: null,
};

describe("CheckoutDialog", () => {
  beforeEach(() => {
    localStorage.clear();
    me.signedIn = true;
    poll.mockClear();
    window.history.replaceState({}, "", "/");
  });

  // A signed-out visitor on /pricing has nobody to bind the payment to. They
  // were told payments aren't set up, and a click started a ten-minute poll with
  // nothing open.
  it("asks a signed-out visitor to sign in, and opens and polls nothing", () => {
    me.signedIn = false;
    window.history.replaceState({}, "", "/pricing");
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderWithProviders(<CheckoutDialog open onOpenChange={() => {}} plan={PLAN} />);

    expect(screen.queryByTestId("checkout-unconfigured")).toBeNull();
    const signIn = screen.getByTestId("checkout-sign-in");
    expect(within(signIn).getByRole("link")).toHaveAttribute("href", "/login?next=%2Fpricing");

    fireEvent.click(screen.getByTestId("plan-cta-0"));
    expect(open).not.toHaveBeenCalled();
    expect(poll).not.toHaveBeenCalled();
    expect(screen.queryByTestId("button-check-again")).toBeNull();
    open.mockRestore();
  });

  // Payments are live: the last screen before Flash is where agreeing to the
  // Terms means something. The documents open beside the dialog, not over it,
  // so reading them doesn't cost the buyer their place.
  it("says continuing means agreeing to the Terms of Use and Privacy Notice, and leaves the small print as it was", () => {
    renderWithProviders(<CheckoutDialog open onOpenChange={() => {}} plan={PLAN} />);
    const dialog = screen.getByTestId("checkout-dialog");

    expect(dialog.textContent).toContain("By continuing, you agree to our Terms of Use and Privacy Notice.");
    const terms = within(dialog).getByRole("link", { name: "Terms of Use" });
    const privacy = within(dialog).getByRole("link", { name: "Privacy Notice" });
    expect(terms).toHaveAttribute("href", "/terms");
    expect(privacy).toHaveAttribute("href", "/privacy");
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
    }
    expect(dialog.textContent).toContain("Flash handles the payment, and your card details never reach Brainstorm.");
  });

  it("opens checkout from the click itself, carrying the buyer's ref", () => {
    // Synchronously in the handler, or popup blockers eat it — and `ref` is
    // the entire identity binding, so a window without it is a lost payment.
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderWithProviders(<CheckoutDialog open onOpenChange={() => {}} plan={PLAN} />);

    fireEvent.click(screen.getByTestId("plan-cta-0"));

    expect(open).toHaveBeenCalledTimes(1);
    expect(open.mock.calls[0][0]).toBe(`${PLAN.checkoutUrl}&ref=${PUBKEY}`);
    expect(screen.getByTestId("button-check-again")).toBeInTheDocument();
    open.mockRestore();
  });

  // One timing story everywhere (Enes): the return page and the poll say
  // about ten minutes; this dialog said "a few". Cards clear in a minute or
  // two, Lightning can take about ten.
  it("tells the waiting buyer the same ten-minute story as the return page", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderWithProviders(<CheckoutDialog open onOpenChange={() => {}} plan={PLAN} />);
    fireEvent.click(screen.getByTestId("plan-cta-0"));
    const dialog = screen.getByTestId("checkout-dialog");
    expect(dialog.textContent).toMatch(/about ten minutes/i);
    expect(dialog.textContent).toMatch(/Lightning/);
    expect(dialog.textContent).not.toMatch(/a few minutes/i);
    open.mockRestore();
  });

  it("names the policy it is selling rather than a hardcoded tier", () => {
    renderWithProviders(<CheckoutDialog open onOpenChange={() => {}} plan={{ ...PLAN, planName: "Rehearsal" }} />);
    expect(screen.getByTestId("checkout-dialog")).toHaveTextContent("Get Rehearsal");
  });
});
