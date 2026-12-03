import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Check, Info, Loader2 } from "lucide-react";
import { ConfirmNewFollowListDialog } from "@/components/ConfirmNewFollowListDialog";
import { FollowPicker } from "@/components/FollowPicker";
import { OnboardingHeader } from "@/components/OnboardingHeader";
import { triggerScoringAndAnchor } from "@/services/trustAnchor";
import { scoringNotice } from "@/lib/scoringStart";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useVerifiedNoFollows } from "@/hooks/useVerifiedNoFollows";
import { followPubkeys, recoverFollowListFromRelay, type FollowOptions } from "@/services/socialActions";
import { useFinishSetup } from "@/hooks/useFinishSetup";
import { useToast } from "@/hooks/use-toast";
import { accountKey } from "@/lib/accountStorage";
import { knownFollowCount } from "@/lib/followStore";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";
import { sameOriginPath } from "@/lib/safeHref";

/**
 * Post-signup "Build your network" — the primary activation step. New users pick
 * accounts to follow (NosFabrica preselected + their inviter + friend search),
 * then we publish ONE kind-3 and kick off their Web-of-Trust scoring. The picker
 * itself lives in the shared <FollowPicker> (also used by the onboarding wizard).
 */
export default function WelcomePage() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const user = useActiveAccountDisplay();

  useEffect(() => {
    if (!user) navigate("/login", { replace: true });
  }, [user, navigate]);

  // If they reached onboarding via a value gate (e.g. the "build your WoT to
  // filter this thread" nudge with ?next=/e/…), return them there afterward.
  // Default is the /setup checklist: publishing the list ticks a step there,
  // and whatever's left (usually activation) is the natural next beat.
  const returnPath = (() => {
    try {
      const n = sameOriginPath(new URLSearchParams(window.location.search).get("next"), window.location.origin, [
        "/login",
        "/welcome",
      ]);
      if (n) return n;
    } catch {
      /* ignore */
    }
    return "/setup";
  })();

  // Mount-time relay verification: repairs the local follow floor for imported
  // keys (so the at-risk path below almost never engages) and warms the outbox
  // list so the commit-time kind-3 read asks the user's real write relays.
  // Also the answer to "do they already follow people?" on a device that
  // hasn't seen their list: until the relays say, nothing is offered to pick.
  const verdict = useVerifiedNoFollows(user?.pubkey);

  const [submitting, setSubmitting] = useState(false);
  const [confirmPks, setConfirmPks] = useState<string[] | null>(null);
  // Ref mirror for the async relay search below: by the time it resolves, the
  // closure's `confirmPks` is stale, and a cancel-while-searching must be seen.
  const confirmPksRef = useRef<string[] | null>(null);
  confirmPksRef.current = confirmPks;
  const [whyOpen, setWhyOpen] = useState(false);
  // Returning to edit an existing list is a lighter action than the first
  // commit — the CTA and the toast both say so.
  const { followDone: alreadyCommitted } = useFinishSetup();
  // An account that already follows people only adds here — from /setup's
  // "Find people" or Settings. It says so, and the picker ticks nobody in
  // advance: the publish merges into their list and never removes anyone.
  const knownFollows = user?.pubkey ? knownFollowCount(user.pubkey) : 0;
  const addOnly = alreadyCommitted || knownFollows > 0 || verdict === "has-follows";
  const checking = !addOnly && verdict === "checking";

  // Fire the toast + navigation + background scoring/NIP-85 chain — everything
  // that happens after the kind-3 has been published and acked.
  const proceedHome = () => {
    if (user?.pubkey) {
      try {
        localStorage.setItem(accountKey("brainstorm_calc_triggered_at", user.pubkey), String(Date.now()));
      } catch {}
    }
    if (alreadyCommitted) {
      toast({
        title: "Follow list updated",
        description: "Your scores will reflect the change on the next calculation.",
      });
    }
    navigate(returnPath, { replace: true });
    // The kind-10040 no longer rides along here: activation is its own step on
    // the /setup checklist (→ /setup/activate), which the returnPath lands on.
    if (!user?.pubkey) return;
    const pubkey = user.pubkey;
    void (async () => {
      const start = await triggerScoringAndAnchor(pubkey);
      if (alreadyCommitted && start.status === "queued") return;
      const notice = scoringNotice(start);
      toast(start.status === "queued" ? { title: "Follow list published", description: notice.description } : notice);
    })();
  };

  // The kind-3 publish is AWAITED before the "calculating" toast and the
  // navigation, for everyone: followPubkeys may raise the extension prompt or
  // come back asking for from-scratch confirmation, and the user has to still
  // be here to answer either — and a rejected/failed publish must never leave
  // the UI claiming a calculation that was never fed. `followPubkeys` ingests
  // the signed kind-3 into the backend before returning, so scoring runs on
  // fresh follows; the FollowPicker's busy spinner covers the wait.
  const commitFollows = async (pks: string[], opts?: FollowOptions) => {
    setSubmitting(true);
    const res = await followPubkeys(pks, opts);
    if (res.cancelled) {
      setSubmitting(false);
      return;
    }
    if (res.needsBaseConfirmation) {
      setSubmitting(false);
      setConfirmPks(pks);
      return;
    }
    if (!res.success) {
      setSubmitting(false);
      toast({
        variant: "destructive",
        title: "Couldn't save your follows",
        description: res.error || "Please try again.",
      });
      return;
    }
    proceedHome(); // published and acked
  };

  const finish = (pks: string[]) => {
    if (!pks.length || submitting) return;
    void commitFollows(pks);
  };

  // The dialog's recovery path: search the relay the user named for their
  // existing kind-3. A verified find resolves the ambiguity the dialog exists
  // for, so on success the dialog closes and the publish resumes on the
  // recovered base. The recovered event rides along as `cachedBase` — the
  // floor write alone can fail silently (private mode) and would loop the
  // dialog. Not-found/error outcomes are the dialog's to render.
  const searchRelay = async (url: string) => {
    if (!user?.pubkey) return { found: false as const, error: "Not signed in" };
    const res = await recoverFollowListFromRelay(user.pubkey, url);
    if (res.found) {
      const pks = confirmPksRef.current; // null ⇒ the user cancelled mid-search
      setConfirmPks(null);
      toast({
        title: "Follow list found",
        description: `Recovered ${res.follows} follow${res.follows === 1 ? "" : "s"} — adding your new follows to it.`,
      });
      if (pks) void commitFollows(pks, { cachedBase: res.event });
    }
    return res;
  };

  return (
    <div className="min-h-page bg-gradient-to-b from-slate-50 to-white dark:from-slate-950 dark:to-slate-900">
      <OnboardingHeader
        onSkip={() => navigate(addOnly ? returnPath : "/", { replace: true })}
        skipLabel={addOnly ? "Done" : "Skip for now"}
        skipTestId="welcome-skip"
      />

      <main className={cn(pageWidth("reading"), "py-8")}>
        {checking ? (
          <p
            className="flex items-center gap-2 py-16 text-sm text-slate-500 dark:text-slate-400"
            data-testid="welcome-checking"
          >
            <Loader2 className="h-4 w-4 animate-spin" /> Checking your network…
          </p>
        ) : (
          <>
            <div className="mb-5 flex items-center gap-2.5">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.25em] text-brand-accent">
                {addOnly ? "Your network" : "Build your network"}
              </span>
              <div className="h-px w-12 bg-brand-accent/40" />
            </div>
            <h1
              className="text-3xl font-bold leading-[1.08] tracking-tight text-slate-900 dark:text-slate-100 sm:text-4xl"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {addOnly ? (
                <>
                  Find more people <span className="text-brand-link">to follow</span>.
                </>
              ) : (
                <>
                  Follow a few accounts <span className="text-brand-link">to begin</span>.
                </>
              )}
            </h1>
            {addOnly ? (
              <p className="mt-3 text-[15px] text-slate-500 dark:text-slate-400" data-testid="welcome-add-only">
                You follow {knownFollows > 0 ? `${knownFollows.toLocaleString()} people` : "people already"}. Anyone you
                pick is added — nobody is removed.
              </p>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setWhyOpen((v) => !v)}
                  className="mt-3 text-sm font-semibold text-brand-link hover:underline"
                  aria-expanded={whyOpen}
                  data-testid="welcome-why-toggle"
                >
                  Why do this?
                </button>
                {whyOpen && (
                  <div
                    className="mt-3 flex flex-col gap-2.5 rounded-2xl border border-brand-accent/25 bg-white bg-gradient-to-br from-brand-deep/[0.03] to-brand-accent/[0.06] p-4 dark:bg-slate-900 dark:from-brand-deep/20 dark:to-brand-accent/10"
                    data-testid="welcome-why-panel"
                  >
                    <div className="flex items-start gap-2.5">
                      <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-accent" />
                      <span className="text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">
                        Your Verification Score — and everyone you can see through Brainstorm — is computed from your
                        follow list. No follows, no Web of Trust.
                      </span>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-brand-accent" />
                      <span className="text-[13px] leading-relaxed text-slate-700 dark:text-slate-300">
                        One follow is enough to start. More follows make your scores richer — and you can change your
                        list anytime.
                      </span>
                    </div>
                  </div>
                )}
              </>
            )}

            <div className="mt-6">
              <FollowPicker
                onContinue={finish}
                continueLabel={
                  addOnly
                    ? (n: number) => (n > 0 ? `Add ${n} to your follows` : "Add to your follows")
                    : "Follow & calculate my scores"
                }
                busy={submitting}
                addOnly={addOnly}
              />
            </div>
          </>
        )}
      </main>

      <ConfirmNewFollowListDialog
        open={confirmPks !== null}
        busy={submitting}
        onSearchRelay={searchRelay}
        onCancel={() => setConfirmPks(null)}
        onConfirm={() => {
          const pks = confirmPks;
          setConfirmPks(null);
          if (pks) void commitFollows(pks, { allowFromScratch: true });
        }}
      />
    </div>
  );
}
