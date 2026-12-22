import type { ComponentType, ReactNode } from "react";
import { Link } from "wouter";
import {
  ArrowRight,
  BellRing,
  Eye,
  FlaskConical,
  KeyRound,
  Map as MapIcon,
  MessageCircle,
  MessageCircleQuestion,
  MessageSquareText,
  Music,
  Network,
  Newspaper,
  Ruler,
  Scale,
  ShieldAlert,
  Store,
  TrendingUp,
  Users,
} from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { PageHeader } from "@/components/PageHeader";
import { improvingFeatures, nextByTheme } from "@/lib/plans";
import { LIVE_NOW } from "@/lib/roadmap";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

/**
 * The roadmap as a road: one rail down the page with three stops on it, what
 * is live, what is being improved, and what comes next. It starts from what
 * you can open today and fades out after the last stop rather than ending.
 *
 * What is live is a card you can press. What isn't is a plain line, so the
 * two can't be mistaken for each other.
 */
type Icon = ComponentType<{ className?: string }>;

const AssistantIcon: Icon = ({ className }) => (
  <span className={className} aria-hidden>
    <BrainLogo size={18} mono />
  </span>
);

/** One glyph per feature: a shape to remember the line by. */
const ICONS: Record<string, Icon> = {
  "content-search": MessageSquareText,
  "search-ranking": Users,
  observer: Newspaper,
  "assistant-chat": AssistantIcon,
  messages: MessageCircle,
  shop: Store,
  music: Music,
  places: MapIcon,
  passkeys: KeyRound,
  "saved-searches": BellRing,
  "assistant-watch": Eye,
  "assistant-trends": TrendingUp,
  "assistant-rules": MessageCircleQuestion,
  "impersonation-watch": ShieldAlert,
  "custom-roots": Network,
  "signal-weights": Scale,
  "trust-distance": Ruler,
  "score-preview": FlaskConical,
};

const TONE = {
  live: "border-emerald-500 bg-emerald-500",
  improving: "border-brand-primary bg-brand-primary",
  next: "border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-950",
} as const;

function Stage({
  id,
  title,
  blurb,
  children,
}: {
  id: keyof typeof TONE;
  title: string;
  blurb: string;
  children: ReactNode;
}) {
  return (
    <section
      className="relative pb-14 pl-8 sm:pl-12"
      aria-labelledby={`roadmap-${id}`}
      data-testid={`roadmap-stage-${id}`}
    >
      <span
        aria-hidden
        className={cn(
          "absolute left-0 top-1.5 h-4 w-4 rounded-full border-2 ring-4 ring-[#F8FAFC] dark:ring-slate-900",
          TONE[id],
        )}
      />
      <h2
        id={`roadmap-${id}`}
        className="font-brand text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
      >
        {title}
      </h2>
      <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{blurb}</p>
      {children}
    </section>
  );
}

function PlannedLine({ id, label }: { id: string; label: string }) {
  const ItemIcon = ICONS[id];
  return (
    <li
      className="flex items-start gap-3 text-[15px] leading-snug text-slate-700 dark:text-slate-200"
      data-testid={`roadmap-${id}`}
    >
      {ItemIcon && <ItemIcon className="mt-0.5 h-4 w-4 shrink-0 text-brand-primary dark:text-brand-link" />}
      {label}
    </li>
  );
}

export default function RoadmapPage() {
  return (
    <InfoPageLayout testId="page-roadmap">
      <div className={cn(pageWidth("standard"), "py-8 sm:py-12")}>
        <PageHeader
          kicker="Roadmap"
          title={
            <>
              Where we are, and <span className="whitespace-nowrap text-brand-link">what's next</span>
            </>
          }
          subtitle="One principle all the way: a network of real people is a better filter than an algorithm built to hold your attention."
          testId="section-roadmap-header"
        />

        <div className="relative mt-12" data-testid="roadmap-list">
          {/* The road: live green, through brand purple, fading out past the last stop. */}
          <div
            aria-hidden
            className="absolute bottom-0 left-[7px] top-3 w-0.5 rounded-full bg-gradient-to-b from-emerald-500/70 via-brand-primary/50 to-slate-300 [mask-image:linear-gradient(to_bottom,black_80%,transparent)] dark:to-slate-600"
          />

          <Stage id="live" title="Live now" blurb="Open any of these today. Some ask you to sign in first.">
            <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {LIVE_NOW.map((f) => {
                const ItemIcon = ICONS[f.key];
                return (
                  <li key={f.key}>
                    <Link
                      href={f.href}
                      className="group flex h-full items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-[border-color,box-shadow] hover:border-brand-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary dark:border-slate-800 dark:bg-slate-950"
                      data-testid={`roadmap-${f.key}`}
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-primary/10 text-brand-primary dark:text-brand-link">
                        {ItemIcon && <ItemIcon className="h-[18px] w-[18px]" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start justify-between gap-2 text-[15px] font-semibold leading-snug text-slate-900 dark:text-slate-100">
                          {f.label}
                          <ArrowRight
                            aria-hidden
                            className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-brand-primary dark:text-slate-600 dark:group-hover:text-brand-link"
                          />
                        </span>
                        <span className="mt-1 block text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                          {f.blurb}
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Stage>

          <Stage
            id="improving"
            title="Improving now"
            blurb="The Observer and its morning paper already do a first version of these. We're making them better."
          >
            <ul className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-2">
              {improvingFeatures().map((f) => (
                <PlannedLine key={f.key} id={f.key} label={f.label} />
              ))}
            </ul>
          </Stage>

          <Stage id="next" title="Next" blurb="Not built yet. The order moves as we learn.">
            <div className="mt-6 space-y-8">
              {nextByTheme().map((group) => (
                <div key={group.key} data-testid={`roadmap-theme-${group.key}`}>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{group.title}</h3>
                  <ul className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2">
                    {group.items.map((f) => (
                      <PlannedLine key={f.key} id={f.key} label={f.label} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </Stage>
        </div>

        <p className="max-w-xl pl-8 text-sm leading-relaxed text-slate-500 dark:text-slate-400 sm:pl-12">
          Nothing under Improving now or Next is on the pricing page as something you'd be paying for today.
        </p>
      </div>
    </InfoPageLayout>
  );
}
