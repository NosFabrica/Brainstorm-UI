import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useSearch } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";

import { isSessionDeferredError } from "@/accounts/session";
import { BrainLogo } from "@/components/BrainLogo";
import { Claimed } from "@/components/Claimed";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useHasAccount } from "@/hooks/useHasAccount";
import { useHasSession } from "@/hooks/useHasSession";
import { useLoginHref } from "@/hooks/useLoginHref";
import { useResumeSession } from "@/hooks/useResumeSession";
import {
  appWebsite,
  followUrl,
  isFramed,
  isRequestGone,
  leaveTo,
  redirectKind,
  shortNpub,
  shownScheme,
} from "@/lib/oauthConsent";
import { tone } from "@/lib/tones";
import { failureReason, oauthApi, type OAuthRequest } from "@/services/api/oauth";

/** What the server's `/oauth/authorize` mints: 32 random bytes, url-safe. Anything else isn't one of its ids. */
const REQUEST_ID = /^[A-Za-z0-9_-]{16,256}$/;

/** How long an app on this device gets to open before the page says what to do if it didn't. */
export const APP_OPEN_GRACE_MS = 3000;

/** Settings › Account › Connected apps, where one app's access is taken back. */
const CONNECTED_APPS_HREF = "/settings?focus=connected-apps";

/**
 * What became of the answer, with the request as it was when the person
 * answered: from then on the page draws from this, not from the query, which
 * another tab's account switch can clear (CrossTabIdentity) after the server
 * has already used the request up.
 */
type Answered =
  /** Denied an app on this device: nothing to hand it, so the page says no itself. */
  | { what: "said-no"; app: OAuthRequest }
  /** The server answered with somewhere other than the address the person saw. */
  | { what: "bad-return"; app: OAuthRequest }
  /** Sent on to `to`: the app's website or loopback port, or handed to the app's own scheme. */
  | { what: "leaving"; app: OAuthRequest; approve: boolean; to: string };

/**
 * `/connect?request=<id>`: where a person lets an AI app (Claude, ChatGPT, …)
 * use the Brainstorm MCP as them (docs/adr/0012-connect-is-the-mcp-consent-page.md).
 *
 * brainstorm_server's `/oauth/authorize` checks the app and its return address,
 * parks the request for ten minutes and sends the browser here. This page shows
 * who is asking and who would answer, and posts Allow or Deny with the Active
 * Account's Session; the server answers with where to send the browser, and the
 * request is used up either way.
 *
 * A public route, not `RequireAuth`: someone arriving signed out should see
 * which app is asking before being asked to sign in, and a lost Session here
 * must not bounce them home and lose the request (services/api/core
 * `handleUnauthorized`). Signing in comes back to this URL (`next`).
 *
 * What the person checks is the return address (`redirect_host`): the app's
 * name and website are what it says about itself. Its logo is never drawn —
 * a picture can be anyone's logo. An app on this device that registered a
 * scheme of its own (`cursor://…`, RFC 8252) gets a warning saying so: any app
 * can register a scheme, so only the person knows whether they just started
 * connecting from it (docs/adr/0013-native-app-callbacks-on-connect.md). Denied,
 * such an app isn't opened at all: the page says no itself.
 *
 * Inside another site's frame the page shows no request and no buttons
 * (clickjacking); nginx forbids the framing as well. What the app says about
 * itself is printed in `<bdi>`, without invisible format characters.
 */
export default function ConnectPage() {
  const id = (new URLSearchParams(useSearch()).get("request") ?? "").trim();
  const validId = REQUEST_ID.test(id);
  const [framed] = useState(isFramed);
  const signedIn = useHasSession();
  const hasAccount = useHasAccount();
  const me = useActiveAccountDisplay();
  const loginHref = useLoginHref();
  const { resume, busy: resuming } = useResumeSession();
  // The Session lapsed mid-answer and the key needs the person to unlock it:
  // the account is fine, it just has to be asked (services/api/core).
  const [asleep, setAsleep] = useState(false);
  const [answered, setAnswered] = useState<Answered | null>(null);
  // Handed to an app on this device and nothing visibly happened: the browser
  // can't tell whether the app opened, so after a moment the page says what to do.
  const [appSlow, setAppSlow] = useState(false);
  // Back to this page after it left, restored by the browser as it was left
  // (the back/forward cache): the request is used up, and nothing is on its way.
  const [cameBack, setCameBack] = useState(false);

  const request = useQuery({
    queryKey: ["/oauth/requests", id],
    queryFn: () => oauthApi.getOAuthRequest(id),
    enabled: validId && !framed,
    retry: false,
  });

  const decide = useMutation({
    mutationFn: ({ approve }: { approve: boolean; app: OAuthRequest }) => oauthApi.decideOAuthRequest(id, approve),
    onSuccess: ({ redirect_to }, { approve, app }) => {
      // Handing a refusal to whatever holds the scheme would only open an app for
      // nothing (or for something that isn't the app at all); the server has
      // already used the request up.
      if (!approve && redirectKind(app) === "app") {
        setAnswered({ what: "said-no", app });
        return;
      }
      const to = followUrl(redirect_to, app);
      if (!to) {
        setAnswered({ what: "bad-return", app });
        return;
      }
      setAnswered({ what: "leaving", app, approve, to });
      leaveTo(to);
    },
    onError: (err) => {
      if (isSessionDeferredError(err)) setAsleep(true);
    },
  });

  const leaving = answered?.what === "leaving" ? answered : null;
  const toApp = !!leaving && redirectKind(leaving.app) === "app";
  useEffect(() => {
    if (!toApp) return;
    const t = setTimeout(() => setAppSlow(true), APP_OPEN_GRACE_MS);
    return () => clearTimeout(t);
  }, [toApp]);

  // `Cache-Control: no-cache` doesn't keep a page out of the back/forward cache.
  useEffect(() => {
    if (!leaving) return;
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setCameBack(true);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [leaving]);

  const reconnect = async () => {
    await resume();
    setAsleep(false);
    decide.reset();
  };

  const shown = answered?.app ?? request.data;
  const name = shown ? <Claimed value={shown.client_name} /> : null;
  // Said in a region that was on the page all along, so a screen reader hears it;
  // the heading that replaced the clicked button takes focus.
  let announce: ReactNode = null;
  let body: ReactNode;
  if (framed) {
    body = (
      <Problem testId="connect-framed" title="Open this page on its own">
        For your safety, a request to connect can't be answered inside another site.{" "}
        <a
          href={`/connect?request=${encodeURIComponent(id)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-brand-link hover:underline"
        >
          Open it in a new tab
        </a>
        .
      </Problem>
    );
  } else if (!validId) {
    body = (
      <Problem testId="connect-error" title="This link is incomplete">
        It's missing the request from your app. Go back to the app and start connecting again.
      </Problem>
    );
  } else if (cameBack) {
    body = <Expired />;
  } else if (answered?.what === "bad-return") {
    body = (
      <Problem testId="connect-error" title={<>We stopped before going back to {name}</>} focus>
        Brainstorm answered with an address other than <Claimed value={answered.app.redirect_host} />, so this page
        didn't follow it and the app received nothing. Go back to the app and start connecting again.
      </Problem>
    );
  } else if (answered?.what === "said-no") {
    announce = <>{name} wasn't given access.</>;
    body = (
      <div data-testid="connect-denied">
        <div className="flex items-center gap-2.5">
          <X className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
          <FocusedHeading>You said no. You can close this page.</FocusedHeading>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {name} wasn't given access. No app was opened.
        </p>
      </div>
    );
  } else if (leaving && toApp) {
    const scheme = shownScheme(leaving.app);
    const outcome = <>{name} can now use Brainstorm as you.</>;
    const fallback =
      "If the app didn't open, open it again. If it still doesn't, return to it and start connecting again.";
    announce = (
      <>
        {outcome}
        {appSlow && ` ${fallback}`}
      </>
    );
    body = (
      <div data-testid="connect-redirecting">
        <div className="flex items-center gap-2.5">
          {appSlow ? (
            <ExternalLink className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
          ) : (
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-slate-400" aria-hidden />
          )}
          <FocusedHeading>
            Opening <span className="font-mono">{scheme ?? <Claimed value={leaving.app.redirect_host} />}</span> on this
            device…
          </FocusedHeading>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          {outcome} Your browser may ask before it opens the app.
        </p>
        {appSlow && (
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800/60">
            <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="connect-app-fallback">
              {fallback}
            </p>
            {/* The same answer: a dismissed "Open the app?" prompt left its code unredeemed. */}
            <Button
              variant="outline"
              className="mt-3 w-full gap-1.5"
              onClick={() => leaveTo(leaving.to)}
              data-testid="connect-app-reopen"
            >
              <ExternalLink className="h-4 w-4" aria-hidden /> Open the app again
            </Button>
          </div>
        )}
      </div>
    );
  } else if (leaving) {
    const outcome = leaving.approve
      ? "It can now use Brainstorm as you."
      : "It wasn't given access. You can close this page if the app has opened.";
    announce = outcome;
    body = (
      <div data-testid="connect-redirecting">
        <div className="flex items-center gap-2.5">
          <Loader2 className="h-5 w-5 shrink-0 animate-spin text-slate-400" aria-hidden />
          <FocusedHeading>Taking you back to {name}</FocusedHeading>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{outcome}</p>
      </div>
    );
  } else if (request.isPending) {
    body = (
      <div role="status" className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden />
        Loading the request…
      </div>
    );
  } else if (request.isError) {
    body = isRequestGone(request.error) ? (
      <Expired />
    ) : (
      <Problem
        testId="connect-error"
        title="We couldn't load this request"
        action={
          <Button
            variant="outline"
            className="gap-1.5"
            onClick={() => void request.refetch()}
            data-testid="connect-retry"
          >
            <RefreshCw className="h-4 w-4" aria-hidden /> Try again
          </Button>
        }
      >
        {failureReason(request.error) ?? "Brainstorm didn't answer."} Check your connection and try again.
      </Problem>
    );
  } else if (isRequestGone(decide.error)) {
    body = <Expired focus />;
  } else {
    const app = request.data;
    const needsSession = hasAccount && (!signedIn || asleep);
    const pending = decide.isPending;
    body = (
      <>
        <AppRequest app={app} />

        {hasAccount && me && <SignedInAs display={me} requestId={id} />}

        {!hasAccount ? (
          <div className="mt-6">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Sign in to Brainstorm to answer, and you'll come straight back here. Or close this page: the app gets
              nothing.
            </p>
            <Button className="mt-3 w-full gap-1.5" asChild data-testid="connect-signin">
              <Link href={loginHref}>
                Sign in <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
        ) : needsSession ? (
          <div className="mt-6">
            <p className="text-sm text-slate-600 dark:text-slate-300" data-testid="connect-needs-session">
              Your account is here, but its sign-in to Brainstorm has lapsed. Reconnect to answer.
            </p>
            <Button
              variant="outline"
              className="mt-3 w-full gap-1.5"
              onClick={() => void reconnect()}
              disabled={resuming}
              data-testid="connect-reconnect"
            >
              <RefreshCw className="h-4 w-4" aria-hidden /> {resuming ? "Reconnecting…" : "Reconnect"}
            </Button>
          </div>
        ) : (
          <>
            {decide.isError && (
              <Alert variant="destructive" className="mt-5" data-testid="connect-error">
                <AlertCircle className="h-4 w-4" aria-hidden />
                <AlertDescription>
                  {failureReason(decide.error) ?? "Your answer didn't reach Brainstorm."} Nothing was sent to the app;
                  try again.
                </AlertDescription>
              </Alert>
            )}
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                className="gap-1.5"
                onClick={() => decide.mutate({ approve: false, app })}
                disabled={pending}
                aria-busy={pending && decide.variables?.approve === false}
                data-testid="connect-deny"
              >
                {pending && decide.variables?.approve === false && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                )}
                Deny
              </Button>
              <Button
                className="gap-1.5"
                onClick={() => decide.mutate({ approve: true, app })}
                disabled={pending}
                aria-busy={pending && decide.variables?.approve === true}
                data-testid="connect-allow"
              >
                {pending && decide.variables?.approve === true && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                )}
                Allow
              </Button>
            </div>
            <p className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-500 dark:border-slate-800/60 dark:text-slate-400">
              To take access back later, disconnect it in{" "}
              <Link
                href={CONNECTED_APPS_HREF}
                className="font-semibold text-brand-link hover:underline"
                data-testid="connect-revoke-hint"
              >
                Settings › Connected apps
              </Link>
              .
            </p>
          </>
        )}
      </>
    );
  }

  return (
    <main
      className="flex min-h-page items-start justify-center bg-slate-50 px-4 pb-16 pt-12 dark:bg-slate-950 sm:pt-24"
      data-testid="page-connect"
    >
      <Card className="w-full max-w-md p-6 sm:p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <BrainLogo size={24} />
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Connect an app
          </span>
        </div>
        {body}
        <div role="status" className="sr-only" data-testid="connect-announce">
          {announce}
        </div>
      </Card>
    </main>
  );
}

/** Who is asking, where the answer goes, and what it would be allowed. */
function AppRequest({ app }: { app: OAuthRequest }) {
  const website = appWebsite(app.client_uri, app);
  const kind = redirectKind(app);
  const scheme = kind === "app" ? shownScheme(app) : null;
  return (
    <>
      <h1 className={HEADING}>
        <Claimed value={app.client_name} testId="connect-app-name" /> wants to use Brainstorm as you
      </h1>

      <div className="mt-4 rounded-xl border border-border bg-slate-50 p-4 dark:bg-slate-900/60">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Access goes to</p>
        <p
          className="mt-1 break-words font-mono text-base font-semibold text-slate-900 dark:text-slate-100"
          data-testid="connect-redirect-host"
        >
          <Claimed value={app.redirect_host} address />
        </p>
        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
          {kind === "loopback" && "An app running on this device. "}
          The name above is what the app calls itself.
          {kind === "web" && " Continue only if you recognise this address."}
          {kind === "loopback" && " Continue only if you just started connecting from it."}
        </p>
        {website && (
          <p className="mt-2 break-words text-xs text-slate-600 dark:text-slate-300" data-testid="connect-app-website">
            {website.linked ? (
              <>
                The app's website:{" "}
                <a
                  href={website.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-0.5 font-semibold text-brand-link hover:underline"
                >
                  {website.host}
                  <ExternalLink className="h-3 w-3" aria-hidden />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              </>
            ) : (
              <>
                Says its website is <span className="font-semibold">{website.host}</span>
              </>
            )}
          </p>
        )}
      </div>

      {kind === "app" && (
        <div
          role="note"
          className={`mt-3 flex gap-2.5 rounded-xl border p-3.5 text-sm ${tone("warning").bg} ${tone("warning").border} ${tone("warning").text}`}
          data-testid="connect-app-warning"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <p className="min-w-0">
            This hands access to an app on this device that registered{" "}
            <code className="break-words font-mono font-semibold">
              {scheme ? `${scheme}:` : <Claimed value={app.redirect_host} />}
            </code>
            . Only allow it if you just started connecting from that app.
          </p>
        </div>
      )}

      <h2 className="mt-5 text-sm font-semibold text-slate-900 dark:text-slate-100">If you allow it, it can</h2>
      <ul className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">
        <li className="flex gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          Read your trust graph and Brainstorm account as you.
        </li>
        <li className="flex gap-2">
          <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
          Change your trust preset (Relax, Default or Strict).
        </li>
        <li className="flex gap-2">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-slate-500 dark:text-slate-400" aria-hidden />
          Nothing is published or signed with your keys.
        </li>
      </ul>
    </>
  );
}

/** The Account that would answer, and the way to answer as another. */
function SignedInAs({
  display,
  requestId,
}: {
  display: NonNullable<ReturnType<typeof useActiveAccountDisplay>>;
  requestId: string;
}) {
  // `add=1` keeps the login page from bouncing a signed-in arrival straight back (pages/LoginPage).
  const another = `/login?add=1&next=${encodeURIComponent(`/connect?request=${requestId}`)}`;
  const npub = shortNpub(display.npub);
  return (
    <div className="mt-5 flex items-center gap-3 rounded-xl border border-border p-3" data-testid="connect-account">
      <Avatar className="h-10 w-10">
        <AvatarImage src={display.picture} alt="" className="object-cover" />
        <AvatarFallback>
          <DefaultAvatarImg />
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-slate-500 dark:text-slate-400">Answering as</p>
        <p
          className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
          data-testid="connect-account-name"
        >
          {display.displayName || npub}
        </p>
        <p className="truncate font-mono text-xs text-slate-500 dark:text-slate-400" title={display.npub}>
          {npub}
        </p>
      </div>
      <Link
        href={another}
        className="shrink-0 text-xs font-semibold text-brand-link hover:underline"
        data-testid="connect-switch-account"
      >
        Not you?
      </Link>
    </div>
  );
}

function Expired({ focus = false }: { focus?: boolean }) {
  return (
    <Problem
      testId="connect-expired"
      title="This request has expired"
      icon={<Clock className="h-5 w-5" aria-hidden />}
      focus={focus}
    >
      A request to connect lasts ten minutes and can be answered once. Go back to your app and start connecting again.
    </Problem>
  );
}

/**
 * A problem, announced whole (title and all). `focus` when it replaces the
 * button the person just pressed, so focus doesn't fall to the page's body.
 */
function Problem({
  testId,
  title,
  icon = <AlertCircle className="h-5 w-5 shrink-0" aria-hidden />,
  action,
  focus = false,
  children,
}: {
  testId: string;
  title: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
  focus?: boolean;
  children: ReactNode;
}) {
  return (
    <div role="alert" data-testid={testId}>
      <div className="flex items-center gap-2.5 text-slate-500 dark:text-slate-400">
        {icon}
        {focus ? <FocusedHeading>{title}</FocusedHeading> : <h1 className={HEADING}>{title}</h1>}
      </div>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const HEADING = "min-w-0 break-words text-lg font-bold text-slate-900 dark:text-slate-100";

/** A heading that takes focus as it appears, in place of the button that led to it. */
function FocusedHeading({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h1 ref={ref} tabIndex={-1} className={`${HEADING} focus:outline-none`}>
      {children}
    </h1>
  );
}
