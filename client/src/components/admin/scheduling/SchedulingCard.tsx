import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  Pencil,
  Plus,
  Trash2,
  Users2,
  LifeBuoy,
  SlidersHorizontal,
  Loader2,
  Receipt,
  ChevronLeft,
  ChevronRight,
  Search,
  X,
} from "lucide-react";
import { apiClient, type CreateSchedulingBody, type SchedulingItem, type UpdateSchedulingBody } from "@/services/api";
import { formatDuration } from "@/lib/schedulingDurations";
import { formatAiLimit } from "./aiLimit";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { PolicyFormDialog } from "./PolicyFormDialog";
import { isPublicPolicy, paidSchedulingIds } from "./paidPolicies";
import { UserResultRow } from "./UserResultRow";
import { UserTierPicker } from "./UserTierPicker";
import { AssignUsersDialog } from "./AssignUsersDialog";
import { usePolicyMembers, type PolicyMember } from "./usePolicyMembers";
import { Chip } from "@/components/ui/chip";

const POLICIES_KEY = ["/api/admin/scheduling"];
const STATS_KEY = ["/api/admin/scheduling/stats"];
const USERS_KEY = ["/api/admin/users"];
const CLIENT_PAGE = 25;

type DialogState = { mode: "create" | "edit"; initial?: SchedulingItem };
type MemberSort = "recent" | "oldest" | "az";

/**
 * Rough next-run estimate: last published + the tier's interval. The scheduler
 * ultimately decides based on queue/priority, so this is only an estimate.
 */
function nextRunLabel(lastPublished: string | null, intervalSeconds: number): string {
  if (!lastPublished) return "on next cycle";
  const last = new Date(lastPublished).getTime();
  if (!Number.isFinite(last)) return "on next cycle";
  const deltaSec = Math.round((last + intervalSeconds * 1000 - Date.now()) / 1000);
  if (deltaSec <= 0) return "due now";
  return `in ${formatDuration(deltaSec)}`;
}

/**
 * Inline user management for a single policy, rendered inside an expanded table
 * row: the assigned-user list (enriched with avatars + names + per-user tier
 * controls) plus an "Add users" button that opens the rich AssignUsersDialog.
 */
function PolicyUsersInline({ policy, policies }: { policy: SchedulingItem; policies: SchedulingItem[] }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { members, total, truncated, isLoading, isError, enriching } = usePolicyMembers(policy.id);

  const [assignOpen, setAssignOpen] = useState(false);
  const [removingPk, setRemovingPk] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<PolicyMember | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<MemberSort>("recent");
  const [neverOnly, setNeverOnly] = useState(false);
  const [page, setPage] = useState(1);

  const usersKey = ["/api/admin/scheduling", policy.id, "users"];
  const defaultPolicy = policies.find((p) => p.is_default);
  const defaultId = defaultPolicy?.id;
  const defaultName = defaultPolicy?.name ?? "default";

  // Reset to the first page whenever the filters change.
  useEffect(() => {
    setPage(1);
  }, [query, sort, neverOnly]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = members.filter((m) => {
      if (neverOnly && m.lastPublished != null) return false;
      if (!q) return true;
      return (
        (m.name?.toLowerCase().includes(q) ?? false) ||
        m.npub.toLowerCase().includes(q) ||
        m.pubkey.toLowerCase().includes(q)
      );
    });
    const ts = (v: string | null) => (v ? new Date(v).getTime() : null);
    return [...list].sort((a, b) => {
      if (sort === "az") {
        const an = a.name?.trim();
        const bn = b.name?.trim();
        if (an && bn) return an.localeCompare(bn, undefined, { sensitivity: "base" });
        if (an) return -1;
        if (bn) return 1;
        return a.npub.localeCompare(b.npub);
      }
      const at = ts(a.lastPublished);
      const bt = ts(b.lastPublished);
      if (at == null && bt == null) return 0;
      if (at == null) return 1; // never-published sorts last
      if (bt == null) return -1;
      return sort === "recent" ? bt - at : at - bt;
    });
  }, [members, query, sort, neverOnly]);

  const pages = Math.max(1, Math.ceil(filtered.length / CLIENT_PAGE));
  const clampedPage = Math.min(page, pages);
  const pageItems = filtered.slice((clampedPage - 1) * CLIENT_PAGE, clampedPage * CLIENT_PAGE);

  function refetchUsers() {
    void queryClient.invalidateQueries({ queryKey: usersKey });
    void queryClient.invalidateQueries({ queryKey: STATS_KEY });
  }

  // A release, not an assign to the default tier: an assign records the admin
  // as its source, and billing would never take a later paid tier back.
  async function handleRemove(pubkey: string) {
    setRemovingPk(pubkey);
    try {
      const out = await apiClient.clearUserSchedulingOverride(pubkey);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: usersKey }),
        queryClient.invalidateQueries({ queryKey: POLICIES_KEY }),
        queryClient.invalidateQueries({ queryKey: STATS_KEY }),
        queryClient.invalidateQueries({ queryKey: USERS_KEY }),
      ]);
      const stayed = out.scheduling_id === policy.id;
      toast({
        title: stayed ? `Still on ${out.scheduling_name}` : `Moved to ${out.scheduling_name}`,
        description: stayed
          ? "Their subscription pays for this tier, so billing put them back. Block or cancel it in Billing to move them."
          : "Billing decides their tier from here.",
      });
    } catch (e) {
      toast({
        title: "Couldn't remove user",
        description: e instanceof Error ? e.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setRemovingPk(null);
    }
  }

  const showToolbar = total > 0;
  const filteredLabel =
    !query.trim() && !neverOnly ? `${total} user${total === 1 ? "" : "s"}` : `${filtered.length} of ${total}`;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Assigned users
          </p>
          <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {total}
            {truncated ? "+" : ""} total
          </span>
        </div>
        <Button
          size="sm"
          className="no-default-hover-elevate no-default-active-elevate h-8 gap-1.5 bg-brand-deep text-xs text-white hover:bg-brand-primary"
          onClick={() => setAssignOpen(true)}
          data-testid={`add-users-${policy.id}`}
        >
          <Plus className="h-3.5 w-3.5" /> Add users
        </Button>
      </div>

      {showToolbar && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, npub, or hex…"
              className="w-full rounded-xl border border-slate-200 bg-white/80 py-1.5 pl-8 pr-3 text-xs focus:border-brand-accent/40 focus:outline-none focus:ring-2 focus:ring-brand-accent/30 dark:border-slate-800 dark:bg-slate-900/80"
              data-testid={`search-users-${policy.id}`}
            />
          </div>
          <Select value={sort} onValueChange={(v) => setSort(v as MemberSort)}>
            <SelectTrigger className="h-8 w-full rounded-xl border-slate-200 text-xs dark:border-slate-800 sm:w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="recent">Last published (newest)</SelectItem>
              <SelectItem value="oldest">Last published (oldest)</SelectItem>
              <SelectItem value="az">Name A–Z</SelectItem>
            </SelectContent>
          </Select>
          <button
            type="button"
            onClick={() => setNeverOnly((v) => !v)}
            aria-pressed={neverOnly}
            className={`h-8 whitespace-nowrap rounded-xl border px-3 text-xs font-semibold transition-colors ${
              neverOnly
                ? "border-brand-deep bg-brand-deep text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            }`}
          >
            Never published
          </button>
        </div>
      )}

      {showToolbar && (
        <div className="flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
          <span className="tabular-nums">{filteredLabel}</span>
          {enriching && (
            <span className="flex items-center gap-1">
              <Loader2 className="h-3 w-3 animate-spin" /> resolving names…
            </span>
          )}
        </div>
      )}

      {isError ? (
        <p className="text-xs text-red-500">Failed to load users.</p>
      ) : isLoading ? (
        <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400" role="status">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading users…
        </p>
      ) : total === 0 ? (
        <p className="text-xs text-slate-400 dark:text-slate-500">
          No users assigned yet. Use “Add users” to put people on this tier.
        </p>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-slate-400 dark:text-slate-500">No users match your search.</p>
      ) : (
        <div className="space-y-1">
          {pageItems.map((m) => {
            const lastLabel = m.lastPublished
              ? `Last published ${new Date(m.lastPublished).toLocaleDateString()}`
              : "Never published";
            const nextLabel = nextRunLabel(m.lastPublished, policy.schedule_interval_seconds);
            return (
              <UserResultRow
                key={m.pubkey}
                pubkey={m.pubkey}
                npub={m.npub}
                name={m.name}
                picture={m.picture}
                subtitle={
                  <span title="Next run is estimated from the tier interval; the scheduler may adjust it based on queue and priority.">
                    {lastLabel}
                    <span className="text-slate-300 dark:text-slate-600"> · </span>
                    Next ~ {nextLabel}
                  </span>
                }
                trailing={
                  <>
                    <UserTierPicker
                      pubkey={m.pubkey}
                      schedulingId={policy.id}
                      schedulingName={policy.name}
                      policies={policies}
                      onChanged={refetchUsers}
                      displayName={m.name}
                      picture={m.picture}
                    />
                    <button
                      type="button"
                      aria-label="Move to default tier"
                      disabled={removingPk === m.pubkey || defaultId == null || policy.is_default}
                      title={
                        policy.is_default ? "This is the default tier" : `Move to the default “${defaultName}” tier`
                      }
                      onClick={() => setConfirmRemove(m)}
                      className="rounded-md p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400 dark:text-slate-500 dark:hover:bg-red-500/10 dark:disabled:hover:text-slate-500"
                    >
                      {removingPk === m.pubkey ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <X className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </>
                }
              />
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
          <button
            type="button"
            disabled={clampedPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="h-3 w-3" /> Prev
          </button>
          <span className="tabular-nums">
            Page {clampedPage} of {pages}
          </span>
          <button
            type="button"
            disabled={clampedPage >= pages}
            onClick={() => setPage((p) => p + 1)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
          >
            Next <ChevronRight className="h-3 w-3" />
          </button>
        </div>
      )}

      <AssignUsersDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        policyId={policy.id}
        policyName={policy.name}
        onAssigned={() => void queryClient.invalidateQueries({ queryKey: usersKey })}
      />

      <Dialog open={!!confirmRemove} onOpenChange={(o) => !o && setConfirmRemove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move user to the default tier?</DialogTitle>
            <DialogDescription>
              {confirmRemove
                ? `“${confirmRemove.name || confirmRemove.npub.slice(0, 16) + "…"}” will move from “${policy.name}” to the default “${defaultName}” tier, and billing decides their tier from here: a paying subscriber goes back to the tier they pay for.`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmRemove(null)}>
              Cancel
            </Button>
            <Button
              className="no-default-hover-elevate no-default-active-elevate bg-brand-deep text-white hover:bg-brand-primary"
              onClick={() => {
                const pk = confirmRemove?.pubkey;
                setConfirmRemove(null);
                if (pk) void handleRemove(pk);
              }}
            >
              Move to {defaultName}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SchedulingCard({ active }: { active: boolean }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, isError, refetch } = useQuery<SchedulingItem[]>({
    queryKey: POLICIES_KEY,
    queryFn: () => apiClient.getSchedulingPolicies(),
    enabled: active,
  });
  const policies = data ?? [];

  // Which policies a PAID billing plan grants — badge them so admins can tell
  // "subscribers pay for this cadence" from ordinary policies. Best-effort:
  // if the billing endpoint isn't live, nothing is badged and nothing breaks.
  const mappingsQuery = useQuery({
    queryKey: ["/api/admin/billing/plans"],
    queryFn: () => apiClient.getAdminBillingPlanMappings(),
    enabled: active,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const paidPolicyIds = paidSchedulingIds(mappingsQuery.data ?? []);

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingEnabled, setPendingEnabled] = useState<Record<number, boolean>>({});
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SchedulingItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function toggleExpand(id: number) {
    setExpandedId((cur) => (cur === id ? null : id));
  }

  async function handleDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiClient.deleteSchedulingPolicy(confirmDelete.id);
      await queryClient.invalidateQueries({ queryKey: POLICIES_KEY });
      setConfirmDelete(null);
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setDeleting(false);
    }
  }

  function clearPending(id: number) {
    setPendingEnabled((m) => {
      const next = { ...m };
      delete next[id];
      return next;
    });
  }

  // One PATCH per policy at a time. A quick double toggle sent two with opposite
  // `enabled`, and whichever landed last won; now the switch flips at once and
  // the requests go in order, the last one carrying the last intent.
  const sendingEnabled = useRef(new Set<number>());
  const wantedEnabled = useRef(new Map<number, boolean>());

  async function handleToggleEnabled(p: SchedulingItem) {
    const next = !(wantedEnabled.current.get(p.id) ?? pendingEnabled[p.id] ?? p.enabled);
    wantedEnabled.current.set(p.id, next);
    setPendingEnabled((m) => ({ ...m, [p.id]: next }));
    if (sendingEnabled.current.has(p.id)) return; // the request in flight sends it next
    sendingEnabled.current.add(p.id);
    try {
      let sent: boolean | undefined;
      while (wantedEnabled.current.get(p.id) !== sent) {
        sent = wantedEnabled.current.get(p.id)!;
        await apiClient.updateSchedulingPolicy(p.id, { enabled: sent });
      }
      await queryClient.invalidateQueries({ queryKey: POLICIES_KEY });
      clearPending(p.id);
    } catch (e) {
      clearPending(p.id); // revert to server truth
      await queryClient.invalidateQueries({ queryKey: POLICIES_KEY });
      toast({
        title: "Couldn't update policy",
        description: e instanceof Error ? e.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      sendingEnabled.current.delete(p.id);
      wantedEnabled.current.delete(p.id);
    }
  }

  async function handleSubmit(body: CreateSchedulingBody | UpdateSchedulingBody) {
    const editing = dialog?.mode === "edit" && dialog.initial;
    setSubmitting(true);
    try {
      if (editing) {
        await apiClient.updateSchedulingPolicy(dialog!.initial!.id, body);
      } else {
        await apiClient.createSchedulingPolicy(body as CreateSchedulingBody);
      }
      await queryClient.invalidateQueries({ queryKey: POLICIES_KEY });
      setDialog(null);
      toast({ title: editing ? "Policy updated" : "Policy created" });
    } catch (e) {
      toast({
        title: editing ? "Update failed" : "Create failed",
        description: e instanceof Error ? e.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {policies.length > 0
            ? `${policies.length} tier${policies.length === 1 ? "" : "s"} · expand a row to manage its users`
            : "Define tiers for automatic GrapeRank recalculation"}
        </p>
        <Button
          size="sm"
          className="no-default-hover-elevate no-default-active-elevate h-8 gap-1.5 bg-brand-deep text-xs text-white hover:bg-brand-primary"
          onClick={() => setDialog({ mode: "create" })}
          data-testid="button-new-policy"
        >
          <Plus className="h-3.5 w-3.5" />
          New policy
        </Button>
      </div>

      {isError ? (
        <div className="py-10 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">Failed to load scheduling policies.</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-2 inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Retry
          </button>
        </div>
      ) : isLoading ? (
        <p className="flex items-center gap-1.5 py-6 text-sm text-slate-500 dark:text-slate-400" role="status">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading scheduling policies…
        </p>
      ) : policies.length === 0 ? (
        <div className="py-10 text-center">
          <p className="text-sm font-semibold text-slate-400 dark:text-slate-500">No scheduling policies.</p>
          <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
            Create a tier to control how often GrapeRank recalculates.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left" data-testid="table-scheduling-policies">
            <thead>
              <tr className="border-b border-slate-200/60 dark:border-slate-800/60">
                <th className="w-8 px-2 py-2" />
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Policy
                </th>
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Priority
                </th>
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Interval
                </th>
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Manual quota
                </th>
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  AI tokens
                </th>
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Users
                </th>
                <th className="px-2 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Enabled
                </th>
                <th className="px-2 py-2 text-right text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {policies.map((p) => {
                const isExpanded = expandedId === p.id;
                const on = pendingEnabled[p.id] ?? p.enabled;
                return (
                  <Fragment key={p.id}>
                    <tr
                      className="border-b border-slate-100 transition-colors hover:bg-brand-primary/10 dark:border-slate-800/60 dark:hover:bg-brand-primary/10"
                      data-testid={`row-policy-${p.id}`}
                    >
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          aria-label={isExpanded ? "Collapse row" : "Expand row"}
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpand(p.id)}
                          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-brand-accent/10 hover:text-brand-deep dark:text-slate-500"
                        >
                          <ChevronDown
                            className={`h-3.5 w-3.5 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                          />
                        </button>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-2">
                          <span className="text-[13px] font-semibold text-slate-800 dark:text-slate-200">{p.name}</span>
                          {p.is_default && (
                            <Chip size="sm" tone="accent">
                              Default
                            </Chip>
                          )}
                          {isPublicPolicy(p) && (
                            <Chip
                              size="sm"
                              tone="sky"
                              title="A plan mapped to this policy can be sold on the pricing page"
                              data-testid={`policy-public-${p.id}`}
                            >
                              Public
                            </Chip>
                          )}
                          {p.support_included && (
                            <Chip
                              size="sm"
                              tone="violet"
                              icon={LifeBuoy}
                              title="Users on this policy can file support tickets"
                              data-testid={`policy-support-${p.id}`}
                            >
                              Support
                            </Chip>
                          )}
                          {p.score_tuning_included && (
                            <Chip
                              size="sm"
                              tone="violet"
                              icon={SlidersHorizontal}
                              title="Users on this policy can choose their score algorithm and edit their weights"
                              data-testid={`policy-tuning-${p.id}`}
                            >
                              Tuning
                            </Chip>
                          )}
                          {paidPolicyIds.has(p.id) && !isPublicPolicy(p) && (
                            <Chip
                              size="sm"
                              tone="amber"
                              title="A plan grants this policy, but it is not public — that plan is dropped from the pricing page"
                              data-testid={`policy-not-public-${p.id}`}
                            >
                              Not public
                            </Chip>
                          )}
                          {paidPolicyIds.has(p.id) && (
                            <Chip
                              size="sm"
                              tone="emerald"
                              icon={Receipt}
                              title="Granted by a paid billing plan — subscribers pay for this cadence"
                              data-testid={`policy-paid-${p.id}`}
                            >
                              Paid
                            </Chip>
                          )}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-[13px] tabular-nums text-slate-700 dark:text-slate-200">
                        {p.priority}
                      </td>
                      <td
                        className="px-2 py-2.5 text-[13px] text-slate-700 dark:text-slate-200"
                        title={`${p.schedule_interval_seconds}s`}
                      >
                        {formatDuration(p.schedule_interval_seconds)}
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-2.5 text-[13px] text-slate-700 dark:text-slate-200"
                        title={`${p.manual_quota_window_seconds}s window`}
                      >
                        {p.manual_quota_limit} / {formatDuration(p.manual_quota_window_seconds)}
                      </td>
                      <td
                        className="whitespace-nowrap px-2 py-2.5 text-[13px] text-slate-700 dark:text-slate-200"
                        data-testid={`policy-ai-${p.id}`}
                        title={
                          p.ai_token_limit === undefined
                            ? "This server doesn't meter Brainstorm AI yet"
                            : p.ai_token_limit === null
                              ? "Brainstorm AI with no token limit"
                              : p.ai_token_limit === 0
                                ? "Brainstorm AI is off for this policy"
                                : `${p.ai_token_limit.toLocaleString("en")} tokens per ${p.ai_token_window_seconds ?? 0}s`
                        }
                      >
                        {formatAiLimit(p.ai_token_limit, p.ai_token_window_seconds)}
                      </td>
                      <td className="px-2 py-2.5">
                        <button
                          type="button"
                          onClick={() => toggleExpand(p.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-brand-accent/20 bg-brand-accent/10 px-2 py-1 text-[11px] font-semibold text-brand-deep transition-colors hover:bg-brand-accent/20"
                        >
                          <Users2 className="h-3 w-3" /> Manage
                        </button>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={on}
                            onCheckedChange={() => void handleToggleEnabled(p)}
                            aria-label={`Toggle ${p.name}`}
                            className="data-[state=checked]:!bg-brand-deep"
                          />
                          <span className="w-14 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {on ? "Enabled" : "Disabled"}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label="Edit"
                            title="Edit policy"
                            onClick={() => setDialog({ mode: "edit", initial: p })}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-brand-accent/10 hover:text-brand-deep dark:text-slate-400"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete"
                            disabled={p.is_default}
                            title={p.is_default ? "The default policy can't be deleted" : "Delete policy"}
                            onClick={() => {
                              setDeleteError(null);
                              setConfirmDelete(p);
                            }}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-500 dark:text-slate-400 dark:hover:bg-red-500/10 dark:disabled:hover:text-slate-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr data-testid={`row-policy-users-${p.id}`}>
                        <td
                          colSpan={9}
                          className="border-b border-slate-100 bg-slate-50/60 px-4 py-4 dark:border-slate-800/60 dark:bg-slate-900/60"
                        >
                          <PolicyUsersInline policy={p} policies={policies} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {dialog && (
        <PolicyFormDialog
          open
          mode={dialog.mode}
          initial={dialog.initial}
          submitting={submitting}
          onOpenChange={(o) => !o && setDialog(null)}
          onSubmit={handleSubmit}
        />
      )}

      <Dialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete scheduling policy</DialogTitle>
            <DialogDescription>
              {confirmDelete ? `Delete "${confirmDelete.name}"? This cannot be undone.` : ""}
            </DialogDescription>
          </DialogHeader>
          {deleteError && <p className="text-sm text-red-500">{deleteError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
              Delete policy
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
