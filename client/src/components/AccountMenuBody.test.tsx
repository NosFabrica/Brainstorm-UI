import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";

import { renderWithProviders } from "@/test/utils";
import type { AccountDisplay } from "@/accounts/display";
import type { BrainstormAccount } from "@/accounts/metadata";
import type { PickerIdentity } from "@/accounts/picker";
import { AccountMenuBody, useAccountMenu } from "./AccountMenuBody";

const removeAccountFromDevice = vi.fn((_account: BrainstormAccount) => false);
const navigate = vi.fn();
/** The dialog turns on whether a copy of the key exists off this device. */
const losesKey = vi.fn(() => false);
const identities: PickerIdentity[] = [];

vi.mock("@/accounts/login-flow", () => ({
  removeAccountFromDevice: (account: BrainstormAccount) => removeAccountFromDevice(account),
}));
vi.mock("@/hooks/useLoginPicker", () => ({
  useLoginPicker: () => ({ identities, recheckExtension: () => {} }),
}));
vi.mock("applesauce-react/hooks", () => ({ useActiveAccount: () => ({ id: "alice-key" }) }));
vi.mock("@/accounts/picker", async (original) => ({
  ...(await original<typeof import("@/accounts/picker")>()),
  removalLosesKey: () => losesKey(),
}));
vi.mock("wouter", () => ({ useLocation: () => ["/dashboard", (to: string) => navigate(to)] }));
vi.mock("@/components/ShareProfileModal", () => ({ ShareProfileModal: () => null }));
vi.mock("@/components/ThemeToggle", () => ({ ThemeToggle: () => null }));
vi.mock("@/services/api", () => ({
  apiClient: { getHouseInfluence: async () => 0, getUserOverview: async () => ({ data: { influence: 0 } }) },
}));
// The menu's "see plans" row reads the subscription; these tests are about
// accounts, so pin it to "no policy" rather than standing up the session hook.
const subState = vi.hoisted(() => ({ isFree: true, isError: false }));
vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({
    subscription: { policy: null, plan: null, status: "none", currentPeriodEnd: null },
    policy: null,
    plan: null,
    isPaid: false,
    status: "none",
    currentPeriodEnd: null,
    isActive: false,
    isFree: subState.isFree,
    isLoading: false,
    isError: subState.isError,
    refetch: () => {},
  }),
}));
// An unread reply from Support lights a dot.
const support = vi.hoisted(() => ({ unread: 0 }));
vi.mock("@/services/support", () => ({ SUPPORT_QUERY_KEY: ["support"], fetchSupport: async () => ({ tickets: [] }) }));
vi.mock("@/lib/supportSeen", () => ({ unreadCount: () => support.unread }));
// The Account setup row's counts — the one part of the menu that reads the setup model.
const setup = vi.hoisted(() => ({ remaining: 0, optionalRemaining: 0 }));
vi.mock("@/hooks/useDirectMessages", () => ({ useDmBadge: () => ({ count: 3, sealed: false }) }));
vi.mock("@/hooks/useFinishSetup", () => ({ useFinishSetup: () => setup }));

const USER: AccountDisplay = {
  pubkey: "a".repeat(64),
  npub: "npub1alice8p3q",
  displayName: "Alice",
  isAdmin: false,
};

const account = { id: "bob-key", pubkey: "b".repeat(64) } as unknown as BrainstormAccount;

/** The panel as a host renders it: the body, plus the modals that live outside it. */
function Panel({
  onLogout = () => {},
  close = () => {},
  tiles,
  isAdmin = false,
  newMessages,
}: {
  onLogout?: () => void;
  close?: () => void;
  tiles?: boolean;
  isAdmin?: boolean;
  newMessages?: boolean;
}) {
  const menu = useAccountMenu(USER, onLogout, close);
  return (
    <>
      <AccountMenuBody
        user={USER}
        isAdmin={isAdmin}
        tiles={tiles}
        newMessages={newMessages}
        onNavigate={menu.onNavigate}
        onInvite={menu.onInvite}
        onRequestLogout={menu.onRequestLogout}
        onRequestRemove={menu.onRequestRemove}
        close={close}
      />
      {menu.modals}
      <button type="button" onClick={() => menu.onRequestRemove(account, true)} data-testid="ask-remove" />
      <button type="button" onClick={() => menu.onRequestRemove(account, false)} data-testid="ask-remove-other" />
    </>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  losesKey.mockReturnValue(false);
  removeAccountFromDevice.mockReturnValue(false);
  setup.remaining = 0;
  setup.optionalRemaining = 0;
  support.unread = 0;
});

describe("new messages", () => {
  it("are counted on Messages where the header has no button that does", () => {
    renderWithProviders(<Panel newMessages />);
    expect(screen.getByTestId("account-nav-messages")).toHaveTextContent("3");
  });

  it("are left to the header's own button everywhere else", () => {
    renderWithProviders(<Panel />);
    expect(screen.getByTestId("account-nav-messages")).not.toHaveTextContent("3");
  });
});

describe("the identity card", () => {
  it("opens your profile", () => {
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByRole("button", { name: /Alice.*View profile/ }));

    expect(navigate).toHaveBeenCalledWith("/p/npub1alice8p3q");
  });

  it("has the switcher beside it, which swaps the panel rather than growing it", () => {
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("button-switch-account"));

    expect(screen.getByTestId("account-switcher")).toBeInTheDocument();
    // the panel's other face is gone, not pushed down
    expect(screen.queryByTestId("dropdown-logout")).not.toBeInTheDocument();
  });

  it("comes back", () => {
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("button-switch-account"));
    fireEvent.click(screen.getByTestId("switcher-back"));

    expect(screen.getByTestId("dropdown-logout")).toBeInTheDocument();
  });

  // The mocked picker lists nothing, which is what a device holds for an Account
  // signed in without "remember me".
  it("shows you in the switcher even where nothing keeps you", () => {
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("button-switch-account"));

    expect(screen.getByTestId("switcher-active-alice-key")).toBeInTheDocument();
  });
});

describe("adding an account", () => {
  it("moved into the switcher, and says so to the page it lands on", () => {
    renderWithProviders(<Panel />);

    expect(screen.queryByTestId("dropdown-add-account")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("button-switch-account"));
    fireEvent.click(screen.getByTestId("switcher-add-account"));

    // and says where to put them back — adding an account is an errand
    expect(navigate).toHaveBeenCalledWith(expect.stringContaining("/login?add=1"));
  });
});

describe("signing out", () => {
  // Decision 10: sign-out keeps the account and its key, so the wall that used to
  // stand here has nothing left to warn about.
  it("asks nothing and just goes", () => {
    const onLogout = vi.fn();
    renderWithProviders(<Panel onLogout={onLogout} />);

    fireEvent.click(screen.getByTestId("dropdown-logout"));

    expect(onLogout).toHaveBeenCalled();
    expect(screen.queryByTestId("remove-account-confirm")).not.toBeInTheDocument();
  });
});

describe("removing an account", () => {
  it("closes the panel and asks first", () => {
    const close = vi.fn();
    renderWithProviders(<Panel close={close} />);

    fireEvent.click(screen.getByTestId("ask-remove"));

    expect(close).toHaveBeenCalled();
    expect(removeAccountFromDevice).not.toHaveBeenCalled();
    expect(screen.getByTestId("remove-account-confirm")).toBeInTheDocument();
  });

  it("lets it go once confirmed", () => {
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("ask-remove"));
    fireEvent.click(screen.getByTestId("remove-account-confirm-button"));

    expect(removeAccountFromDevice).toHaveBeenCalledWith(account);
  });

  it("leaves a page belonging to the identity it just destroyed", () => {
    removeAccountFromDevice.mockReturnValue(true);
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("ask-remove"));
    fireEvent.click(screen.getByTestId("remove-account-confirm-button"));

    expect(navigate).toHaveBeenCalledWith("/");
  });

  // The wall decision 10 moved off sign-out: it stands where a key really dies.
  it("warns first where losing this browser is losing the account", () => {
    losesKey.mockReturnValue(true);
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("ask-remove"));

    expect(screen.getByTestId("remove-save-backup")).toBeInTheDocument();
    expect(removeAccountFromDevice).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("remove-save-backup"));

    expect(navigate).toHaveBeenCalledWith("/settings?tab=profile&focus=backup");
    expect(removeAccountFromDevice).not.toHaveBeenCalled();
  });

  // Settings' backup section acts on the Active Account, so offering it here for
  // somebody else would send the user off to back up the wrong key.
  it("does not offer to back up an account it cannot back up", () => {
    losesKey.mockReturnValue(true);
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("ask-remove-other"));

    expect(screen.getByTestId("remove-account-confirm")).toHaveTextContent(/no way to get it back/i);
    expect(screen.queryByTestId("remove-save-backup")).not.toBeInTheDocument();
  });

  it("takes the answer anyway, once it has been given", () => {
    losesKey.mockReturnValue(true);
    renderWithProviders(<Panel />);

    fireEvent.click(screen.getByTestId("ask-remove"));
    fireEvent.click(screen.getByTestId("remove-anyway"));

    expect(removeAccountFromDevice).toHaveBeenCalledWith(account);
  });
});

// Reported in review (2026-09-11): "Get Priority" is a pitch, and a read that's
// still out or failed is not "no plan" — so the row waits for an answer.
describe("the plan row", () => {
  it("appears for someone we know is free, and not while we don't know", () => {
    try {
      const { unmount } = renderWithProviders(<Panel />);
      expect(screen.getByTestId("dropdown-get-priority")).toBeInTheDocument();
      unmount();

      subState.isFree = false;
      subState.isError = true;
      renderWithProviders(<Panel />);
      expect(screen.queryByTestId("dropdown-get-priority")).toBeNull();
    } finally {
      subState.isFree = true;
      subState.isError = false;
    }
  });
});

// A to-do, not a fixture: here while a step they need is left. The optional ones wait in Settings.
describe("the Account setup row", () => {
  it("counts the required steps left, as the header pill does", () => {
    setup.remaining = 2;
    setup.optionalRemaining = 1;
    renderWithProviders(<Panel />);

    expect(screen.getByTestId("dropdown-account-setup-count")).toHaveTextContent("2 steps left");
  });

  it("goes once those are done, optional ones or not", () => {
    setup.optionalRemaining = 1;
    renderWithProviders(<Panel />);
    expect(screen.queryByTestId("dropdown-account-setup")).toBeNull();
  });
});

describe("Help & more", () => {
  it("holds what is seldom needed, and comes back", () => {
    renderWithProviders(<Panel />);
    expect(screen.queryByText("Help & FAQ")).toBeNull();
    expect(screen.queryByText("Invite friends")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Help & more" }));
    expect(screen.queryByTestId("dropdown-logout")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back from Help & more" }));
    expect(screen.getByTestId("dropdown-logout")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Help & more" }));
    fireEvent.click(screen.getByRole("button", { name: "Help & FAQ" }));
    expect(navigate).toHaveBeenCalledWith("/faq");
  });

  it("keeps the keyboard's place, there and back", () => {
    renderWithProviders(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: "Help & more" }));
    expect(screen.getByRole("button", { name: "Back from Help & more" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Back from Help & more" }));
    expect(screen.getByRole("button", { name: "Help & more" })).toHaveFocus();
  });

  it("says from outside that Support replied", () => {
    support.unread = 1;
    renderWithProviders(<Panel />);
    fireEvent.click(screen.getByRole("button", { name: /Help & more.*New activity/ }));
    fireEvent.click(screen.getByRole("button", { name: /Support.*New activity/ }));
    expect(navigate).toHaveBeenCalledWith("/support");
  });
});

describe("the Admin button", () => {
  it("is for admins", () => {
    const { unmount } = renderWithProviders(<Panel />);
    expect(screen.queryByRole("button", { name: "Admin Dashboard" })).toBeNull();
    unmount();
    renderWithProviders(<Panel isAdmin />);
    fireEvent.click(screen.getByRole("button", { name: "Admin Dashboard" }));
    expect(navigate).toHaveBeenCalledWith("/admin");
  });
});

// Theme lives on Settings › Profile › Appearance, where every other setting is;
// the menu's duplicate row went (2026-11-02), a band shorter on a phone.
describe("AccountMenuBody — no Appearance row", () => {
  it("has no theme control of its own", () => {
    renderWithProviders(<Panel close={vi.fn()} />);
    expect(screen.queryByText(/^appearance$/i)).toBeNull();
    expect(screen.queryByTestId("dropdown-appearance")).toBeNull();
  });
});

// The phone's bottom bar already has Search · Dashboard · Network · Messages, a
// thumb away, so the phone's sheet leaves the four tiles out; the desktop menu,
// with no bar beneath it, keeps them.
describe("AccountMenuBody — the destination tiles", () => {
  it("shows them by default, and leaves them out when told the bar has them", () => {
    const { unmount } = renderWithProviders(<Panel close={vi.fn()} />);
    expect(screen.getByTestId("account-nav-dashboard")).toBeInTheDocument();
    unmount();
    renderWithProviders(<Panel close={vi.fn()} tiles={false} />);
    expect(screen.queryByTestId("account-nav-dashboard")).toBeNull();
    // What the bar doesn't have stays.
    for (const [name, to] of [
      ["Create", "/create"],
      ["Observer", "/front-page"],
      ["Saved", "/saved"],
      ["Tags", "/tags/mine"],
      ["Insights", "/insights"],
    ]) {
      fireEvent.click(screen.getByRole("button", { name }));
      expect(navigate).toHaveBeenLastCalledWith(to);
    }
  });
});
