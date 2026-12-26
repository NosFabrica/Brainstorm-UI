import { useRef, useState } from "react";
import { useGoUp } from "@/hooks/useGoBack";
import { useLocation } from "wouter";
import { AlertCircle, Bot, Check, Loader2, Lock } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { BrainLogo } from "@/components/BrainLogo";
import { Card } from "@/components/ui/card";
import { logout } from "@/accounts/login-flow";
import { publishBrainstormTrustAnchor } from "@/services/trustAnchor";
import { SUPPORTED_CLIENTS } from "@/config/supportedClients";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useFinishSetup } from "@/hooks/useFinishSetup";
import { useSelfHistory } from "@/hooks/useSelf";
import { useTrustProviderStatus } from "@/hooks/useTrustProviderStatus";
import { useRankProvider } from "@/hooks/useRankProvider";
import { useVerifiedHost } from "@/hooks/useVerifiedHost";
import { useTrustListsStatus } from "@/hooks/useTrustListsStatus";
import { ListsUpdateLine } from "@/components/ListsUpdate";

/**
 * /setup/activate — the checklist's "Activate your Brainstorm account" step as
 * a full page: one signature publishes the kind-10040 Treasure Map that tells
 * other apps where to find this account's scores. The same publish the
 * dashboard's ActivateBrainstormModal performs, reframed for the setup flow —
 * the motivator is the two real clients (Nostria, Ditto) shown locked out
 * until the note exists.
 *
 * Where their Treasure Map gives the rank duty to another Assistant, the step
 * already counts as done (their choice) and this is /setup's optional switch
 * instead: same publish, said as a swap — nothing here is locked out.
 */

/** `preparing`: reading their Treasure Map and Trusted Lists before the signer is asked. */
type Phase = "idle" | "preparing" | "signing" | "publishing";

/** The clients whose logos make "other apps can't see your scores" concrete. */
const SHOWCASE_CLIENTS = SUPPORTED_CLIENTS.filter((c) => c.name === "Nostria" || c.name === "Ditto");

export default function ActivateBrainstormPage() {
  const [, navigate] = useLocation();
  const goUp = useGoUp();
  const user = useActiveAccountDisplay();
  const { followDone, activateDone, listsPending } = useFinishSetup();

  const historyQuery = useSelfHistory(user?.pubkey);
  const taPubkey = (historyQuery.data as { data?: { ta_pubkey?: string | null } } | undefined)?.data?.ta_pubkey;
  // Warn before a silent overwrite: a kind-10040 naming a different provider
  // already exists, and continuing replaces it (same bar as the modal).
  const providerStatus = useTrustProviderStatus(user?.pubkey, taPubkey).data;
  const hasOtherProvider = providerStatus === "other";
  // Until it's known, the button can't say whether it activates or switches, so it waits.
  const providerKnown = providerStatus !== undefined;
  // Who publishes their scores today, by name: "another provider" is never
  // nameless — often it is Brainstorm's own Assistant on another deployment.
  const provider = useRankProvider(hasOtherProvider ? user?.pubkey : null);
  const providerName = provider?.name ?? "your current Assistant";
  // Which site it belongs to, proven by NIP-05 — never the relay, which is plumbing.
  const providerHost = useVerifiedHost(provider?.pubkey) ?? "";
  // A first activation names their Trusted Lists too, when they have some —
  // one signature rather than an update later.
  // Not known yet is `undefined`: publishBrainstormTrustAnchor looks them up itself. `null` names none.
  const lists = useTrustListsStatus(user?.pubkey, taPubkey).data;
  const listsToName = lists === undefined ? undefined : lists.status === "missing" ? lists.designation : null;

  const [phase, setPhase] = useState<Phase>("idle");
  // Set before the first await: a second click in the same tick sees it, where `phase` hasn't re-rendered yet.
  const inFlight = useRef(false);
  const [error, setError] = useState("");
  const [justActivated, setJustActivated] = useState(false);
  // The step counts another Assistant as done; this page is done only once Brainstorm's has the duty.
  const done = justActivated || (activateDone && !hasOtherProvider);

  if (!user) return null;

  const handleActivate = async () => {
    if (inFlight.current || phase !== "idle" || !user.pubkey || !taPubkey || !providerKnown) return;
    inFlight.current = true;
    setError("");
    setPhase("preparing");
    // "Switch" moves Scores and only Scores, and only when the button said Switch:
    // lists another Assistant holds stay theirs, and nothing is taken unannounced.
    let result: Awaited<ReturnType<typeof publishBrainstormTrustAnchor>>;
    try {
      result = await publishBrainstormTrustAnchor(user.pubkey, taPubkey, setPhase, {
        lists: listsToName,
        take: hasOtherProvider ? ["scores"] : [],
      });
    } finally {
      inFlight.current = false;
      setPhase("idle");
    }
    if (result.status === "success") {
      setJustActivated(true);
    } else if (result.status === "cancelled") {
      // A declined unlock is a change of mind, not a failure.
      if (!result.unlockDeclined) setError("Signing was cancelled. You can try again whenever you're ready.");
    } else {
      setError(result.message || "We couldn't activate Brainstorm. Please try again.");
    }
  };

  return (
    <div className="min-h-page bg-gradient-to-b from-slate-50 to-white dark:from-slate-950 dark:to-slate-900">
      <AppHeader
        user={user}
        onLogout={() => {
          logout();
          navigate("/");
        }}
        search={false}
      />

      <main className="flex items-center justify-center px-4 pb-28 pt-8 sm:px-6 sm:pt-12">
        <Card accent className="w-full max-w-xl overflow-hidden" data-testid="card-activate-page">
          {done ? (
            <div className="p-8 text-center sm:p-10">
              <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500 shadow-lg shadow-emerald-500/30">
                <Check className="h-6 w-6 text-white" strokeWidth={3} />
              </span>
              <h1
                className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
                data-testid="text-activate-page-success"
              >
                Your Brainstorm account is active
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                Your Treasure Map is published. Apps like Nostria and Ditto can now find your trust scores.
              </p>
              {/* Already activated, new lists waiting: an update, never a redo. */}
              {listsPending && (
                <div className="mx-auto mt-4 max-w-md text-left">
                  <ListsUpdateLine />
                </div>
              )}
              <div className="mt-6 flex flex-wrap justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => goUp("/setup")}
                  className="h-11 rounded-xl bg-brand-primary px-5 text-[13px] font-bold text-white shadow-lg shadow-brand-primary/20 transition-colors hover:bg-brand-primary-hover"
                  data-testid="button-activate-back-to-setup"
                >
                  Back to setup checklist
                </button>
                <button
                  type="button"
                  onClick={() => navigate("/dashboard")}
                  className="h-11 rounded-xl border-2 border-brand-primary px-5 text-[13px] font-semibold text-brand-primary transition-colors hover:bg-brand-primary/[0.08] dark:border-brand-link dark:text-brand-link"
                  data-testid="button-activate-go-dashboard"
                >
                  Go to dashboard
                </button>
              </div>
            </div>
          ) : (
            <div className="p-6 sm:p-8">
              <div className="mb-3 flex items-center gap-2.5">
                <span className="font-mono text-[11px] font-bold uppercase tracking-[0.25em] text-brand-link">
                  {hasOtherProvider ? "Optional" : followDone ? "One step left" : "Almost there"}
                </span>
                <div className="h-px w-10 bg-brand-link/30" />
              </div>
              <h1
                className="text-2xl font-bold leading-[1.15] tracking-tight text-slate-900 dark:text-slate-100 sm:text-[28px]"
                style={{ fontFamily: "var(--font-display)" }}
                data-testid="text-activate-page-title"
              >
                {hasOtherProvider ? (
                  <>
                    Use your <span className="text-brand-link">Brainstorm</span> Assistant for scores
                  </>
                ) : (
                  <>
                    Activate your <span className="text-brand-link">Brainstorm</span> account
                  </>
                )}
              </h1>
              <p className="mt-2.5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                {hasOtherProvider
                  ? "One signature moves your scores to your Brainstorm Assistant."
                  : "Your Treasure Map tells other apps where to find your scores. You approve it with one signature."}
              </p>

              {/* Who holds the rank duty today: a named thing, not "another provider". */}
              {hasOtherProvider && provider && (
                <div
                  className="mt-5 flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                  data-testid="activate-page-provider"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 dark:border-slate-700 dark:bg-slate-900">
                    <Bot className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{providerName}</p>
                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      publishes your scores today{providerHost ? ` · ${providerHost}` : ""}
                    </p>
                  </div>
                </div>
              )}

              {/* Another Assistant's scores already reach these apps: nothing to show locked. */}
              {!hasOtherProvider && (
                <div
                  className="mt-6 flex items-center gap-4 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60"
                  data-testid="activate-page-locked-clients"
                >
                  <div className="flex shrink-0 items-center gap-2">
                    {SHOWCASE_CLIENTS.map((client) => (
                      <span key={client.name} className="relative block">
                        <img
                          src={client.logo}
                          alt={client.name}
                          className="block h-10 w-10 rounded-xl border border-slate-200 bg-white object-contain opacity-75 grayscale dark:border-slate-700"
                          draggable={false}
                        />
                        <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-slate-300 dark:border-slate-900 dark:bg-slate-600">
                          <Lock className="h-2.5 w-2.5 text-slate-600 dark:text-slate-300" />
                        </span>
                      </span>
                    ))}
                  </div>
                  <p className="text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Nostria and Ditto can't see your scores yet.
                  </p>
                </div>
              )}

              {hasOtherProvider && (
                <div
                  className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 dark:border-amber-500/25 dark:bg-amber-500/10"
                  data-testid="text-activate-page-replace-warning"
                >
                  <AlertCircle className="mt-px h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                    This <strong className="font-bold">replaces {providerName}</strong> for your scores. Only your
                    scores move: lists and concepts another Assistant keeps stay with it.
                  </p>
                </div>
              )}
              {error && (
                <div
                  className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-500/25 dark:bg-red-500/10"
                  data-testid="text-activate-page-error"
                >
                  <AlertCircle className="mt-px h-4 w-4 shrink-0 text-red-500" />
                  <p className="text-xs font-medium leading-relaxed text-red-700 dark:text-red-300">{error}</p>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleActivate()}
                disabled={phase !== "idle" || !taPubkey || !providerKnown}
                className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-primary text-sm font-bold tracking-wide text-white shadow-lg shadow-brand-primary/20 transition-colors hover:bg-brand-primary-hover disabled:cursor-not-allowed disabled:opacity-70"
                data-testid="button-activate-page-confirm"
              >
                {phase === "preparing" || (!!taPubkey && !providerKnown) ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {phase === "preparing" ? "Getting ready…" : "Reading your Treasure Map…"}
                  </>
                ) : phase === "signing" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Waiting for your signature…
                  </>
                ) : phase === "publishing" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Publishing to relays…
                  </>
                ) : (
                  <>
                    <BrainLogo mono size={16} className="text-white" />
                    {hasOtherProvider ? "Switch to Brainstorm" : "Activate Brainstorm"}
                  </>
                )}
              </button>
              {!taPubkey && (
                <p
                  className="mt-2 text-center text-xs text-slate-400 dark:text-slate-500"
                  data-testid="text-activate-page-preparing"
                >
                  Your account is still being prepared. This unlocks in a few minutes.
                </p>
              )}
              <div className="mt-3.5 text-center">
                <button
                  type="button"
                  onClick={() => goUp("/setup")}
                  className="text-xs text-slate-400 transition-colors hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                  data-testid="button-activate-page-later"
                >
                  {hasOtherProvider
                    ? `Keep ${providerName} for now`
                    : "Maybe later (other apps can't see my scores until then)"}
                </button>
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
