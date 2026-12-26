import { useState } from "react";
import { useLocation } from "wouter";
import {
  Search,
  Database,
  ListFilter,
  ShieldCheck,
  ArrowUpDown,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  ExternalLink,
  Plus,
  Minus,
  Ban,
} from "lucide-react";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { PageHeader } from "@/components/PageHeader";
import { BrainLogo } from "@/components/BrainLogo";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { tone as getTone, type NamedTone } from "@/lib/tones";
import trustedRecommendationImg from "@assets/generated_images/hsw_trusted_recommendation.webp";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

const BrainLogoIcon = ({ className }: { className?: string }) => <BrainLogo className={className} />;

const PuzzleToyIcon = ({ className }: { className?: string }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
  >
    <path d="M9.15 5.76C8.55 6.48 8.55 7.52 9.15 8.24C9.75 8.96 10.78 9.14 11.59 8.68C11.68 8.63 11.78 8.63 11.87 8.68C11.95 8.73 12 8.82 12 8.92V12H8.92C8.82 12 8.73 12.05 8.68 12.13C8.63 12.22 8.63 12.32 8.68 12.41C9.14 13.22 8.96 14.25 8.24 14.85C7.52 15.45 6.48 15.45 5.76 14.85C5.04 14.25 4.86 13.22 5.32 12.41C5.37 12.32 5.37 12.22 5.32 12.13C5.27 12.05 5.18 12 5.08 12H2V6.03C2 3.81 3.81 2 6.03 2H12V5.08C12 5.18 11.95 5.27 11.87 5.32C11.78 5.37 11.68 5.37 11.59 5.32C10.78 4.86 9.75 5.04 9.15 5.76Z" />
    <path d="M22 12.0002V17.9702C22 20.1902 20.19 22.0002 17.97 22.0002H12V18.9202C12 18.8202 12.05 18.7302 12.13 18.6802C12.22 18.6302 12.32 18.6302 12.41 18.6802C13.22 19.1402 14.25 18.9602 14.85 18.2402C15.45 17.5202 15.45 16.4802 14.85 15.7602C14.25 15.0402 13.22 14.8602 12.41 15.3202C12.32 15.3702 12.22 15.3702 12.13 15.3202C12.05 15.2702 12 15.1802 12 15.0802V12.0002H15.08C15.18 12.0002 15.27 11.9502 15.32 11.8702C15.37 11.7802 15.37 11.6802 15.32 11.5902C14.86 10.7802 15.04 9.75025 15.76 9.15025C16.48 8.55025 17.51 8.55025 18.23 9.15025C18.95 9.75025 19.13 10.7802 18.67 11.5902C18.62 11.6802 18.62 11.7802 18.67 11.8702C18.72 11.9502 18.81 12.0002 18.91 12.0002H22Z" />
    <path d="M18 3.5C19.38 3.5 20.5 4.62 20.5 6V18C20.5 19.38 19.38 20.5 18 20.5H6C4.62 20.5 3.5 19.38 3.5 18V6C3.5 4.62 4.62 3.5 6 3.5H18ZM18 2H6C3.79 2 2 3.79 2 6V18C2 20.21 3.79 22 6 22H18C20.21 22 22 20.21 22 18V6C22 3.79 20.21 2 18 2Z" />
  </svg>
);

type PipelineNode = {
  key: string;
  step: string;
  label: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
};

const PIPELINE: PipelineNode[] = [
  { key: "query", step: "Input", label: "Query", sub: "You type a name", icon: Search },
  { key: "index", step: "01", label: "Index", sub: "Vespa", icon: Database },
  { key: "match", step: "02", label: "Match", sub: "Find profiles", icon: ListFilter },
  { key: "verify", step: "03", label: "Verify", sub: "GrapeRank", icon: ShieldCheck },
  { key: "rank", step: "04", label: "Rank", sub: "Order by trust", icon: ArrowUpDown },
  { key: "results", step: "Output", label: "Results", sub: "Real people", icon: BrainLogoIcon },
];

type Stage = {
  num: string;
  title: string;
  body: React.ReactNode;
  detail: string;
  icon: typeof Search;
};

const STAGES: Stage[] = [
  {
    num: "01",
    title: "Index",
    icon: Database,
    body: (
      <>
        Brainstorm keeps an index of millions of profiles and adds to it all the time, so results can show up as you
        type.
      </>
    ),
    detail: "Vespa · typo-tolerant full-text search",
  },
  {
    num: "02",
    title: "Match",
    icon: ListFilter,
    body: (
      <>What you typed is compared with each profile's name, bio, identifier and website to find the closest ones.</>
    ),
    detail: "Name · bio · identifier · website",
  },
  {
    num: "03",
    title: "Verify",
    icon: ShieldCheck,
    body: (
      <>
        Follows, mutes and reports from the community separate real accounts from spam, bots and impersonators before
        you see any results.
      </>
    ),
    detail: "GrapeRank · 0–100 verification score",
  },
  {
    num: "04",
    title: "Rank",
    icon: ArrowUpDown,
    body: (
      <>
        What's left is put in order of trust. That's Brainstorm's view by default, or your own Web of Trust if you've
        signed in and switched to it.
      </>
    ),
    detail: "Brainstorm (default) or My perspective",
  },
];

const METRICS: { value: string; label: string }[] = [
  { value: "Millions", label: "Profiles in the index" },
  { value: "Full-text", label: "Typo-tolerant, ranked by trust" },
  { value: "0–100", label: "Community verification score" },
  { value: "0 = ignored", label: "Unverified accounts carry no weight" },
];

const POWERED_BY: { name: string; note: string; href: string }[] = [
  { name: "Vespa", note: "Search engine", href: "https://vespa.ai/" },
  { name: "GrapeRank", note: "Trust scoring", href: "https://github.com/NosFabrica" },
  { name: "Nostr", note: "Open protocol", href: "https://github.com/nostr-protocol/nips" },
];

function PipelineDiagram() {
  return (
    <Card className="p-5 sm:p-7" data-testid="diagram-pipeline">
      <div className="mb-5 flex items-center gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-brand-accent">
          The pipeline
        </span>
        <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
      </div>
      <div className="flex flex-col lg:flex-row lg:items-stretch">
        {PIPELINE.map((node, i) => {
          const Icon = node.icon;
          const isEndpoint = node.step === "Input" || node.step === "Output";
          return (
            <div key={node.key} className="contents">
              <div
                className={`flex flex-1 flex-col items-center gap-2 rounded-xl border p-4 text-center ${
                  isEndpoint
                    ? "border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900"
                    : "border-brand-accent/25 bg-brand-accent/[0.04]"
                }`}
                data-testid={`node-pipeline-${node.key}`}
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-lg ${
                    isEndpoint
                      ? "border border-slate-200 bg-white text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400"
                      : "border border-brand-accent/25 bg-white text-brand-deep dark:bg-slate-900 dark:text-brand-link"
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <span className="font-mono text-[9px] font-bold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                  {node.step}
                </span>
                <p className="text-sm font-bold leading-none text-slate-900 dark:text-slate-100">{node.label}</p>
                <p className="text-[11px] leading-tight text-slate-500 dark:text-slate-400">{node.sub}</p>
              </div>
              {i < PIPELINE.length - 1 && (
                <div className="flex items-center justify-center py-1 text-slate-300 dark:text-slate-600 lg:px-1 lg:py-0">
                  <ChevronRight className="hidden h-5 w-5 lg:block" />
                  <ChevronDown className="h-4 w-4 lg:hidden" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function TrustSignal({
  icon: Icon,
  tone,
  title,
  effect,
  fill,
}: {
  icon: typeof Plus;
  tone: "up" | "down" | "off";
  title: string;
  effect: string;
  fill: number;
}) {
  const toneName: NamedTone = ({ up: "emerald", down: "rose", off: "slate" } as const)[tone];
  const barCls = { up: "bg-emerald-500", down: "bg-rose-500", off: "bg-slate-300 dark:bg-slate-700" }[tone];
  const t = getTone(toneName);
  return (
    <div className="flex items-center gap-3" data-testid={`signal-${tone}`}>
      <div
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${t.bg} ${t.border} ${t.icon}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</p>
          <Chip tone={toneName} size="md">
            {effect}
          </Chip>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className={`h-full rounded-full ${barCls}`} style={{ width: `${fill}%` }} />
        </div>
      </div>
    </div>
  );
}

export default function HowSearchWorksPage() {
  const [, navigate] = useLocation();
  const [showMechanics, setShowMechanics] = useState(false);

  return (
    <InfoPageLayout testId="page-how-search-works">
      <div className={cn(pageWidth("standard"), "py-10 sm:py-16")}>
        <div className="animate-fade-up space-y-12 sm:space-y-16">
          {/* Editorial hero */}
          <PageHeader
            size="hero"
            kicker="How search works"
            title={
              <>
                How Brainstorm finds the <span className="text-brand-link">real people</span>.
              </>
            }
            subtitle="Matching a name is the easy half. The hard half is telling a real account from spam, bots and impersonators. This page goes through both."
            testId="section-hsw-header"
          />

          {/* Plain-language intro */}
          <section
            className="overflow-hidden rounded-2xl border border-brand-accent/25 bg-brand-accent/[0.05]"
            data-testid="section-hsw-plain"
          >
            <div className="grid md:grid-cols-2 md:items-stretch">
              {/* Image */}
              <div className="relative min-h-[220px] bg-slate-950 sm:min-h-[280px] md:order-2 md:min-h-[340px]">
                <img
                  src={trustedRecommendationImg}
                  alt="Two friends sharing a trusted recommendation over coffee"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover"
                  data-testid="section-hsw-plain-image"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-tl from-brand-deep/30 via-transparent to-transparent" />
                <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/5" />
              </div>

              {/* Copy */}
              <div className="flex flex-col justify-center p-6 sm:p-10 md:order-1">
                <div className="mb-4 flex items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand-accent/25 bg-white dark:bg-slate-900">
                    <PuzzleToyIcon className="h-4.5 w-4.5 text-brand-deep" />
                  </div>
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-accent">
                    The simple version
                  </span>
                </div>
                <div className="space-y-4">
                  <p className="text-lg leading-relaxed text-slate-700 dark:text-slate-200">
                    Say you've just moved to a new town and you need a good coffee shop. You'd ignore the flyer stapled
                    to a pole and ask a friend where they go. Brainstorm works the same way.
                  </p>
                  <p className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                    When you search, it checks which accounts are followed by the people you trust, and by your wider
                    community. Accounts they vouch for come up first. Bots, scammers and impersonators that nobody
                    trusts get pushed aside, however many of them there are.
                  </p>
                  <p className="text-[15px] leading-relaxed text-slate-500 dark:text-slate-400">
                    The rest of this page is the detail.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Pipeline diagram */}
          <PipelineDiagram />

          {/* Metrics strip */}
          <section
            className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 dark:border-slate-800 dark:bg-slate-800 lg:grid-cols-4"
            data-testid="section-hsw-metrics"
          >
            {METRICS.map((m) => (
              <div key={m.label} className="bg-white p-5 dark:bg-slate-900 sm:p-6" data-testid={`metric-${m.value}`}>
                <p
                  className="text-xl font-bold tracking-tight text-brand-deep sm:text-2xl"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  {m.value}
                </p>
                <p className="mt-1 text-xs leading-snug text-slate-500 dark:text-slate-400 sm:text-[13px]">{m.label}</p>
              </div>
            ))}
          </section>

          {/* Process stages */}
          <section data-testid="section-hsw-stages">
            <div className="mb-7 flex items-center gap-2.5">
              <h2
                className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                The four stages
              </h2>
              <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
            <Card className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {STAGES.map((stage) => {
                const Icon = stage.icon;
                return (
                  <div
                    key={stage.num}
                    className="flex flex-col gap-4 p-6 sm:flex-row sm:gap-6 sm:p-8"
                    data-testid={`stage-${stage.num}`}
                  >
                    <div className="flex shrink-0 items-center gap-4 sm:w-20 sm:flex-col sm:items-start sm:gap-3">
                      <span
                        className="text-3xl font-bold tabular-nums leading-none text-slate-200 dark:text-slate-700"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {stage.num}
                      </span>
                      <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-brand-accent/20 bg-brand-accent/10">
                        <Icon className="h-5 w-5 text-brand-deep" />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <h3 className="mb-1.5 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                        {stage.title}
                      </h3>
                      <p className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{stage.body}</p>
                      <p className="mt-3 inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[12px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                        {stage.detail}
                      </p>
                    </div>
                  </div>
                );
              })}
            </Card>
          </section>

          {/* Trust-score visual */}
          <Card className="p-6 sm:p-8" data-testid="section-hsw-trust">
            <div className="mb-2 flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-brand-accent/20 bg-brand-accent/10">
                <ShieldCheck className="h-5 w-5 text-brand-deep" />
              </div>
              <h2
                className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                How a Verification Score moves
              </h2>
            </div>
            <p className="mb-6 max-w-2xl text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              Every profile starts unverified at{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">0</span> and can climb to{" "}
              <span className="font-semibold text-slate-800 dark:text-slate-200">100</span>. Only signals from accounts
              that are already verified count, so a crowd of new accounts can't push a score up.
            </p>
            <div className="max-w-2xl space-y-5">
              <TrustSignal
                icon={Plus}
                tone="up"
                title="A verified account follows them"
                effect="Score rises"
                fill={82}
              />
              <TrustSignal
                icon={Minus}
                tone="down"
                title="A verified account mutes or reports them"
                effect="Score falls"
                fill={28}
              />
              <TrustSignal
                icon={Ban}
                tone="off"
                title="An unverified account (score 0) acts"
                effect="Ignored"
                fill={4}
              />
            </div>
            <div
              className="mt-7 rounded-xl border border-brand-accent/25 bg-brand-accent/[0.06] px-5 py-4"
              data-testid="callout-spambots"
            >
              <p className="text-[15px] font-medium leading-relaxed text-[#0A0E18] dark:text-slate-100">
                A thousand spambots or a million, it makes no difference. If no verified account follows them, nothing
                they do counts.
              </p>
            </div>

            {/* Dig deeper */}
            <button
              type="button"
              onClick={() => setShowMechanics((v) => !v)}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-deep transition-colors hover:text-brand-accent"
              data-testid="button-dig-deeper"
              aria-expanded={showMechanics}
              aria-controls="hsw-mechanics-panel"
            >
              <ChevronDown className={`h-4 w-4 transition-transform ${showMechanics ? "rotate-180" : ""}`} />
              {showMechanics ? "Hide the details" : "Show the details"}
            </button>
            {showMechanics && (
              <div
                id="hsw-mechanics-panel"
                className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-900"
                data-testid="panel-mechanics"
              >
                <p className="text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                  Brainstorm uses signals from your community to tell real nostr accounts from the spam, impersonators,
                  bots and other bad actors trying to weasel their way onto your screen. At the moment those signals are
                  follows, mutes and reports. A method called{" "}
                  <a
                    href="https://github.com/NosFabrica"
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-0.5 font-semibold text-brand-primary transition-colors hover:text-brand-primary hover:underline"
                    data-testid="link-graperank"
                  >
                    GrapeRank
                    <ExternalLink className="h-3 w-3" />
                  </a>{" "}
                  turns them into a verification score between 0 and 100.
                </p>
                <p className="text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                  When one profile (whose score is above 0) follows another, that profile's score gets a bump, up to a
                  maximum of 100. Mutes and reports push a score down. If an unverified account follows, mutes or
                  reports someone, we ignore it, because its own score is 0.
                </p>
                <p className="text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                  Search itself runs on{" "}
                  <a
                    href="https://vespa.ai/"
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center gap-0.5 font-semibold text-brand-primary transition-colors hover:text-brand-primary hover:underline"
                    data-testid="link-vespa"
                  >
                    Vespa
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  , an open-source search engine that does full-text search and puts up with typos.
                </p>
              </div>
            )}
          </Card>

          {/* Powered by */}
          <section data-testid="section-hsw-powered">
            <div className="mb-5 flex items-center gap-2.5">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">
                Powered by
              </span>
              <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {POWERED_BY.map((tech) => (
                <a
                  key={tech.name}
                  href={tech.href}
                  target="_blank"
                  rel="noopener"
                  className="group flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 transition-all hover:border-brand-accent/40 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  data-testid={`powered-${tech.name.toLowerCase()}`}
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{tech.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{tech.note}</p>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0 text-slate-300 transition-colors group-hover:text-brand-accent dark:text-slate-600" />
                </a>
              ))}
            </div>
          </section>

          {/* Cross-link */}
          <button
            onClick={() => navigate("/personalization")}
            className="group flex w-full items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 text-left transition-all hover:border-brand-accent/40 hover:shadow-sm dark:border-slate-800 dark:bg-slate-900"
            data-testid="link-to-personalization"
          >
            <div>
              <p className="mb-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-accent">
                Keep reading
              </p>
              <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Choose whose view you search through
              </p>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">How personalization works</p>
            </div>
            <ArrowRight className="h-5 w-5 shrink-0 text-brand-accent transition-transform group-hover:translate-x-1" />
          </button>
        </div>
      </div>
    </InfoPageLayout>
  );
}
