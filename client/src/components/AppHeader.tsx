import { HeaderBar } from "@/components/HeaderBar";
import { AdminBadge } from "@/components/AdminBadge";
import { type AppKey } from "@/components/AppsLauncher";
import { AccountMenu } from "@/components/AccountMenu";
import { CornerDock } from "@/components/CornerDock";
import { FinishSetupBanner } from "@/components/FinishSetupBanner";
import { CreateButton } from "@/components/CreateButton";
import { NoticesButton } from "@/components/notices/NoticesButton";
import { MessagesNavButton } from "@/components/messages/MessagesNavButton";
import { type AccountDisplay } from "@/accounts/display";
import { Suspense, type ReactNode } from "react";
import { lazyWithReload } from "@/lib/lazyWithReload";

// The print job's code stays out of the entry chunk (App.tsx mounts its host the same way).
const PrintingIndicator = lazyWithReload(() =>
  import("@/components/frontPage/PrintJobHost").then((m) => ({ default: m.PrintingIndicator })),
);

interface AppHeaderProps {
  user: AccountDisplay;
  onLogout: () => void;
  active?: AppKey;
  /**
   * Optional page-level controls (e.g. a Why/How mode toggle) rendered inline in
   * the header's right cluster on desktop. Hidden on mobile.
   */
  actions?: ReactNode;
  /** False on a flow a search would abandon half-way — setup, activation. */
  search?: boolean;
  /**
   * "app" for a full-screen tool (Messages): the bar spans the window as the
   * frame of the panes under it, and the setup nudge shrinks to its chip.
   */
  layout?: "page" | "app";
  /**
   * True on a page that is all reading (the Observer's paper): the button that floats in the
   * bottom corner is drawn here instead, where it covers nothing (components/CornerDock).
   */
  cornerDock?: boolean;
  /**
   * The page's own bar, drawn in this one (HeaderBar `page`). Beside it the app keeps what has no
   * other place (the bell, the account); Create, Messages, Admin and what is left of setup are in
   * the account menu, which then says there are new messages.
   */
  page?: ReactNode;
  /** Retained for API compatibility — headers are now uniformly transparent. */
  variant?: "dark" | "light";
}

/**
 * Single shared top navigation used by every authenticated page — the common bar
 * (HeaderBar: B mark, the shared search box, frost-on-scroll, the phone's magnifier) with
 * the finish-setup nudge, apps launcher + account menu on the right. Primary destinations
 * (Search/Dashboard/Network) live inside the account menu.
 */
export function AppHeader({
  user,
  onLogout,
  active,
  actions,
  search,
  layout = "page",
  cornerDock,
  page,
}: AppHeaderProps) {
  const app = layout === "app";
  if (page)
    return (
      <HeaderBar page={page} testId="nav-app-header">
        {/* A phone's row is the page's: the chat is under its "…" there. */}
        {cornerDock && (
          <span className="hidden md:contents">
            <CornerDock />
          </span>
        )}
        <NoticesButton />
        <AccountMenu user={user} onLogout={onLogout} active={active} newMessages />
      </HeaderBar>
    );
  return (
    <HeaderBar search={search} fullBleed={app} testId="nav-app-header">
      {/* The "Finish setup" chip alone: its words, or a count, beside it made this end wider
          than the other and pushed the search box off the middle of the bar (HeaderBar). */}
      <FinishSetupBanner labelFrom="chip" />
      {cornerDock && <CornerDock />}
      {actions && <div className="mr-1 hidden items-center lg:flex">{actions}</div>}
      {user.isAdmin && <AdminBadge />}
      <Suspense fallback={null}>
        <PrintingIndicator />
      </Suspense>
      <CreateButton />
      <NoticesButton />
      <MessagesNavButton />
      <AccountMenu user={user} onLogout={onLogout} active={active} />
    </HeaderBar>
  );
}
