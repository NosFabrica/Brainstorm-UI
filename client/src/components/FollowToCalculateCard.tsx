import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { Loader2, ArrowRight, Search as SearchIcon, X, Users } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { PersonRow, type PersonLite } from "@/components/PersonRow";
import { ConfirmNewFollowListDialog } from "@/components/ConfirmNewFollowListDialog";
import { SUGGESTED_ACCOUNTS } from "@/lib/suggestedAccounts";
import { SEED_FOLLOW_HEX } from "@/services/nostr";
import { HOUSE_POV, suggestProfiles } from "@/services/search";
import { triggerScoringAndAnchor } from "@/services/trustAnchor";
import { scoringNotice, scoringToast, type ScoringStart } from "@/lib/scoringStart";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import {
  followPubkeys,
  recoverFollowListFromRelay,
  type FollowListDelivery,
  type FollowOptions,
} from "@/services/socialActions";
import type { SearchResult } from "@/lib/profileSearch";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { useToast } from "@/hooks/use-toast";
import { nameIn, resultName } from "@/lib/displayName";

/**
 * Compact "follow a few accounts → calculate" card for the dashboard's no-follows
 * state. Reuses the same suggested list + PersonRow + follow/scoring primitives as
 * the /welcome onboarding, so a brand-new user can start their Web of Trust without
 * leaving the dashboard. On commit it publishes the follows, triggers GrapeRank
 * once the server has them, and hands onDone what the trigger came to: only a
 * queued run is the dashboard's "Calculating…" state.
 */
export function FollowToCalculateCard({
  onDone,
  className = "",
}: {
  onDone?: (start: ScoringStart) => void;
  className?: string;
}) {
  const identity = useActiveAccountDisplay();
  const { toast } = useToast();

  // NosFabrica is preselected (low friction so scoring can run); the rest are
  // offered, off by default.
  const curated = useMemo(() => {
    const seen = new Set<string>();
    const list: { pubkey: string; fallbackName: string; preselect: boolean }[] = [];
    const add = (pubkey: string, fallbackName: string, preselect: boolean) => {
      if (!pubkey || seen.has(pubkey)) return;
      seen.add(pubkey);
      list.push({ pubkey, fallbackName, preselect });
    };
    add(SEED_FOLLOW_HEX, "NosFabrica", true);
    for (const s of SUGGESTED_ACCOUNTS) add(s.pubkey, s.name, false);
    return list;
  }, []);

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(curated.filter((c) => c.preselect).map((c) => c.pubkey)),
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);

  const profileMap = useLiveProfiles(curated.map((c) => c.pubkey));

  const curatedPeople: PersonLite[] = useMemo(() => {
    const map = profileMap;
    return curated.map((c) => {
      const p = map?.get(c.pubkey);
      return {
        pubkey: c.pubkey,
        name: nameIn(p) ?? c.fallbackName,
        nip05: p?.nip05,
        picture: p?.picture,
      };
    });
  }, [curated, profileMap]);

  const [peopleInfo, setPeopleInfo] = useState<Map<string, PersonLite>>(() => new Map());
  useEffect(() => {
    setPeopleInfo((prev) => {
      const next = new Map(prev);
      for (const p of curatedPeople) next.set(p.pubkey, p);
      for (const r of results)
        next.set(r.pubkey, { pubkey: r.pubkey, name: resultName(r), nip05: r.nip05, picture: r.picture });
      return next;
    });
  }, [curatedPeople, results]);

  const selectedPeople = useMemo(
    () => Array.from(selected).map((pk) => peopleInfo.get(pk) ?? { pubkey: pk }),
    [selected, peopleInfo],
  );
  const preselectCount = curated.filter((c) => c.preselect).length;
  const visiblePeople = showAll ? curatedPeople : curatedPeople.slice(0, preselectCount + 2);
  const hiddenCount = curatedPeople.length - visiblePeople.length;

  const toggle = (pk: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(pk)) next.delete(pk);
      else next.add(pk);
      return next;
    });

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const search = async () => {
      try {
        const r = await suggestProfiles(q, { pov: HOUSE_POV }, { limit: 12 });
        if (!cancelled) setResults(r);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    };
    const timer = setTimeout(() => void search(), 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const count = selected.size;

  // followPubkeys refused to create a first-ever list without the user's say-so
  // (imported key, nothing found on relays) — the pending picks wait on the
  // confirmation dialog.
  const [confirmPks, setConfirmPks] = useState<string[] | null>(null);
  // Ref mirror for the async relay search: by the time it resolves, the
  // closure's `confirmPks` is stale, and a cancel-while-searching must be seen.
  const confirmPksRef = useRef<string[] | null>(null);
  confirmPksRef.current = confirmPks;

  const afterPublish = async (followList: Promise<FollowListDelivery> | undefined) => {
    if (!identity?.pubkey) return setBusy(false);
    // The kind-10040 no longer rides along: activation is its own step on
    // the /setup checklist, nudged by the header banner and setup card.
    let start: ScoringStart = { status: "followsNotReady" };
    // Scoring runs only on follows the server holds.
    if ((await followList) === "ingested") {
      start = await triggerScoringAndAnchor(identity.pubkey);
      toast(scoringToast(start, "Calculating your trust network"));
    } else toast(scoringNotice(start));
    onDone?.(start);
    // A queued run replaces the card with the calculating state; anything else leaves it usable.
    if (start.status !== "queued") setBusy(false);
  };

  const runCommit = async (pks: string[], opts?: FollowOptions) => {
    setBusy(true);
    const res = await followPubkeys(pks, opts);
    if (res.cancelled) {
      setBusy(false);
      return;
    }
    if (res.needsBaseConfirmation) {
      setBusy(false);
      setConfirmPks(pks);
      return;
    }
    if (!res.success) {
      setBusy(false);
      toast({
        variant: "destructive",
        title: "Couldn't save your follows",
        description: res.error || "Please try again.",
      });
      return;
    }
    await afterPublish(res.followList);
  };

  const commit = () => {
    const pks = Array.from(selected);
    if (!pks.length || busy) return;
    void runCommit(pks);
  };

  // The dialog's recovery path — same contract as WelcomePage's: a verified
  // find closes the dialog and resumes the publish on the recovered base
  // (passed as `cachedBase`; the floor write alone can fail silently and would
  // loop the dialog). Not-found/error outcomes are the dialog's to render.
  const searchRelay = async (url: string) => {
    if (!identity?.pubkey) return { found: false as const, error: "Not signed in" };
    const res = await recoverFollowListFromRelay(identity.pubkey, url);
    if (res.found) {
      const pks = confirmPksRef.current; // null ⇒ the user cancelled mid-search
      setConfirmPks(null);
      toast({
        title: "Follow list found",
        description: `Recovered ${res.follows} follow${res.follows === 1 ? "" : "s"} — adding your new follows to it.`,
      });
      if (pks) void runCommit(pks, { cachedBase: res.event });
    }
    return res;
  };

  return (
    <div
      className={`rounded-2xl border border-brand-primary/20 bg-white/70 p-4 backdrop-blur-xl dark:bg-slate-900/70 sm:p-5 ${className}`}
      data-testid="dashboard-follow-card"
    >
      <div className="mb-1 flex items-center gap-2">
        <Users className="h-4 w-4 text-brand-link" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Follow a few accounts to begin</h3>
      </div>
      <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
        Your network is built from who you follow. Pick at least one so we can calculate your scores.
      </p>

      <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
        {visiblePeople.map((p) => (
          <PersonRow key={p.pubkey} person={p} selected={selected.has(p.pubkey)} onToggle={() => toggle(p.pubkey)} />
        ))}
      </div>
      {!showAll && hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="mt-1 text-xs font-semibold text-brand-link hover:underline"
          data-testid="follow-card-show-more"
        >
          Show {hiddenCount} more
        </button>
      )}

      {/* Search */}
      <div className="relative mt-3">
        <SearchIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or nip-05…"
          className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 placeholder:text-slate-400 focus:border-brand-primary focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:placeholder:text-slate-500"
          data-testid="follow-card-search"
        />
        {searching && (
          <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400 dark:text-slate-500" />
        )}
      </div>
      {results.length > 0 && (
        <div className="mt-1 divide-y divide-slate-100 dark:divide-slate-800/60">
          {results.map((r) => (
            <PersonRow
              key={r.pubkey}
              person={{ pubkey: r.pubkey, name: resultName(r), nip05: r.nip05, picture: r.picture }}
              selected={selected.has(r.pubkey)}
              onToggle={() => toggle(r.pubkey)}
            />
          ))}
        </div>
      )}

      {/* Selected tray + commit */}
      <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
          Following {count}
        </p>
        {count > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {selectedPeople.slice(0, 8).map((p) => {
              const name = p.name || p.pubkey.slice(0, 8) + "…";
              return (
                <button
                  key={p.pubkey}
                  type="button"
                  onClick={() => toggle(p.pubkey)}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-1 pr-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <Avatar className="h-4 w-4 rounded-full">
                    {p.picture ? <AvatarImage src={p.picture} alt={name} className="object-cover" /> : null}
                    <AvatarFallback className="overflow-hidden rounded-full">
                      <DefaultAvatarImg />
                    </AvatarFallback>
                  </Avatar>
                  {name} <X className="h-3 w-3 text-slate-400 dark:text-slate-500" />
                </button>
              );
            })}
            {selectedPeople.length > 8 && (
              <span className="self-center text-xs text-slate-400 dark:text-slate-500">
                +{selectedPeople.length - 8}
              </span>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={commit}
          disabled={count === 0 || busy}
          className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-primary text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-50"
          data-testid="follow-card-commit"
        >
          {busy ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Starting…
            </>
          ) : (
            <>
              Follow {count > 0 ? count : ""} &amp; calculate my scores <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </div>

      <ConfirmNewFollowListDialog
        open={confirmPks !== null}
        busy={busy}
        onSearchRelay={searchRelay}
        onCancel={() => setConfirmPks(null)}
        onConfirm={() => {
          const pks = confirmPks;
          setConfirmPks(null);
          if (pks) void runCommit(pks, { allowFromScratch: true });
        }}
      />
    </div>
  );
}
