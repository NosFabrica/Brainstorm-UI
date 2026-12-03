/**
 * Settings › Account › Connected apps: the AI apps the signed-in person allowed,
 * on `/connect`, to use the Brainstorm MCP as them, with a way to take one
 * app's access back (docs/adr/0012-connect-is-the-mcp-consent-page.md).
 *
 * A deployment without the MCP answers 404 for the list: the section isn't
 * drawn at all there, as there is nothing to connect. Nor is it drawn before
 * that first answer, so it never appears only to vanish, nor while the account
 * is locked: Settings says so above everything, with the Unlock that helps
 * (DeferredSessionNotice), and the unlock refetches.
 */
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Plug, RefreshCw } from "lucide-react";

import { isSessionDeferredError } from "@/accounts/session";
import { AddressText } from "@/components/AddressText";
import { BusyConfirmDialog } from "@/components/BusyConfirmDialog";
import { Claimed } from "@/components/Claimed";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { serverTime, shownText } from "@/lib/oauthConsent";
import { relativeTime } from "@/lib/relativeTime";
import { tone } from "@/lib/tones";
import { failureReason, oauthApi, OAuthRequestError, type OAuthGrant } from "@/services/api/oauth";
import { env } from "@/lib/runtimeEnv";

/** Production's Brainstorm MCP: the address when the deployment names none. */
export const DEFAULT_MCP_URL = "https://mcp.brainstorm.world";

/**
 * Where an MCP client connects to this deployment's server, named in the empty state:
 * `VITE_MCP_URL` when it is an https address (staging names its own), else production's.
 */
export function mcpUrl(configured: string = env.VITE_MCP_URL): string {
  const value = configured.trim();
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return value.replace(/\/+$/, "");
  } catch {
    // not a URL: fall through to production's
  }
  return DEFAULT_MCP_URL;
}

/** The section's anchor: `/settings?focus=connected-apps` scrolls here (pages/SettingsPage). */
export const CONNECTED_APPS_ID = "connected-apps";

export const connectedAppsKey = (pubkey: string) => ["/oauth/grants", pubkey] as const;

/** An app on this device (a loopback port or a scheme of its own), not a website. */
const onThisDevice = (grant: OAuthGrant) => grant.redirect_kind === "app" || grant.redirect_kind === "loopback";

function whenLine(grant: OAuthGrant): string {
  const created = serverTime(grant.created_at);
  const used = serverTime(grant.last_used_at);
  return [
    created
      ? `Connected ${new Date(created).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`
      : null,
    used ? `last used ${relativeTime(Math.floor(used / 1000))}` : "not used yet",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What to add after "Couldn't disconnect X." when the server gave no reason of its own. */
const retryHint = (err: unknown) =>
  err instanceof OAuthRequestError ? "Try again in a moment." : "Check your connection and try again.";

export function ConnectedApps({ pubkey, highlight = false }: { pubkey: string; highlight?: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [disconnecting, setDisconnecting] = useState<OAuthGrant | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // The row a disconnect took away, while its dialog closes: the button that
  // opened the dialog went with it, so focus goes to the row now in its place.
  const removedAt = useRef<number | null>(null);

  const grants = useQuery({
    queryKey: connectedAppsKey(pubkey),
    queryFn: () => oauthApi.listOAuthGrants(),
    retry: false,
    // A deployment without the MCP (null) won't grow one between two visits.
    staleTime: (query) => (query.state.data === null ? Infinity : 30_000),
    // Connected or disconnected in another tab, the list catches up on return.
    refetchOnWindowFocus: true,
  });

  // Before the first answer, only the anchor a `?focus=connected-apps` link scrolls to.
  if (grants.isPending) return <div id={CONNECTED_APPS_ID} />;
  // No MCP on this deployment: nothing to list, and nothing to explain.
  if (grants.data === null) return null;
  // Locked before the first list: Settings says so, above (the file's header).
  if (!grants.data && isSessionDeferredError(grants.error)) return null;

  async function disconnect() {
    const grant = disconnecting;
    if (!grant) return;
    const name = shownText(grant.client_name);
    try {
      await oauthApi.disconnectOAuthGrant(grant.id);
    } catch (err) {
      throw new Error(`Couldn't disconnect ${name}. ${failureReason(err) ?? retryHint(err)}`);
    }
    const index = grants.data?.findIndex((g) => g.id === grant.id) ?? -1;
    await queryClient.invalidateQueries({ queryKey: connectedAppsKey(pubkey) });
    removedAt.current = index;
    setConfirmOpen(false);
    toast({ title: `${name} disconnected`, description: "It can't use Brainstorm as you anymore." });
  }

  function focusAfterClose(event: Event) {
    const index = removedAt.current;
    removedAt.current = null;
    if (index === null || index < 0) return;
    event.preventDefault();
    const list = queryClient.getQueryData<OAuthGrant[] | null>(connectedAppsKey(pubkey)) ?? [];
    const next = list[Math.min(index, list.length - 1)];
    const target = (next && buttons.current.get(next.id)) ?? heading.current;
    target?.focus();
  }

  const ring = highlight ? "animate-attention-ring rounded-xl" : "";
  // A refetch that fails (on focus, say) keeps the list it had; only a first load shows the error.
  const reason = grants.data ? null : failureReason(grants.error);

  return (
    <div
      id={CONNECTED_APPS_ID}
      className="scroll-mt-20 border-t border-slate-100 pt-4 dark:border-slate-800/60"
      data-testid="connected-apps"
    >
      <div className="mb-3 min-w-0">
        <h3
          ref={heading}
          tabIndex={-1}
          className="mb-0.5 text-xs font-semibold uppercase tracking-wider text-slate-500 focus:outline-none dark:text-slate-400"
        >
          Connected apps
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          AI apps you allowed to use Brainstorm as you. They read; they never publish or sign.
        </p>
      </div>

      {!grants.data ? (
        <Alert variant="destructive" data-testid="connected-apps-error">
          <AlertCircle className="h-4 w-4" aria-hidden />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs">
            <span className="min-w-0 flex-1">Couldn't load your connected apps.{reason && ` ${reason}`}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0 gap-1.5"
              onClick={() => void grants.refetch()}
              disabled={grants.isFetching}
              data-testid="connected-apps-retry"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${grants.isFetching ? "animate-spin" : ""}`} aria-hidden /> Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : grants.data.length === 0 ? (
        <div
          className={`rounded-xl border border-dashed border-slate-300 p-3 text-xs leading-relaxed text-slate-600 dark:border-slate-700 dark:text-slate-300 ${ring}`}
          data-testid="connected-apps-empty"
        >
          No apps are connected. Connect one from Claude, ChatGPT or any MCP client with{" "}
          <code className="break-words font-mono font-semibold text-slate-900 dark:text-slate-100">
            <AddressText value={mcpUrl()} />
          </code>
        </div>
      ) : (
        <ul
          className={`divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800 ${ring}`}
        >
          {grants.data.map((grant) => {
            return (
              <li
                key={grant.id}
                className="flex items-center gap-3 px-3.5 py-3"
                data-testid={`connected-app-${grant.id}`}
              >
                <span
                  className={`hidden h-9 w-9 shrink-0 items-center justify-center self-start rounded-lg sm:flex ${tone("slate").bg} ${tone("slate").icon}`}
                >
                  <Plug className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Claimed value={grant.client_name} />
                  </p>
                  {grant.redirect_host && (
                    <p className="break-words text-xs text-slate-600 dark:text-slate-300">
                      {onThisDevice(grant) && "On this device · "}
                      <span className="font-mono">
                        <Claimed value={grant.redirect_host} address />
                      </span>
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400">{whenLine(grant)}</p>
                </div>
                <button
                  type="button"
                  ref={(el) => {
                    if (el) buttons.current.set(grant.id, el);
                    else buttons.current.delete(grant.id);
                  }}
                  onClick={() => {
                    setDisconnecting(grant);
                    setConfirmOpen(true);
                  }}
                  aria-label={`Disconnect ${shownText(grant.client_name)}`}
                  className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
                  data-testid={`connected-app-disconnect-${grant.id}`}
                >
                  Disconnect
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <BusyConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Disconnect ${disconnecting ? shownText(disconnecting.client_name) : "this app"}?`}
        description={
          <>
            It can't use Brainstorm as you from its next call. Nothing it read is taken back. To use it again, connect
            it again from the app.
          </>
        }
        confirmLabel="Disconnect"
        onConfirm={disconnect}
        onCloseAutoFocus={focusAfterClose}
        destructive
        testId="connected-app-disconnect-confirm"
      />
    </div>
  );
}
