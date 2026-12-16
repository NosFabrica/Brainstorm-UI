/**
 * The Growth tab: who's new and who's engaged in the dashboard's range, for
 * the team's glance and for outreach. Four segments of the range's people
 * (growthCohorts), crossed with a search, their tier and Brainstorm's score,
 * sorted by a column, one list beneath; a row opens the person in the Users
 * tab. Nothing the backend and relays don't already serve. Admin-only, like
 * the page.
 */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { nip19 } from "nostr-tools";
import { ChevronDown, ChevronUp, ChevronsUpDown, Copy, ExternalLink, MoreHorizontal, Search } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { copyToClipboard } from "@/lib/clipboard";
import { useToast } from "@/hooks/use-toast";
import { useAuthorRanks } from "@/hooks/useLensRanks";
import { houseObserverQuery } from "@/lib/houseObserverQuery";
import type { AdminRange } from "@/pages/adminRange";
import { loginClientName } from "@/pages/admin/loginClients";
import { countByClient, growthCohorts, type GrowthCohorts, type GrowthPerson, type RunRecord } from "./growthCohorts";

type Profile = { name?: string; picture?: string };
type Segment = keyof Omit<GrowthCohorts, "active">;
type SortKey = "lastRun" | "firstRun" | "runs" | "score";
type Scored = "" | "scored" | "unscored";

/** Each segment, what it means, and the outreach it suggests. */
const SEGMENTS: { key: Segment; label: string; meaning: string }[] = [
  { key: "fresh", label: "New", meaning: "first run in this range — a welcome, and a check-in if they don't return" },
  {
    key: "selfTriggered",
    label: "Self-triggered",
    meaning: "came back and clicked Calculate themselves — the engaged; on Free, the ones to tell about Priority",
  },
  {
    key: "scheduledOnly",
    label: "Scheduled only",
    meaning: "ran in this range, but only by the scheduler — engaged by default, not by choice",
  },
  {
    key: "dormant",
    label: "Dormant",
    meaning:
      'ran before this range and not since. "Never came back" is one run ever (sign-up or seeding); "came back N×" is someone who used it and stopped — the ones to win back',
  },
];

/**
 * The outreach the segments are built for. None of it sends yet — these
 * are the campaigns the team is deciding on, named so an admin knows why
 * each segment exists.
 */
const OUTREACH: { label: string; why: string }[] = [
  { label: "Support DM", why: "a Nostr DM from the support key" },
  { label: "Product update", why: "what's new, to everyone active" },
  { label: "Priority offer", why: "self-triggered on Free" },
  { label: "Win-back", why: "dormant, scored" },
];

const DAY_MS = 86_400_000;

const SELECT_CLASS =
  "rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200";

export function GrowthCard({
  records,
  range,
  isLoading,
  profiles,
  tiers,
  signupClients,
  onOpenPerson,
}: {
  records: RunRecord[];
  range: AdminRange;
  isLoading: boolean;
  profiles: Map<string, Profile>;
  /** Each person's scheduling tier, from the users directory. */
  tiers: Map<string, string>;
  /** Each person's signup client, from the users directory. */
  signupClients: ReadonlyMap<string, string | null>;
  /** A row's click: the person, to open in the Users tab. */
  onOpenPerson: (pubkey: string) => void;
}) {
  const { toast } = useToast();
  const [segment, setSegment] = useState<Segment>("fresh");
  const [search, setSearch] = useState("");
  const [tier, setTier] = useState("");
  const [scored, setScored] = useState<Scored>("");
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "lastRun", dir: "desc" });
  // The system observer runs every period; it isn't a user.
  const observer = useQuery(houseObserverQuery);
  const cohorts = useMemo(
    () => growthCohorts(records, { range, now: Date.now(), exclude: observer.data ? [observer.data] : [] }),
    [records, range, observer.data],
  );
  const segmentPeople = cohorts[segment];
  const newByClient = useMemo(() => countByClient(cohorts.fresh, signupClients), [cohorts.fresh, signupClients]);
  const pubkeys = useMemo(() => segmentPeople.map((p) => p.pubkey), [segmentPeople]);
  // The house lens, from the store: its 10040, then its scorer's ranks (hooks/useLensRanks).
  const ranks = useAuthorRanks(pubkeys, "house", { minMs: 300_000 });
  const rankOf = (pubkey: string) => ranks.ranks.get(pubkey);
  const tierOptions = useMemo(() => [...new Set([...tiers.values()].filter(Boolean))].sort(), [tiers]);

  const people = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = (p: GrowthPerson) => {
      if (tier && tiers.get(p.pubkey) !== tier) return false;
      const rank = rankOf(p.pubkey);
      if (scored === "scored" && rank === undefined) return false;
      if (scored === "unscored" && rank !== undefined) return false;
      if (!q) return true;
      const name = profiles.get(p.pubkey)?.name?.toLowerCase() ?? "";
      return name.includes(q) || p.pubkey.startsWith(q) || nip19.npubEncode(p.pubkey).startsWith(q);
    };
    const value = (p: GrowthPerson) =>
      sort.key === "lastRun"
        ? p.lastRunMs
        : sort.key === "firstRun"
          ? p.firstRunMs
          : sort.key === "runs"
            ? p.runs
            : (rankOf(p.pubkey) ?? -1);
    const sign = sort.dir === "desc" ? -1 : 1;
    return segmentPeople.filter(matches).sort((a, b) => sign * (value(a) - value(b)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rankOf reads ranks.ranks
  }, [segmentPeople, search, tier, scored, sort, tiers, profiles, ranks.ranks]);

  const meaning = SEGMENTS.find((s) => s.key === segment)!.meaning;
  const toggleSort = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === "desc" ? "asc" : "desc") : "desc" }));
  const copyNpubs = async () => {
    const ok = await copyToClipboard(people.map((p) => nip19.npubEncode(p.pubkey)).join("\n"), {});
    toast({ title: ok ? `Copied ${people.length} npub${people.length === 1 ? "" : "s"}` : "Couldn't copy" });
  };

  return (
    <div
      className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-sm dark:shadow-none"
      data-testid="card-growth"
    >
      <div className="border-b border-brand-accent/10 px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            className="inline-flex flex-wrap gap-0.5 self-start rounded-lg border-2 border-brand-accent/40 bg-white p-1 shadow-sm dark:bg-slate-900"
            role="tablist"
            aria-label="Segment"
            data-testid="growth-segments"
          >
            {SEGMENTS.map((s) => (
              <button
                key={s.key}
                type="button"
                role="tab"
                aria-selected={segment === s.key}
                onClick={() => setSegment(s.key)}
                className={`cursor-pointer rounded-md px-3 py-1 text-[11px] font-bold transition-all active:scale-95 ${segment === s.key ? "bg-brand-primary text-white shadow-md ring-1 ring-brand-primary/[0.4]" : "bg-slate-50 text-slate-600 hover:bg-brand-accent/10 hover:text-brand-deep hover:shadow-sm dark:bg-slate-900 dark:text-slate-300"}`}
                data-testid={`growth-segment-${s.key}`}
              >
                {s.label} · {cohorts[s.key].length}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, npub, pubkey…"
                className={`${SELECT_CLASS} w-56 pl-7`}
                aria-label="Search people"
                data-testid="input-growth-search"
              />
            </div>
            <select
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              className={SELECT_CLASS}
              aria-label="Tier"
              data-testid="select-growth-tier"
            >
              <option value="">Any tier</option>
              {tierOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={scored}
              onChange={(e) => setScored(e.target.value as Scored)}
              className={SELECT_CLASS}
              aria-label="Scored"
              data-testid="select-growth-scored"
            >
              <option value="">Any score</option>
              <option value="scored">Scored</option>
              <option value="unscored">Unscored</option>
            </select>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void copyNpubs()}
              disabled={people.length === 0}
              data-testid="button-copy-npubs"
            >
              <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy {people.length} npub{people.length === 1 ? "" : "s"}
            </Button>
          </div>
        </div>
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400" data-testid="growth-meaning">
          {meaning}. Runs: self is their own click after their first run (the first is sign-up or seeding — and an
          admin's "Trigger recalculation" still counts as self until the server stamps it apart). Score: Brainstorm's
          own view, 0–100.
        </p>
        {newByClient.length > 0 && (
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400" data-testid="growth-new-by-client">
            New by signup client: {newByClient.map(([client, n]) => `${loginClientName(client)} ${n}`).join(" · ")}
          </p>
        )}
      </div>
      {isLoading && segmentPeople.length === 0 ? (
        <p className="px-5 py-6 text-xs text-slate-500">Loading the year's runs…</p>
      ) : people.length === 0 ? (
        <p className="px-5 py-6 text-xs text-slate-500" data-testid="growth-list">
          {segmentPeople.length === 0 ? "No one in this range." : "No one matches these filters."}
        </p>
      ) : (
        <table className="w-full text-xs" data-testid="growth-list">
          <thead className="text-[10px] uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-4 py-2 text-left sm:px-5">Person</th>
              <th className="px-3 py-2 text-left">
                <SortHeader
                  label="First run"
                  active={sort.key === "firstRun"}
                  dir={sort.dir}
                  onClick={() => toggleSort("firstRun")}
                  testId="first-run"
                />
              </th>
              <th className="px-3 py-2 text-left">
                <SortHeader
                  label="Last run"
                  active={sort.key === "lastRun"}
                  dir={sort.dir}
                  onClick={() => toggleSort("lastRun")}
                  testId="last-run"
                />
              </th>
              <th className="px-3 py-2 text-right">
                <SortHeader
                  label="Runs"
                  active={sort.key === "runs"}
                  dir={sort.dir}
                  onClick={() => toggleSort("runs")}
                  testId="runs"
                />
              </th>
              <th className="px-4 py-2 text-right sm:px-5">
                <SortHeader
                  label="Score"
                  active={sort.key === "score"}
                  dir={sort.dir}
                  onClick={() => toggleSort("score")}
                  testId="score"
                />
              </th>
              <th className="w-10 px-2 py-2" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const npub = nip19.npubEncode(p.pubkey);
              const prof = profiles.get(p.pubkey);
              const rank = rankOf(p.pubkey);
              return (
                <tr
                  key={p.pubkey}
                  className="cursor-pointer border-t border-slate-100 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/60"
                  onClick={() => onOpenPerson(p.pubkey)}
                  title="Open in the Users tab"
                >
                  <td className="px-4 py-2 sm:px-5">
                    <div className="flex items-center gap-2">
                      {prof?.picture ? (
                        <img src={prof.picture} alt="" className="h-6 w-6 rounded-full object-cover" />
                      ) : (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500 dark:bg-slate-800">
                          {(prof?.name ?? npub.slice(5, 6)).slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-slate-800 dark:text-slate-100">
                          {prof?.name ?? `${npub.slice(0, 12)}…`}
                        </span>
                        <span className="block font-mono text-[10px] text-slate-400">
                          {npub.slice(0, 16)}…{tiers.get(p.pubkey) ? ` · ${tiers.get(p.pubkey)}` : ""}
                        </span>
                        {segment === "dormant" && (
                          <span className="block text-[10px] text-amber-700 dark:text-amber-400">
                            Quiet {Math.max(1, Math.floor((Date.now() - p.lastRunMs) / DAY_MS))}d ·{" "}
                            {p.runs <= 1 ? "never came back" : `came back ${p.runs - 1}×`}
                          </span>
                        )}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-2 tabular-nums text-slate-600 dark:text-slate-300">
                    {new Date(p.firstRunMs).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-slate-600 dark:text-slate-300">
                    {new Date(p.lastRunMs).toLocaleString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums" data-testid={`growth-runs-${p.pubkey}`}>
                    <span className="font-semibold">{p.runs}</span>
                    <span className="block text-[10px] text-slate-400">
                      {p.selfRuns} self · {p.scheduledRuns} sched
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums sm:px-5" data-testid={`growth-score-${p.pubkey}`}>
                    {rank === undefined ? "—" : rank}
                  </td>
                  <td className="px-2 py-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <PersonMenu
                      pubkey={p.pubkey}
                      onCopy={() => {
                        void copyToClipboard(npub, {}).then((ok) =>
                          toast({ title: ok ? "Copied npub" : "Couldn't copy" }),
                        );
                      }}
                      onOpen={() => onOpenPerson(p.pubkey)}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function SortHeader({
  label,
  active,
  dir,
  onClick,
  testId,
}: {
  label: string;
  active: boolean;
  dir: "asc" | "desc";
  onClick: () => void;
  testId: string;
}) {
  const Icon = active ? (dir === "asc" ? ChevronUp : ChevronDown) : ChevronsUpDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 uppercase tracking-wide hover:text-slate-800 dark:hover:text-slate-200"
      data-testid={`sort-growth-${testId}`}
    >
      {label}
      <Icon className={`h-3 w-3 ${active ? "" : "opacity-40"}`} />
    </button>
  );
}

/** A person's menu: what works today, and the outreach that's coming. */
function PersonMenu({ pubkey, onCopy, onOpen }: { pubkey: string; onCopy: () => void; onOpen: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          aria-label="Person actions"
          data-testid={`growth-menu-${pubkey}`}
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={onOpen} data-testid="growth-action-open">
          <ExternalLink className="mr-2 h-3.5 w-3.5" /> Open in Users
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onCopy} data-testid="growth-action-copy">
          <Copy className="mr-2 h-3.5 w-3.5" /> Copy npub
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Outreach · coming soon
        </DropdownMenuLabel>
        {OUTREACH.map((o) => (
          <DropdownMenuItem key={o.label} disabled className="flex-col items-start gap-0">
            <span className="flex w-full items-center justify-between">
              {o.label}
              <span className="text-[10px] text-slate-400">Soon</span>
            </span>
            <span className="text-[10px] text-slate-400">{o.why}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
