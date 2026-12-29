import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Switch, Route, Redirect, useLocation, useParams } from "wouter";
import { AccountsProvider, EventStoreProvider } from "applesauce-react/providers";
import { accountManager } from "@/accounts";
import { eventStore } from "@/services/nostr";
import { demoDisplayRequested } from "@/lib/demoDisplay";
import { stopAllMedia } from "@/lib/audioPlayer";
import { installSoloPlayback } from "@/lib/playback";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LightboxProvider } from "@/components/share/Lightbox";
import { whenIdle } from "@/lib/idle";
import { isRestoringScroll } from "@/lib/scrollMemory";
import { AutoActivateBrainstorm } from "@/components/AutoActivateBrainstorm";
import { AutoResumeScoring } from "@/components/AutoResumeScoring";
import { AutoAssistantSetup } from "@/components/AutoAssistantSetup";
import { FirstRunGate } from "@/components/FirstRunGate";
import NotFound from "@/pages/not-found";
import ShortLinkPage from "@/pages/ShortLinkPage";
import { SHORT_LINK_ROUTE } from "@/lib/shortLink";
import Landing from "@/pages/landing";
import SharePage from "@/pages/SharePage";
import { ProfileCode } from "@/components/share/lazyProfileTags";
import { ScoringStatusBar } from "@/components/ScoringStatusBar";
import { AdminProfileRoute, AdminRoute } from "@/pages/AdminRoute";
import { lazyWithReload } from "@/lib/lazyWithReload";
import { RouteFallback } from "@/components/RouteFallback";
import { useBlockedLate } from "@/hooks/useBlockedLate";
import { ShownAccount } from "@/components/ShownAccount";
import { onWideScreens, WarmAssistant, warmAppRoutes, type PageMap } from "@/lib/warmRoutes";
import { LazySearchResults } from "@/components/search/lazySearchResults";
import { FEATURES } from "@/config/featureFlags";
import { PovAutoDefault } from "@/components/PovBadge";
import { MobileTabBar, WarmAccountSheet } from "@/components/MobileTabBar";
import { NowPlaying } from "@/components/search/NowPlaying";
import { CommandPalette } from "@/components/CommandPalette";
import { DmNotifications } from "@/components/messages/DmNotifications";
import { AppUpdatePrompt } from "@/components/AppUpdatePrompt";
import { InstallAppDialog } from "@/components/InstallApp";
import { openTarget } from "@/lib/openTarget";
import { entityPathForSegment } from "@/lib/resolveNostrEntity";
import { DmShelvesProvider } from "@/hooks/useDirectMessages";
import { MobileSearchOverlay } from "@/components/MobileSearchOverlay";
import { UnlockModal } from "@/components/UnlockModal";
import { PasskeyOffer } from "@/components/PasskeyOffer";
import { CrossTabIdentity } from "@/components/CrossTabIdentity";
import { SignerApprovalModal } from "@/components/SignerApprovalModal";
import { SinceSignIn } from "@/components/SinceSignIn";
import { RequireAuth } from "@/components/RequireAuth";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { QuietBoundary } from "@/components/QuietBoundary";
import { TierThreeProvider } from "@/components/items/TierThreeProvider";

// Every route but the search home, a shared profile, the 404 and the admin
// guard is its own download.
const AboutPage = lazyWithReload(() => import("@/pages/AboutPage"));
// App-wide, but kept out of the entry chunk (ENTRY_BUDGET_GZ): the Observer's print job and
// the Routstr purchase poller carry the schedule, print and Routstr code with them, for a
// signed-in reader alone (SinceSignIn); the demo display switcher only loads on ?demo=display.
const PrintJobHost = lazyWithReload(() =>
  import("@/components/frontPage/PrintJobHost").then((m) => ({ default: m.PrintJobHost })),
);
// After the page, as the print job's: what the bell counts (components/notices).
const NoticesHost = lazyWithReload(() => import("@/components/notices/NoticesHost"));
const RoutstrPurchaseHost = lazyWithReload(() =>
  import("@/components/settings/RoutstrPurchaseHost").then((m) => ({ default: m.RoutstrPurchaseHost })),
);
const DemoScoreDisplaySwitcher = lazyWithReload(() =>
  import("@/components/score/DemoScoreDisplaySwitcher").then((m) => ({ default: m.DemoScoreDisplaySwitcher })),
);
const ActivateBrainstormPage = lazyWithReload(() => import("@/pages/ActivateBrainstormPage"));
const DutyMenuSetupPage = lazyWithReload(() => import("@/pages/DutyMenuSetupPage"));
const OpenRouterCallbackPage = lazyWithReload(() => import("@/pages/OpenRouterCallbackPage"));
const TreasureMapSetupPage = lazyWithReload(() => import("@/pages/TreasureMapSetupPage"));
const ActivatePage = lazyWithReload(() => import("@/pages/ActivatePage"));
const CreatePage = lazyWithReload(() => import("@/pages/CreatePage"));
const NotificationsPage = lazyWithReload(() => import("@/pages/NotificationsPage"));
const AlertsPage = lazyWithReload(() => import("@/pages/AlertsPage"));
const BillingReturnPage = lazyWithReload(() => import("@/pages/BillingReturnPage"));
const ConnectPage = lazyWithReload(() => import("@/pages/ConnectPage"));
const ConnectionListPage = lazyWithReload(() => import("@/pages/ConnectionListPage"));
const DashboardPage = lazyWithReload(() => import("@/pages/DashboardPage"));
const MessagesPage = lazyWithReload(() => import("@/pages/MessagesPage"));
const SavedPage = lazyWithReload(() => import("@/pages/SavedPage"));
const ScreensPage = lazyWithReload(() => import("@/pages/ScreensPage"));
const AssistantPage = lazyWithReload(() => import("@/pages/AssistantPage"));
const DeveloperMcpPage = lazyWithReload(() => import("@/pages/DeveloperMcpPage"));
const DeveloperNip50Page = lazyWithReload(() => import("@/pages/DeveloperNip50Page"));
const DeveloperOpenRankingPage = lazyWithReload(() => import("@/pages/DeveloperOpenRankingPage"));
const DeveloperTrustedAssertionsPage = lazyWithReload(() => import("@/pages/DeveloperTrustedAssertionsPage"));
const DevelopersPage = lazyWithReload(() => import("@/pages/DevelopersPage"));
const EventPage = lazyWithReload(() => import("@/pages/EventPage"));
const AddressRedirect = lazyWithReload(() => import("@/pages/EventPage").then((m) => ({ default: m.AddressRedirect })));
const FaqPage = lazyWithReload(() => import("@/pages/FaqPage"));
const FinishSetupPage = lazyWithReload(() => import("@/pages/FinishSetupPage"));
const HashtagPage = lazyWithReload(() => import("@/pages/HashtagPage"));
// Dev only, like the playgrounds below: the hero lab and its candidate photos stay out of a production build.
const HeroLab = import.meta.env.DEV ? lazyWithReload(() => import("@/pages/HeroLab")) : null;
const HopsPathPage = lazyWithReload(() => import("@/pages/HopsPathPage"));
const HowSearchWorksPage = lazyWithReload(() => import("@/pages/HowSearchWorksPage"));
const HowTagsWorkPage = lazyWithReload(() => import("@/pages/HowTagsWorkPage"));
const InsightsPage = lazyWithReload(() => import("@/pages/InsightsPage"));
const FrontPagePage = lazyWithReload(() => import("@/pages/FrontPagePage"));
const LoginPage = lazyWithReload(() => import("@/pages/LoginPage"));
const MyTagsPage = lazyWithReload(() => import("@/pages/MyTagsPage"));
// Dev only: `import.meta.env.DEV` is false in a production build, so this and its chunk drop out.
const RendererPlayground = import.meta.env.DEV ? lazyWithReload(() => import("@/pages/dev/RendererPlayground")) : null;
const MessagesPlayground = import.meta.env.DEV ? lazyWithReload(() => import("@/pages/dev/MessagesPlayground")) : null;
// PROTOTYPE, throwaway: the "who is running this AI" marker's variants side by side.
const WhoRunsPrototype = import.meta.env.DEV ? lazyWithReload(() => import("@/pages/dev/WhoRunsPrototype")) : null;
const LinkGallery = import.meta.env.DEV ? lazyWithReload(() => import("@/pages/dev/LinkGallery")) : null;
const NetworkPage = lazyWithReload(() => import("@/pages/NetworkPage"));
const NostrPage = lazyWithReload(() => import("@/pages/NostrPage"));
const OnboardingPage = lazyWithReload(() => import("@/pages/OnboardingPage"));
const PersonalizationPage = lazyWithReload(() => import("@/pages/PersonalizationPage"));
const PricingPage = lazyWithReload(() => import("@/pages/PricingPage"));
const PrivacyPage = lazyWithReload(() => import("@/pages/PrivacyPage"));
const ReadingPage = lazyWithReload(() => import("@/pages/ReadingPage"));
const RoadmapPage = lazyWithReload(() => import("@/pages/RoadmapPage"));
const SellingPage = lazyWithReload(() => import("@/pages/SellingPage"));
const SupportPage = lazyWithReload(() => import("@/pages/SupportPage"));
const SettingsRoute = lazyWithReload(() => import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsRoute })));
const TagIndexPage = lazyWithReload(() => import("@/pages/TagIndexPage"));
const TagPage = lazyWithReload(() => import("@/pages/TagPage"));
const TermsPage = lazyWithReload(() => import("@/pages/TermsPage"));
const UserPanelPage = lazyWithReload(() => import("@/pages/UserPanelPage"));
const WelcomePage = lazyWithReload(() => import("@/pages/WelcomePage"));
const FirstRunPage = lazyWithReload(() => import("@/pages/FirstRunPage"));
const WhatIsWotPage = lazyWithReload(() => import("@/pages/WhatIsWotPage"));

/**
 * Land every route change at the top of the page.
 *
 * A plain `useEffect` + `window.scrollTo(0, 0)` looked right but lost three races,
 * which is why pages were still opening part-scrolled:
 *
 *  1. The browser's own scroll restoration (`history.scrollRestoration` defaults
 *     to "auto") re-applies the previous offset, sometimes AFTER our effect ran.
 *     Setting it to "manual" stops the browser competing with us.
 *  2. These pages fetch their content, so at effect time the document is still
 *     short — scrolling to 0 is a no-op — and then content arrives, the page grows
 *     and the old offset is back. A post-paint rAF pass catches that.
 *  3. Depending on the surface, the scroller is `window`, `documentElement` or
 *     `body` (notably in an iOS standalone PWA), so reset all three.
 *
 * Back and Forward are the exception: lib/scrollMemory puts the reader back where they
 * were, so the late pass stands aside for it.
 */
function ScrollToTop() {
  const [location] = useLocation();

  useEffect(() => {
    try {
      if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    } catch {
      /* ignore */
    }
  }, []);

  useLayoutEffect(() => {
    const toTop = () => {
      try {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
      } catch {
        window.scrollTo(0, 0);
      }
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    };
    toTop();
    // Again after paint, so late-arriving content can't restore the old offset.
    const raf = requestAnimationFrame(() => {
      if (!isRestoringScroll()) toTop();
    });
    return () => cancelAnimationFrame(raf);
  }, [location]);

  return null;
}

// Stop inline VIDEO when the route changes. A Picture-in-Picture video is
// deliberately EXEMPT: it keeps playing across the app like a YouTube
// mini-player until the user closes it. Music is exempt too: it has the
// app-wide NowPlayingBar, whose X is how a song stops. Skips the first render.
function StopMediaOnNavigate() {
  const [location] = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    stopAllMedia();
  }, [location]);
  return null;
}

// One sound at a time: whatever starts sounding — the music bar, a stream,
// a clip the reader unmutes, an embed — takes the floor and the rest pause.
// One document listener covers every media element (lib/playback).
function SoloPlayback() {
  useEffect(() => installSoloPlayback(), []);
  return null;
}

// The search experience now lives on the home page (`/`). Old `/search` links
// (and `/search?q=...` deep links) redirect to `/` preserving the query so they
// keep working.
/** `/open`: something shared to the installed app, or a `web+nostr:` link (lib/openTarget). */
function OpenRedirect() {
  let search = "";
  try {
    search = window.location.search || "";
  } catch {}
  return <Redirect to={openTarget(search)} replace />;
}

/**
 * `/<bech32>`, the njump shape: a person's id opens `/p/`, an event's `/e/`
 * (whose own redirect already covers `/a/`). Anything else in a root segment is
 * a page we do not have. nginx answers this with a 301 in production, so a
 * crawler reaches the card in one hop; this covers dev and in-app links.
 */
function RootEntityRedirect() {
  const params = useParams<{ entity: string }>();
  const path = entityPathForSegment(params.entity || "");
  if (!path) return <NotFound />;
  return <Redirect to={`${path}${window.location.search}${window.location.hash}`} replace />;
}

/** Where articles were written before the Create page had them: a draft keeps its id. */
function WriteRedirect() {
  const { id } = useParams<{ id?: string }>();
  const at = id === "new" ? "/article" : id ? `/${encodeURIComponent(id)}` : "";
  return <Redirect to={`/create${at}${window.location.search}`} replace />;
}

function SearchRedirect() {
  let search = "";
  try {
    search = window.location.search || "";
  } catch {}
  return <Redirect to={`/${search}`} replace />;
}

/** The page, started over when it turns out to show an account we don't (hooks/useBlockedLate). */
function CurrentPage() {
  return <Router key={useBlockedLate()} />;
}

function Router() {
  const [location] = useLocation();
  return (
    <>
      <ScrollToTop />
      <StopMediaOnNavigate />
      <SoloPlayback />
      <ErrorBoundary resetKey={location}>
        <Suspense fallback={<RouteFallback />}>
          <Switch>
            <Route path="/" component={Landing} />
            <Route path="/login" component={LoginPage} />
            <Route path="/onboarding">{() => <RequireAuth component={OnboardingPage} />}</Route>
            <Route path="/dashboard">{() => <RequireAuth component={DashboardPage} />}</Route>
            {FEATURES.notices && (
              <Route path="/notifications">{() => <RequireAuth component={NotificationsPage} />}</Route>
            )}
            {FEATURES.articles && <Route path="/create">{() => <RequireAuth component={CreatePage} />}</Route>}
            {FEATURES.articles && <Route path="/create/drafts">{() => <RequireAuth component={CreatePage} />}</Route>}
            {FEATURES.articles && (
              <Route path="/create/published">{() => <RequireAuth component={CreatePage} />}</Route>
            )}
            {FEATURES.articles && <Route path="/create/:id">{() => <RequireAuth component={CreatePage} />}</Route>}
            {FEATURES.articles && <Route path="/write" component={WriteRedirect} />}
            {FEATURES.articles && <Route path="/write/:id" component={WriteRedirect} />}
            <Route path="/alerts">{() => <RequireAuth component={AlertsPage} />}</Route>
            <Route path="/reading">{() => <RequireAuth component={ReadingPage} />}</Route>
            <Route path="/insights">{() => <RequireAuth component={InsightsPage} />}</Route>
            <Route path="/front-page">{() => <RequireAuth component={FrontPagePage} />}</Route>
            <Route path="/support">{() => <RequireAuth component={SupportPage} />}</Route>
            <Route path="/messages">{() => <RequireAuth component={MessagesPage} />}</Route>
            <Route path="/messages/:slug">{() => <RequireAuth component={MessagesPage} />}</Route>
            <Route path="/assistant">{() => <RequireAuth component={AssistantPage} />}</Route>
            {FEATURES.saves && <Route path="/saved">{() => <RequireAuth component={SavedPage} />}</Route>}
            {FEATURES.chatScreens && <Route path="/screens">{() => <RequireAuth component={ScreensPage} />}</Route>}
            {FEATURES.chatScreens && <Route path="/screens/:id">{() => <RequireAuth component={ScreensPage} />}</Route>}
            <Route path="/search" component={SearchRedirect} />
            <Route path="/open" component={OpenRedirect} />
            {/* Deprecated for users — see ProfileRoute. /p/:id is THE profile page. */}
            <Route path="/profile/:npub" component={AdminProfileRoute} />
            {/* Short share links resolve here, then continue to /p/. */}
            <Route path={SHORT_LINK_ROUTE} component={ShortLinkPage} />
            <Route path="/p/:id/hops">{({ id }) => <ShownAccount id={id} page={HopsPathPage} />}</Route>
            <Route path="/p/:id/selling">{({ id }) => <ShownAccount id={id} page={SellingPage} />}</Route>
            <Route path="/p/:id/:type">{({ id }) => <ShownAccount id={id} page={ConnectionListPage} />}</Route>
            <Route path="/p/:id">{({ id }) => <ShownAccount id={id} page={SharePage} />}</Route>
            {/* One page for every event: the id (note, nevent, naddr) says which
            version, the kind how it reads. /a/ links already out there keep working. */}
            <Route path="/a/:id" component={AddressRedirect} />
            <Route path="/e/:id" component={EventPage} />
            <Route path="/t/:tag" component={HashtagPage} />
            {/* Public tag pages. The index must precede the per-tag route. */}
            <Route path="/tags" component={TagIndexPage} />
            {/* Before the :author/:slug pattern — "mine" is a page, not an author.
            Gated: it's your own record, and `next` now points at a real page
            rather than the redirect this used to be. */}
            <Route path="/tags/mine">{() => <RequireAuth component={MyTagsPage} />}</Route>
            <Route path="/tags/:author/:slug" component={TagPage} />
            {HeroLab && <Route path="/hero-lab" component={HeroLab} />}
            <Route path="/welcome" component={WelcomePage} />
            <Route path="/start" component={FirstRunPage} />
            <Route path="/setup/activate">{() => <RequireAuth component={ActivateBrainstormPage} />}</Route>
            <Route path="/setup/duty-menu">{() => <RequireAuth component={DutyMenuSetupPage} />}</Route>
            <Route path="/setup/treasure-map">{() => <RequireAuth component={TreasureMapSetupPage} />}</Route>
            <Route path="/setup">{() => <RequireAuth component={FinishSetupPage} />}</Route>
            <Route path="/activate" component={ActivatePage} />
            {/* "Connect with OpenRouter" comes back here (lib/openRouterOAuth). Before /settings. */}
            <Route path="/settings/openrouter">{() => <RequireAuth component={OpenRouterCallbackPage} />}</Route>
            <Route path="/settings">{() => <RequireAuth component={SettingsRoute} />}</Route>
            <Route path="/network">{() => <RequireAuth component={NetworkPage} />}</Route>
            <Route path="/what-is-wot" component={WhatIsWotPage} />
            <Route path="/how-search-works" component={HowSearchWorksPage} />
            <Route path="/how-tags-work" component={HowTagsWorkPage} />
            <Route path="/personalization" component={PersonalizationPage} />
            <Route path="/about" component={AboutPage} />
            <Route path="/pricing" component={PricingPage} />
            {/* Flash's registered redirect target — a bare path on purpose
            (redirect_uri matching is exact, query string included). */}
            <Route path="/billing/return" component={BillingReturnPage} />
            {/* The MCP's OAuth consent page (docs/adr/0012): public, so a lost Session
            here offers Reconnect instead of bouncing home and losing the request. */}
            <Route path="/connect" component={ConnectPage} />
            {/* The alias receipts and support links point at. */}
            <Route path="/billing">{() => <Redirect to="/settings?tab=billing" replace />}</Route>
            <Route path="/roadmap" component={RoadmapPage} />
            <Route path="/developers" component={DevelopersPage} />
            <Route path="/developers/mcp" component={DeveloperMcpPage} />
            <Route path="/developers/nip-50" component={DeveloperNip50Page} />
            <Route path="/developers/open-ranking" component={DeveloperOpenRankingPage} />
            <Route path="/developers/trusted-assertions" component={DeveloperTrustedAssertionsPage} />
            <Route path="/nostr" component={NostrPage} />
            <Route path="/privacy" component={PrivacyPage} />
            <Route path="/terms" component={TermsPage} />
            <Route path="/faq" component={FaqPage} />
            {FEATURES.agentSuite && <Route path="/agentsuite">{() => <RequireAuth component={UserPanelPage} />}</Route>}
            <Route path="/admin">{() => <RequireAuth component={AdminRoute} />}</Route>
            {RendererPlayground && <Route path="/dev/renderers" component={RendererPlayground} />}
            {MessagesPlayground && <Route path="/dev/messages" component={MessagesPlayground} />}
            {WhoRunsPrototype && <Route path="/dev/who-runs" component={WhoRunsPrototype} />}
            {LinkGallery && <Route path="/dev/links" component={LinkGallery} />}
            {/* Last before NotFound: any single segment matches, and only an entity redirects. */}
            <Route path="/:entity" component={RootEntityRedirect} />
            <Route component={NotFound} />
          </Switch>
        </Suspense>
      </ErrorBoundary>
    </>
  );
}

/**
 * The pages most reached, warmed once the app is idle (lib/warmRoutes), by who
 * is visiting. A visitor searches first, and signs in second; what a profile
 * holds beyond its header, the post page (the markdown stack) and a topic
 * wait until they start using the app. A signed-in reader
 * gets the tabs in the order they are used, then what those lead to, and last,
 * on a wide window, Settings and the Assistant's chat: 116 KB and 212 KB gzipped.
 */
const WARM_PAGES = {
  anonymous: [LazySearchResults, LoginPage],
  onInteraction: [ProfileCode, EventPage, HashtagPage],
  signedIn: [
    DashboardPage,
    LazySearchResults,
    MessagesPage,
    NetworkPage,
    EventPage,
    ProfileCode,
    WarmAccountSheet,
    onWideScreens(SettingsRoute),
    onWideScreens(WarmAssistant),
  ],
};

/** Fetching what a link opens as someone reaches for it (lib/linkIntent), itself fetched once the page is quiet. */
function watchLinks(pages: PageMap): () => void {
  let stop: (() => void) | null = null;
  let gone = false;
  const cancel = whenIdle(() => {
    Promise.all([import("@/lib/linkIntent"), import("@/services/linkData")])
      .then(([{ watchLinkIntent }, { warmLinkData }]) => {
        if (!gone) stop = watchLinkIntent({ pages, warmData: warmLinkData });
      })
      // Offline, or a deploy since: links then load as they are pressed.
      .catch(() => {});
  });
  return () => {
    gone = true;
    cancel();
    stop?.();
  };
}

/** Which code a path needs, for the above. First match wins. */
const PAGE_CODE: PageMap = [
  [/^\/$/, LazySearchResults],
  [/^\/(e|a)\//, EventPage],
  [/^\/p\/[^/]+\/?$/, ProfileCode],
  [/^\/p\/[^/]+\/hops$/, HopsPathPage],
  [/^\/p\/[^/]+\/selling$/, SellingPage],
  [/^\/p\/[^/]+\/[^/]+$/, ConnectionListPage],
  [/^\/t\//, HashtagPage],
  [/^\/tags$/, TagIndexPage],
  [/^\/tags\/mine$/, MyTagsPage],
  [/^\/tags\//, TagPage],
  [/^\/dashboard$/, DashboardPage],
  [/^\/messages(\/|$)/, MessagesPage],
  [/^\/network$/, NetworkPage],
  [/^\/notifications$/, NotificationsPage],
  [/^\/settings$/, SettingsRoute],
  [/^\/assistant$/, AssistantPage],
  [/^\/front-page$/, FrontPagePage],
  [/^\/saved$/, SavedPage],
  [/^\/screens(\/|$)/, ScreensPage],
  [/^\/create(\/|$)/, CreatePage],
  [/^\/insights$/, InsightsPage],
  [/^\/reading$/, ReadingPage],
  [/^\/alerts$/, AlertsPage],
  [/^\/support$/, SupportPage],
  [/^\/pricing$/, PricingPage],
  [/^\/personalization$/, PersonalizationPage],
  [/^\/faq$/, FaqPage],
  [/^\/setup$/, FinishSetupPage],
  [/^\/login$/, LoginPage],
];

function App() {
  const [demoDisplay] = useState(demoDisplayRequested);
  // Their code arrives before the reader moves to them: the page, not the loading screen.
  useEffect(() => warmAppRoutes(WARM_PAGES, { active$: accountManager.active$ }), []);
  useEffect(() => watchLinks(PAGE_CODE), []);
  return (
    <AccountsProvider manager={accountManager}>
      <EventStoreProvider eventStore={eventStore}>
        <QueryClientProvider client={queryClient}>
          {/* Tier three's cards, rows and tiles (ADR 0007): everywhere items read, the search popups included. */}
          <TierThreeProvider>
            <TooltipProvider delayDuration={300} skipDelayDuration={100}>
              <DmShelvesProvider>
                <Toaster />
                <UnlockModal />
                <PasskeyOffer />
                <SignerApprovalModal />
                <CrossTabIdentity />
                <PovAutoDefault />
                <MobileTabBar />
                <QuietBoundary>
                  <NowPlaying />
                </QuietBoundary>
                <QuietBoundary>
                  <CommandPalette />
                </QuietBoundary>
                <DmNotifications />
                <Suspense fallback={null}>
                  <SinceSignIn>
                    <QuietBoundary>
                      <PrintJobHost />
                    </QuietBoundary>
                    {FEATURES.notices && (
                      <QuietBoundary>
                        <NoticesHost />
                      </QuietBoundary>
                    )}
                    <QuietBoundary>
                      <RoutstrPurchaseHost />
                    </QuietBoundary>
                  </SinceSignIn>
                  {demoDisplay && (
                    <QuietBoundary>
                      <DemoScoreDisplaySwitcher />
                    </QuietBoundary>
                  )}
                </Suspense>
                <AppUpdatePrompt />
                <InstallAppDialog />
                <MobileSearchOverlay />
                <ScoringStatusBar />
                <AutoActivateBrainstorm />
                <AutoResumeScoring />
                <AutoAssistantSetup />
                <FirstRunGate />
                <LightboxProvider>
                  <CurrentPage />
                </LightboxProvider>
              </DmShelvesProvider>
            </TooltipProvider>
          </TierThreeProvider>
        </QueryClientProvider>
      </EventStoreProvider>
    </AccountsProvider>
  );
}

export default App;
