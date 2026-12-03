/**
 * Settings › Account › Connected apps: the AI apps the signed-in person allowed,
 * on `/connect`, to use the Brainstorm MCP as them, with a way to take one
 * app's access back (docs/adr/0012-connect-is-the-mcp-consent-page.md).
 *
 * A deployment without the MCP answers 404 for the list: the section isn't
 * drawn at all there, as there is nothing to connect.
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, Plug, RefreshCw } from "lucide-react";

import { AddressText } from "@/components/AddressText";
import { BusyConfirmDialog } from "@/components/BusyConfirmDialog";
import { Claimed } from "@/components/Claimed";
import { useToast } from "@/hooks/use-toast";
import { serverTime, shownText } from "@/lib/oauthConsent";
import { relativeTime } from "@/lib/relativeTime";
import { tone } from "@/lib/tones";
import { oauthApi, type OAuthGrant } from "@/services/api/oauth";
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

export function ConnectedApps({ pubkey, highlight = false }: { pubkey: string; highlight?: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [disconnecting, setDisconnecting] = useState<OAuthGrant | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const grants = useQuery({
    queryKey: connectedAppsKey(pubkey),
    queryFn: () => oauthApi.listOAuthGrants(),
    retry: false,
    staleTime: 30_000,
  });

  // No MCP on this deployment: nothing to list, and nothing to explain.
  if (grants.data === null) return null;

  async function disconnect() {
    const grant = disconnecting;
    if (!grant) return;
    await oauthApi.disconnectOAuthGrant(grant.id);
    await queryClient.invalidateQueries({ queryKey: connectedAppsKey(pubkey) });
    setConfirmOpen(false);
    toast({
      title: `${shownText(grant.client_name)} disconnected`,
      description: "It can't use Brainstorm as you anymore.",
    });
  }

  const ring = highlight ? "animate-attention-ring rounded-xl" : "";

  return (
    <div
      id={CONNECTED_APPS_ID}
      className="scroll-mt-20 border-t border-slate-100 pt-4 dark:border-slate-800/60"
      data-testid="connected-apps"
    >
      <div className="mb-3 min-w-0">
        <h3 className="mb-0.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Connected apps
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          AI apps you allowed to use Brainstorm as you. They read; they never publish or sign.
        </p>
      </div>

      {grants.isPending ? (
        <div role="status" className="flex items-center gap-2 py-1 text-xs text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading connected apps…
        </div>
      ) : grants.isError ? (
        <div
          role="alert"
          className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border p-3 text-xs ${tone("danger").bg} ${tone("danger").border} ${tone("danger").text}`}
          data-testid="connected-apps-error"
        >
          <span className="flex min-w-0 flex-1 items-start gap-2">
            <AlertCircle className="mt-px h-4 w-4 shrink-0" aria-hidden />
            <span>Couldn't load your connected apps. {grants.error instanceof Error ? grants.error.message : ""}</span>
          </span>
          <button
            type="button"
            onClick={() => void grants.refetch()}
            disabled={grants.isFetching}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            data-testid="connected-apps-retry"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${grants.isFetching ? "animate-spin" : ""}`} aria-hidden /> Try again
          </button>
        </div>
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
        destructive
        testId="connected-app-disconnect-confirm"
      />
    </div>
  );
}
