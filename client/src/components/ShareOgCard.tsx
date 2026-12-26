import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { getScoreDisplayMode } from "@/hooks/useScoreDisplayMode";
import { getTierGranularity } from "@/hooks/useTierGranularity";
import { Nip05Handle } from "@/components/Nip05Check";
import { initialsFor } from "@/lib/profileDefaults";
import { shareTierFor } from "@/components/share/TrustScoreBadge";

/**
 * The Open Graph preview card for a shared profile (the rich card that should
 * unfurl in Slack/X/iMessage, and the design the backend mirrors server-side).
 * Substance-forward: a clean enterprise card that LEADS with the person's actual
 * Web-of-Trust standing (the house score, the credible differentiator) rather
 * than decoration. ~1.91:1 (1200×630). `score01` is the 0–1 house influence.
 */
export function ShareOgCard({
  displayName,
  picture,
  nip05,
  pubkey,
  score01,
}: {
  displayName: string;
  picture?: string;
  nip05?: string;
  /** Whose card this is — the handle's check is confirmed against it. */
  pubkey?: string;
  /** House Web-of-Trust score, 0–1. Renders the tier pill when present. */
  score01?: number | null;
}) {
  const hasScore = typeof score01 === "number" && Number.isFinite(score01);
  const tier = hasScore ? shareTierFor(score01 as number, getTierGranularity()) : null;
  const pct = hasScore ? Math.round(Math.max(0, Math.min(1, score01 as number)) * 100) : null;

  return (
    <div
      className="relative aspect-[1200/630] w-full overflow-hidden rounded-xl border border-brand-accent/20 bg-white"
      style={{ containerType: "inline-size" }}
    >
      {/* Clean surface — a faint brand wash in one corner, no decorative shapes. */}
      <div className="absolute inset-0 bg-gradient-to-br from-white via-white to-brand-accent/[0.08]" />
      <div className="relative flex h-full w-full flex-col justify-between p-[5%]">
        {/* Eyebrow: wordmark + context label */}
        <div className="flex items-center justify-between">
          <img src="/brand/wordmark.svg" alt="Brainstorm" draggable={false} className="h-[5cqw] w-auto select-none" />
          <span className="text-[2.4cqw] font-bold uppercase tracking-[0.18em] text-slate-400">Verification Score</span>
        </div>

        {/* Identity + the trust standing */}
        <div className="flex items-center gap-[4%]">
          <Avatar className="h-[26cqw] w-[26cqw] rounded-2xl border-2 border-white bg-white shadow-lg">
            {picture ? <AvatarImage size="lg" src={picture} alt={displayName} className="object-cover" /> : null}
            <AvatarFallback
              className="rounded-2xl bg-brand-primary/15 text-[8cqw] font-bold text-brand-primary"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {initialsFor(displayName)}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <div
              className="truncate text-[6.5cqw] font-bold leading-tight text-slate-900"
              style={{ fontFamily: "var(--font-display)" }}
            >
              {displayName}
            </div>
            <Nip05Handle
              nip05={nip05}
              pubkey={pubkey}
              className="mt-[0.6cqw] flex items-center gap-1 text-[3.4cqw] font-medium text-brand-link"
              iconClassName="h-[3.4cqw] w-[3.4cqw]"
            />
            {tier && (
              <div
                className="mt-[2.2cqw] inline-flex items-center gap-[1.6cqw] rounded-full px-[3cqw] py-[1.1cqw]"
                style={{ backgroundColor: `${tier.color}14` }}
              >
                <span className="h-[1.8cqw] w-[1.8cqw] rounded-full" style={{ backgroundColor: tier.color }} />
                <span className="text-[3cqw] font-bold uppercase tracking-[0.1em]" style={{ color: tier.color }}>
                  {tier.name}
                </span>
                {getScoreDisplayMode() === "number" && (
                  <span className="text-[3cqw] font-bold tabular-nums" style={{ color: tier.color }}>
                    · {pct}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* What the score means — credibility for a first-time recipient. */}
        <div className="text-[3cqw] font-medium leading-snug text-slate-500">
          {hasScore
            ? "Worked out from who people follow, mute and report."
            : "Scores are worked out from who people follow, mute and report."}
        </div>
      </div>
    </div>
  );
}
