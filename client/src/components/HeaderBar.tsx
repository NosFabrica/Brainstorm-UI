import { type ReactNode, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { ArrowLeft, Search } from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { HeaderSearchBox } from "@/components/HeaderSearchBox";
import { openMobileSearch } from "@/components/MobileSearchOverlay";
import { useIsMobile } from "@/hooks/use-mobile";
import { historyDepth, stepBack } from "@/lib/historyState";
import { isInstalledPhoneApp } from "@/lib/installedApp";
import { cn } from "@/lib/utils";

/**
 * The screens the phone tab bar opens, plus sign-in: a Back arrow there has
 * nowhere sensible to go. Messages draws its own (the chat's way back to the list).
 */
const ROOTS = ["/", "/dashboard", "/network", "/login"];
const isRoot = (path: string) => ROOTS.includes(path) || path.startsWith("/messages");

/**
 * A Back arrow for the installed phone app on any other screen it got to from
 * inside the app. It has no browser toolbar, and an iPhone has no system Back:
 * without one, the way back from a profile opened from search is the tab bar,
 * which drops the search.
 */
function useInstalledAppBack(): (() => void) | null {
  const [location] = useLocation();
  const [canGoBack, setCanGoBack] = useState(false);
  const [installed] = useState(isInstalledPhoneApp);
  useEffect(() => {
    if (!installed) return;
    setCanGoBack(!isRoot(location) && historyDepth() > 0);
  }, [installed, location]);
  return canGoBack ? stepBack : null;
}

/** Tailwind's `sm` — below it the box is the magnifier, and the sheet does the searching. */
const SM = 640;

/**
 * The bar every page's header is built on — PublicPageHeader (the public pages) and
 * AppHeader (the signed-in app) are this, with their own right-hand cluster. One shell so
 * the two can't drift: transparent at the top and frosted once the page scrolls under it,
 * an optional Back arrow, the B mark, the shared search box, and on a phone a magnifier
 * that opens the search sheet over the page.
 *
 * The box is MOUNTED only from `sm` up, not hidden: it runs the whole typeahead's hooks,
 * and a phone never shows it.
 */
export function HeaderBar({
  search = true,
  fullBleed = false,
  page,
  back,
  children,
  testId,
}: {
  /** False on a page whose own content is a search box, or a flow a search would abandon. */
  search?: boolean;
  /**
   * For a full-screen app view (Messages): a solid surface, so the bar reads as the
   * frame of the panes under it. Its width is every page's: edge to edge.
   */
  fullBleed?: boolean;
  /**
   * The page's own bar, for one that is all reading (the Observer's paper): the two are one
   * row. It takes the box's place, and search is the magnifier at every width; on a phone the
   * tab bar has search and the way home, so there the row is the page's.
   */
  page?: ReactNode;
  /** A way back up — the /p sub-pages' "Back to <name>". */
  back?: { label: string; onClick: () => void };
  /** The right-hand cluster. */
  children?: ReactNode;
  testId?: string;
}) {
  const isPhone = useIsMobile(SM);
  const appBack = useInstalledAppBack();
  // A page's own Back (to a named place) wins over the installed app's plain one.
  const backButton = back ?? (appBack && { label: "Back", onClick: appBack });

  // Frost-on-scroll: transparent at the very top so the bar blends with the
  // hero/banner, then a clean frosted surface + hairline + soft shadow once the
  // page scrolls — so content never bleeds under a borderless bar.
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 6);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={`sticky top-0 z-40 transition-[background-color,box-shadow,border-color] duration-300 ${
        fullBleed
          ? "border-b border-border bg-card"
          : page
            ? "border-b border-border bg-background"
            : scrolled
              ? "border-b border-slate-200/70 bg-white/80 shadow-sm backdrop-blur-xl dark:border-slate-800/70 dark:bg-slate-950/80 dark:shadow-none"
              : "border-b border-transparent bg-transparent"
      }`}
      data-testid={testId}
    >
      <div
        data-back={backButton ? "" : undefined}
        className={
          // Pinned to the window, not to the page: edge to edge on every page, with the one
          // gutter, so the mark, the box and the account menu sit in the same place whatever
          // the page under them and however wide the screen (pageWidth.guard.test).
          // Three cells: the mark, the search box, the account. From `lg` the box sits in the
          // middle of the bar, and so over the middle of the page under it: each end keeps a
          // floor (`lg:min-w-64`, wider than the usual buttons) so the two are the same size
          // whatever the account end holds on this page. Narrower, there isn't the room for
          // that, and a centred box would sit somewhere else on each page; it starts beside
          // the mark instead, on every page.
          page
            ? "group/bar flex min-h-14 w-full items-center gap-1 px-2 sm:px-6 md:gap-2 short:min-h-12"
            : "grid min-h-14 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 sm:px-6 lg:grid-cols-[1fr_minmax(0,42rem)_1fr]"
        }
      >
        {/* Each end's floor sits on the row INSIDE its cell, so a cell holding more than the
            floor takes the room it needs (and the box gives way) instead of running off the
            edge of the window. */}
        <div className="flex">
          <div className={cn("flex shrink-0 items-center gap-3", !page && "lg:min-w-64")}>
            {backButton && (
              <button
                type="button"
                onClick={backButton.onClick}
                aria-label={backButton.label}
                title={backButton.label}
                className="-ml-2 shrink-0 rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                data-testid="header-back"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
            )}
            <Link
              href="/"
              className={cn(
                "shrink-0 items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand-accent/50",
                page ? "hidden md:flex" : "flex",
              )}
              aria-label="Brainstorm home"
              data-testid="header-brand"
            >
              {/* Gradient mark on light, white on dark. */}
              <BrainLogo size={26} className="dark:hidden" />
              <BrainLogo size={26} mono className="hidden text-white dark:block" />
            </Link>
          </div>
        </div>

        {page ?? (search && !isPhone ? <HeaderSearchBox className="min-w-0 max-w-2xl flex-1" /> : <div />)}

        <div className="flex justify-self-end">
          <div
            className={cn(
              "flex shrink-0 items-center justify-end",
              page ? "gap-1 md:gap-2" : "gap-2 sm:gap-3 lg:min-w-64",
            )}
          >
            {page && <span className="mx-1 hidden h-5 w-px bg-border md:block" aria-hidden="true" />}
            {/* Opens search OVER the page — search is a lookup, not a destination. */}
            {search && (page || isPhone) && (
              <button
                type="button"
                onClick={openMobileSearch}
                aria-label="Search Brainstorm"
                title="Search Brainstorm"
                className={cn(
                  "rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-brand-deep dark:text-slate-400 dark:hover:bg-slate-800",
                  page && "hidden md:block",
                )}
                data-testid="header-search-mobile"
              >
                <Search className="h-5 w-5" />
              </button>
            )}
            {children}
          </div>
        </div>
      </div>
    </header>
  );
}
