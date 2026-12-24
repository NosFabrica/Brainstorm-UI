import { Suspense, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { registerBottomChrome, tabBarAside, watchTabBarAside } from "@/lib/bottomChrome";
import { useLocation } from "wouter";
import { useLoginHref } from "@/hooks/useLoginHref";
import { Search, Home, Users, LogIn, MessageCircle } from "lucide-react";
import { DmBadge } from "@/components/messages/MessagesNavButton";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { isPhoneWidth, useIsMobile } from "@/hooks/use-mobile";
import { lazyWithReload } from "@/lib/lazyWithReload";
import { toast } from "@/hooks/use-toast";
import { useEditingText } from "@/hooks/useEditingText";
import { logout } from "@/accounts/login-flow";
import type { AccountDisplay } from "@/accounts/display";
import { closeAccountSheet, useAccountSheetOpen, openAccountSheet } from "@/lib/accountSheetStore";
import { cn } from "@/lib/utils";
import { OverlaySpinner } from "@/components/OverlaySpinner";
import { QuietBoundary } from "@/components/QuietBoundary";

const MobileAccountSheetBody = lazyWithReload(() =>
  import("@/components/MobileAccountSheetBody").then((m) => ({ default: m.MobileAccountSheetBody })),
);
/** The account sheet's code, for the app's warm-up: a phone's only (a wide window has AccountMenu, which warms itself). */
export const WarmAccountSheet = {
  preload: async () => (isPhoneWidth() ? MobileAccountSheetBody.preload() : undefined),
};

/**
 * Mobile bottom navigation — the thumb-level home base on phones, replacing the
 * top-right avatar popover (which is hidden on mobile). Signed in: Search /
 * Dashboard / Network / You, where "You" opens the account bottom sheet. Signed
 * out: Search / Sign in. Desktop renders nothing. The sheet reuses the shared
 * {@link AccountMenuBody}, so mobile and desktop menus never drift.
 */
export function MobileTabBar() {
  const isMobile = useIsMobile();
  const user = useActiveAccountDisplay();
  const [location, navigate] = useLocation();
  const loginHref = useLoginHref();
  const sheetOpen = useAccountSheetOpen();
  // Out of the way while typing, as a native tab bar is under the keyboard. iOS Safari
  // shrinks its own toolbar when a field takes focus without telling the page, and this bar
  // stayed where the toolbar used to end, with results showing through the strip below it.
  const editing = useEditingText();
  // And while a paper is read on a phone (lib/bottomChrome). It stays within reach of a screen
  // reader and the Tab key then: nothing says to them that scrolling back brings it.
  const reading = useSyncExternalStore(watchTabBarAside, tabBarAside, () => false);
  const [reached, setReached] = useState(false);
  const aside = editing || (reading && !reached);
  const navRef = useRef<HTMLElement | null>(null);
  // Hidden is out of reach too: `inert` takes the buttons out of the tab order, which
  // aria-hidden alone does not (Tab reached invisible buttons, and Enter still navigated).
  // Set on the node: React 18's types do not know the attribute.
  useEffect(() => {
    navRef.current?.toggleAttribute("inert", editing);
  }, [editing]);

  // Reserve space so the fixed bar never covers page content or the site footer.
  //
  // Body padding only moves DOCUMENT FLOW. `position: fixed` elements are placed
  // against the viewport, so every floating bottom-anchored thing in the app — the
  // scoring status pill, the Share page's Customize button and sticky invite bar,
  // the back-to-top button — landed on top of this bar and covered the tab labels.
  // Publishing the occupied height as a CSS variable gives them all one number to
  // offset by, and it self-zeroes on desktop where this component renders nothing.
  //
  // Kept while the bar steps aside for typing: released, it changed the body's padding on
  // every focus and blur, which reflowed the page (a scroll at the bottom jumped) and dropped
  // the now-playing bar into the strip at once while this one was still fading.
  useEffect(() => {
    if (!isMobile) return;
    // The ledger (lib/bottomChrome) sums this with the now-playing bar's height.
    return registerBottomChrome("tabbar", "calc(4rem + env(safe-area-inset-bottom))");
  }, [isMobile]);

  if (!isMobile) return null;

  const isActive = (path: string) => (path === "/" ? location === "/" : location.startsWith(path));
  const go = (path: string) => navigate(path);

  return (
    <>
      <nav
        ref={navRef}
        className={cn(
          "fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/70 bg-white/85 backdrop-blur-xl backdrop-saturate-150 transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none dark:border-white/10 dark:bg-slate-950/85",
          // Faded as well as moved: Safari keeps drawing the page in the strip its toolbar
          // gave up, so a bar only slid down its own height was still there, untappable.
          aside && "pointer-events-none opacity-0",
        )}
        style={{
          paddingBottom: "env(safe-area-inset-bottom)",
          // iOS Safari (worst in a standalone PWA) mis-composites a `position:
          // fixed` element that also has a backdrop-filter: during momentum scroll
          // the bar can paint at a STALE scroll offset, leaving it stranded
          // mid-screen with page content torn through it. Forcing it onto its own
          // compositing layer makes WebKit repaint it against the viewport.
          //
          // Safe here: a transform on this element creates a containing block for
          // its DESCENDANTS only, and the nav's children are just the tab buttons —
          // the account sheet is a sibling, not a child.
          transform: aside ? "translate3d(0, 100%, 0)" : "translateZ(0)",
          WebkitBackfaceVisibility: "hidden",
        }}
        aria-label="Primary"
        aria-hidden={editing || undefined}
        data-testid="mobile-tab-bar"
        data-editing={editing ? "true" : undefined}
        data-aside={aside ? "true" : undefined}
        onFocus={() => setReached(true)}
        onBlur={() => setReached(false)}
      >
        {/* Exactly the 4rem registered in the bottom-chrome ledger above: content-sized,
            the row came to 60px and left a 4px strip of page between it and the page. */}
        <div className="mx-auto flex h-16 max-w-lg items-stretch">
          {user ? (
            <>
              <TabButton
                label="Search"
                icon={Search}
                active={isActive("/")}
                to="/"
                onClick={() => go("/")}
                testId="tab-search"
              />
              <TabButton
                label="Dashboard"
                icon={Home}
                active={isActive("/dashboard")}
                to="/dashboard"
                onClick={() => go("/dashboard")}
                testId="tab-dashboard"
              />
              <TabButton
                label="Network"
                icon={Users}
                active={isActive("/network")}
                to="/network"
                onClick={() => go("/network")}
                testId="tab-network"
              />
              <TabButton
                label="Messages"
                icon={MessageCircle}
                active={isActive("/messages")}
                to="/messages"
                onClick={() => go("/messages")}
                testId="tab-messages"
                badge={<DmBadge className="left-[calc(50%+4px)] top-1.5" />}
              />
              <YouTab user={user} active={sheetOpen} onClick={openAccountSheet} />
            </>
          ) : (
            <>
              <TabButton
                label="Search"
                icon={Search}
                active={isActive("/")}
                to="/"
                onClick={() => go("/")}
                testId="tab-search"
              />
              <TabButton
                label="Sign in"
                icon={LogIn}
                active={isActive("/login")}
                to="/login"
                onClick={() => go(loginHref)}
                testId="tab-signin"
              />
            </>
          )}
        </div>
      </nav>

      {user && (
        <MobileAccountSheet
          user={user}
          onLogout={() => {
            logout();
            navigate("/");
          }}
        />
      )}
    </>
  );
}

function TabButton({
  label,
  icon: Icon,
  active,
  to,
  onClick,
  testId,
  badge,
}: {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  /** Where it goes: that page's code is fetched as it is reached for (lib/linkIntent). */
  to: string;
  onClick: () => void;
  testId?: string;
  badge?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      data-to={to}
      className={cn(
        "relative flex flex-1 flex-col items-center justify-center gap-1 py-2.5 outline-none transition-colors",
        active
          ? "text-brand-primary dark:text-brand-link"
          : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200",
      )}
      data-testid={testId}
    >
      <Icon className="h-[22px] w-[22px]" />
      <span className="text-[10px] font-medium leading-none">{label}</span>
      {badge}
    </button>
  );
}

function YouTab({ user, active, onClick }: { user: AccountDisplay; active: boolean; onClick: () => void }) {
  const reach = () => void MobileAccountSheetBody.preload();
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerEnter={reach}
      onPointerDown={reach}
      onFocus={reach}
      aria-label="Account"
      className={cn(
        "flex flex-1 flex-col items-center justify-center gap-1 py-2.5 outline-none transition-colors",
        active ? "text-brand-primary dark:text-brand-link" : "text-slate-500 dark:text-slate-400",
      )}
      data-testid="tab-you"
    >
      <span
        className={cn(
          "block rounded-full p-[1.5px] transition-colors",
          active ? "bg-gradient-to-tr from-brand-deep via-brand-accent to-brand-deep" : "bg-transparent",
        )}
      >
        <Avatar className="h-[22px] w-[22px]">
          <AvatarImage src={user.picture} alt="" className="object-cover" />
          <AvatarFallback className="bg-white text-[10px] font-bold text-[#0A0E18]">
            {user.displayName?.charAt(0)?.toUpperCase() || "U"}
          </AvatarFallback>
        </Avatar>
      </span>
      <span className="text-[10px] font-medium leading-none">You</span>
    </button>
  );
}

function MobileAccountSheet({ user, onLogout }: { user: AccountDisplay; onLogout: () => void }) {
  const open = useAccountSheetOpen();
  const [asked, setAsked] = useState(open);
  // It crashed, or its code couldn't be fetched: away until "You" is next tapped.
  const [crashed, setCrashed] = useState(false);
  useEffect(() => {
    if (!open) return;
    setAsked(true);
    setCrashed(false);
  }, [open]);
  if (!asked || crashed) return null;
  const onCrash = () => {
    setCrashed(true);
    closeAccountSheet();
    toast({ variant: "destructive", title: "Your menu didn't load", description: "Reload the page to try again." });
  };
  return (
    <QuietBoundary onCrash={onCrash}>
      <Suspense fallback={open ? <OverlaySpinner /> : null}>
        <MobileAccountSheetBody user={user} onLogout={onLogout} />
      </Suspense>
    </QuietBoundary>
  );
}
