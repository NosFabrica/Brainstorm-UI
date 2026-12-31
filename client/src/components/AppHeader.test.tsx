// @vitest-environment jsdom
/**
 * The signed-in header: every page's own bar has the app's buttons, and a page that is all
 * reading (the Observer's paper) keeps only what has no other place, beside its own.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const news = vi.hoisted(() => ({ count: 0, sealed: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false, isPhoneWidth: () => false }));
vi.mock("@/hooks/useDirectMessages", () => ({ useDmBadge: () => news }));
vi.mock("@/components/HeaderSearchBox", () => ({ HeaderSearchBox: () => <div data-testid="header-box" /> }));
vi.mock("@/components/FinishSetupBanner", () => ({ FinishSetupBanner: () => <div data-testid="finish-setup" /> }));
vi.mock("@/components/frontPage/PrintJobHost", () => ({ PrintingIndicator: () => null }));
vi.mock("@/lib/noticePrefs", () => ({ useNoticeCount: () => 0 }));

import { AppHeader } from "./AppHeader";

const user = { pubkey: "a".repeat(64), npub: "npub1x", displayName: "Ada", isAdmin: true } as never;
const ELSEWHERE = ["finish-setup", "badge-admin", "nav-create", "nav-messages", "header-box"];

describe("AppHeader", () => {
  beforeEach(() => {
    news.count = 0;
    news.sealed = false;
  });

  it("has the app's buttons on a page like any other", () => {
    render(<AppHeader user={user} onLogout={vi.fn()} />);
    for (const id of [...ELSEWHERE, "nav-notifications", "button-user-menu"])
      expect(screen.getByTestId(id)).toBeInTheDocument();
  });

  it("beside a page's own bar keeps the bell and the account, and leaves what the account menu has to it", () => {
    render(<AppHeader user={user} onLogout={vi.fn()} page={<nav data-testid="own" />} />);
    for (const id of ["own", "header-search-mobile", "nav-notifications", "button-user-menu"])
      expect(screen.getByTestId(id)).toBeInTheDocument();
    for (const id of ELSEWHERE) expect(screen.queryByTestId(id)).toBeNull();
  });

  it("with no Messages button, says on the account that there are new ones", () => {
    const { rerender } = render(<AppHeader user={user} onLogout={vi.fn()} page={<nav />} />);
    const account = screen.getByRole("button", { name: "Account menu" });
    expect(account).not.toHaveAccessibleDescription();
    news.count = 3;
    rerender(<AppHeader user={user} onLogout={vi.fn()} page={<nav />} />);
    expect(account).toHaveAccessibleDescription("New messages");
  });

  it("says it once: not on the account where the Messages button does", () => {
    news.count = 3;
    render(<AppHeader user={user} onLogout={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Account menu" })).not.toHaveAccessibleDescription();
    expect(screen.getByTestId("dm-badge")).toHaveTextContent("3");
  });
});
