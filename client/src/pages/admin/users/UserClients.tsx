import { useQuery } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { SectionHeader } from "@/components/ui/section-header";
import { apiClient, type AdminLoginClient } from "@/services/api";
import { formatDay } from "../format";
import { loginClientName } from "../loginClients";

const TH = "px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300";
const TD = "px-3 py-2 text-[10px] text-slate-700 dark:text-slate-200";

/** The clients a user logged in from: what we resolved, beside the tag and origin it came from. */
export function UserClients({ pubkey }: { pubkey: string }) {
  const query = useQuery<AdminLoginClient[]>({
    queryKey: ["/api/admin/users", pubkey, "clients"],
    queryFn: () => apiClient.getAdminUserClients(pubkey),
    staleTime: 30_000,
  });

  return (
    <Card className="p-4">
      <SectionHeader kicker="Clients" className="mb-3" />
      {query.isLoading ? (
        <div className="h-5 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
      ) : query.isError ? (
        <p className="text-xs text-red-600 dark:text-red-400">Failed to load login clients</p>
      ) : !query.data?.length ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">No logins recorded</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800">
                <th className={TH}>Client</th>
                <th className={TH} title="The NIP-89 client tag on the login event">
                  Tag
                </th>
                <th className={TH} title="The host the login came from">
                  Origin
                </th>
                <th className={TH}>First seen</th>
                <th className={TH}>Last seen</th>
                <th className={TH}>Logins</th>
              </tr>
            </thead>
            <tbody>
              {query.data.map((c, i) => (
                <tr
                  key={`${c.client}-${c.client_tag}-${c.origin_host}-${i}`}
                  className="border-b border-slate-100 last:border-0 dark:border-slate-800/60"
                  data-testid="row-login-client"
                >
                  <td className={`${TD} font-semibold`}>{loginClientName(c.client)}</td>
                  <td className={TD}>{c.client_tag ?? "—"}</td>
                  <td className={`${TD} font-mono`}>{c.origin_host ?? "—"}</td>
                  <td className={TD}>{formatDay(c.first_seen)}</td>
                  <td className={TD}>{formatDay(c.last_seen)}</td>
                  <td className={`${TD} tabular-nums`}>{c.login_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
