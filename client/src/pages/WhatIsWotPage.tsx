import { useState } from "react";
import { m, Motion } from "@/lib/motion";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { useLocation } from "wouter";
import {
  Search,
  ArrowRight,
  ShieldCheck,
  User,
  Users,
  HelpCircle,
  UserPlus,
  Flag,
  Globe,
  Building2,
  Store,
} from "lucide-react";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { SearchBox } from "@/components/search/SearchBox";
import { TRY_CHIPS } from "@/lib/tryChips";
import { SEARCH_PLACEHOLDER_CLASS } from "@/components/search/searchBoxChrome";
import { Card } from "@/components/ui/card";
import { tone as getTone } from "@/lib/tones";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import heroPhoto from "@assets/generated_images/wot_hero_cafe.webp";
import ctaPhoto from "@assets/generated_images/login_human_backdrop.webp";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

/**
 * "What is a web of trust" — rebuilt in the light, benefits-first design system
 * shared with /about, /personalization, and /how-search-works.
 *
 * Positioning: plain-English "search that just works." The underlying tech
 * (nostr, relays, keys, signatures) and the formula/parameter tuning from the
 * old dark build are intentionally hidden. One concept from the old page is
 * preserved but de-jargoned: trust fades with distance. What counts towards a
 * score is said plainly: follows, mutes and reports.
 */

// Trust fades with distance — the four rings, most-trusted to least.
const trustRings = [
  {
    icon: User,
    label: "You",
    detail: "Everyone else is measured by how close they are to you.",
    level: 4,
    levelLabel: "Anchor",
  },
  {
    icon: Users,
    label: "People you trust",
    detail: "The people you follow. Their opinion counts the most.",
    level: 3,
    levelLabel: "High trust",
  },
  {
    icon: ConnectionsIcon,
    label: "Their connections",
    detail: "The people your friends follow. They're still trusted, a little less, since they're one step further out.",
    level: 2,
    levelLabel: "Some trust",
  },
  {
    icon: HelpCircle,
    label: "Strangers",
    detail: "People with no link to you yet. They start at zero, until somebody you trust follows them.",
    level: 1,
    levelLabel: "Unproven",
  },
];

// What counts: the signals GrapeRank reads (follows, mutes and reports).
const signalColumns = [
  {
    icon: UserPlus,
    kicker: "Raises a score",
    title: "Follows",
    examples: [
      "Somebody you follow follows them",
      "Several people you trust follow them",
      "Somebody two steps away follows them (this counts for less)",
    ],
    insight: "A follow from an account nobody trusts counts for nothing, so buying followers doesn't help.",
    accent: "indigo" as const,
  },
  {
    icon: Flag,
    kicker: "Lowers a score",
    title: "Mutes and reports",
    examples: [
      "Somebody you trust mutes them",
      "Somebody you trust reports them for spam or for pretending to be someone else",
    ],
    insight: "These only count from trusted accounts too. A crowd of bots can't report someone down.",
    accent: "violet" as const,
  },
];

// Where it helps — enterprise-friendly use cases (no crypto framing).
const useCases = [
  {
    icon: Search,
    title: "Find real people",
    body: "The accounts your network vouches for show up first, ahead of the bots and the copies.",
  },
  {
    icon: Building2,
    title: "Check a seller",
    body: "Look through things for sale with the sellers your network trusts at the top.",
  },
  {
    icon: Store,
    title: "Communities",
    body: "These are coming next. Trusted members will count for more than somebody who joined yesterday.",
  },
];

// Facts strip (descriptive, not fabricated metrics).
const facts = [
  { value: "0 to 100", label: "Trust scale" },
  { value: "Recalculated", label: "On a schedule, as your network changes" },
  { value: "No account", label: "Needed to start searching" },
  { value: "One score", label: "Used in search, profiles and the shop" },
];

// Plain-English FAQ — ideology and protocol jargon removed.
const faqs = [
  {
    q: "How is this different from followers or likes?",
    a: "Followers and likes count everyone the same, and anyone can buy a million of them. Brainstorm looks at who is vouching. If a few people you trust follow an account with 800 followers, it can rank above a stranger with 500,000.",
  },
  {
    q: "Will I see the same results as everyone else?",
    a: "Nope. Yours can be ranked by the people you trust, and somebody else trusts different people. Two people can search for the same thing and get a different order.",
  },
  {
    q: "What if someone I trust turns out to be a bad actor?",
    a: "Unfollow, mute or report them. The next time your scores are calculated theirs drops, and so does their say in everyone else's. If other people you trust do the same, it drops further.",
  },
  {
    q: "Do I have to set anything up?",
    a: "Nope. Search works right away, ranked through a community we chose. If you'd like it ranked through your own network, sign in and we'll calculate your scores. That part is optional.",
  },
  {
    q: "Is this a “social credit score”?",
    a: "No. Nobody here has one official score. Each view is built from one person's network, so the same account can score high for you and low for somebody else.",
  },
];

const ringWidth = ["", "w-1/4", "w-2/4", "w-3/4", "w-full"];

// Example searches that fire the real, trust-ranked search.

// Trust-ring cards visually fade with distance: bold indigo at "You",
// receding to muted grey at "Strangers", so the section shows its own point.
const ringChip = [
  "bg-brand-accent/15 border-brand-accent/30",
  "bg-brand-accent/10 border-brand-accent/20",
  "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-800",
  "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800",
];
const ringIcon = [
  "text-brand-deep",
  "text-[#4b49a0]",
  "text-slate-500 dark:text-slate-400",
  "text-slate-400 dark:text-slate-500",
];
const ringFade = [1, 0.94, 0.88, 0.82];

/**
 * Custom "trusted tip" glyph for the simple-version section: a speech bubble
 * with a check inside — a recommendation from someone you trust. Stroke-based
 * to match the lucide line-icon family; inherits color via currentColor.
 */
function TrustedTipIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {/* speech bubble with a down-left tail */}
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v8a1.5 1.5 0 0 1-1.5 1.5H10l-4 3v-3H5.5A1.5 1.5 0 0 1 4 13.5z" />
      {/* check = trusted */}
      <path d="m8 9.8 2 2 4-4.2" />
    </svg>
  );
}

/**
 * Custom three-person "group" glyph for the "Their connections" ring
 * (friends-of-friends). Stroke-based; inherits color via currentColor.
 */
function ConnectionsIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.0096 9.94996C13.7328 9.94996 15.1296 8.55309 15.1296 6.82996C15.1296 5.10683 13.7328 3.70996 12.0096 3.70996C10.2865 3.70996 8.88965 5.10683 8.88965 6.82996C8.88965 8.55309 10.2865 9.94996 12.0096 9.94996Z" />
      <path d="M5.14039 11.77C6.10137 11.77 6.88039 10.991 6.88039 10.03C6.88039 9.06906 6.10137 8.29004 5.14039 8.29004C4.17941 8.29004 3.40039 9.06906 3.40039 10.03C3.40039 10.991 4.17941 11.77 5.14039 11.77Z" />
      <path d="M18.8904 11.77C19.8514 11.77 20.6304 10.991 20.6304 10.03C20.6304 9.06906 19.8514 8.29004 18.8904 8.29004C17.9294 8.29004 17.1504 9.06906 17.1504 10.03C17.1504 10.991 17.9294 11.77 18.8904 11.77Z" />
      <path d="M5.07999 20.29C5.10999 19.84 5.15999 19.4 5.24999 18.98C5.97999 15.26 8.72999 12.5 12.01 12.5C15.21 12.5 17.91 15.12 18.72 18.7C18.83 19.21 18.91 19.74 18.94 20.29" />
      <path d="M2.32999 16.54C2.43999 15 3.72999 13.79 5.29999 13.79C6.07999 13.79 6.79999 14.09 7.32999 14.59" />
      <path d="M22 16.54C21.89 15 20.6 13.79 19.03 13.79C18.25 13.79 17.53 14.09 17 14.59" />
    </svg>
  );
}

export default function WhatIsWotPage() {
  const [, navigate] = useLocation();
  const prefersReduced = usePrefersReducedMotion();
  const [query, setQuery] = useState("");
  const accentTile = getTone("accent");

  // Hand off to the real search on the home page (it reads ?q= from the URL).
  return (
    <InfoPageLayout testId="page-what-is-wot" headerSearch={false}>
      <div className={cn(pageWidth("standard"), "py-10 sm:py-16")}>
        <div className="animate-fade-up space-y-12 sm:space-y-16">
          {/* Hero */}
          <header className="mx-auto max-w-3xl text-center" data-testid="section-wot-header">
            <div className="mb-5 flex items-center justify-center gap-2.5">
              <div className="h-px w-8 bg-brand-accent/40" />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.25em] text-brand-accent">
                Web of Trust
              </span>
              <div className="h-px w-8 bg-brand-accent/40" />
            </div>
            <h1
              className="text-4xl font-bold leading-[1.05] tracking-tight text-slate-900 dark:text-slate-100 sm:text-5xl lg:text-6xl"
              style={{ fontFamily: "var(--font-display)" }}
              data-testid="text-wot-title"
            >
              Search that starts with <span className="text-brand-link">people you trust</span>.
            </h1>
            <p
              className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-slate-600 dark:text-slate-300"
              data-testid="text-wot-subtitle"
            >
              When you search, Brainstorm looks at which accounts the people you trust follow (and the people they
              trust, too). Those come up first. Bots and fakes rarely do, because hardly anyone you trust follows them.
            </p>

            {/* Live search — the same box as home and every header (pills,
                suggestions, recents); a search hands off to the home results. */}
            <SearchBox
              className="mx-auto mt-8 max-w-xl"
              value={query}
              onChange={setQuery}
              onClear={() => setQuery("")}
              placeholder={<span className={SEARCH_PLACEHOLDER_CLASS}>Search people and topics…</span>}
              ariaLabel="Search Brainstorm"
              trailing={
                <button
                  type="submit"
                  aria-label="Search"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand-primary px-4 py-1.5 text-sm font-semibold text-white transition-colors hover:bg-brand-primary-hover active:scale-[0.98] sm:px-5"
                  data-testid="button-wot-search-submit"
                >
                  <span className="hidden sm:inline">Search</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              }
            />

            {/* Example queries — one click runs the real search */}
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              <span className="text-[13px] text-slate-400 dark:text-slate-500">Try:</span>
              {TRY_CHIPS.map(({ label: q, href }) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => navigate(href)}
                  className="rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[13px] text-slate-600 transition-colors hover:border-brand-accent/40 hover:text-brand-primary dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                  data-testid={`chip-${q.toLowerCase()}`}
                >
                  {q}
                </button>
              ))}
            </div>

            <button
              onClick={() => navigate("/how-search-works")}
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-primary transition-colors hover:text-brand-primary"
              data-testid="button-wot-how"
            >
              See how search works
              <ArrowRight className="h-4 w-4" />
            </button>
          </header>

          {/* Wide cinematic photo band */}
          <div
            className="relative aspect-[3/2] overflow-hidden rounded-3xl bg-slate-900 shadow-[0_24px_70px_-20px_rgb(var(--brand-deep)/0.30)] ring-1 ring-slate-200 dark:ring-slate-800 sm:aspect-[2/1]"
            data-testid="wot-hero-media"
          >
            <Motion>
              <m.img
                src={heroPhoto}
                alt="A diverse group of friends laughing together at a coffee shop"
                // Above the fold and the page's largest paint: fetched first, never deferred.
                fetchPriority="high"
                className="absolute inset-0 h-full w-full origin-center object-cover object-[center_35%]"
                data-testid="wot-hero-photo"
                initial={{ scale: 1.05 }}
                animate={prefersReduced ? { scale: 1.05 } : { scale: [1.05, 1.12, 1.05], x: [0, -8, 0], y: [0, -5, 0] }}
                transition={prefersReduced ? undefined : { duration: 26, repeat: Infinity, ease: "easeInOut" }}
              />
            </Motion>
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-brand-deep/15 via-transparent to-transparent" />
            <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/10" />
          </div>

          {/* Think of it like this — tinted callout */}
          <section
            className="rounded-2xl border border-brand-accent/25 bg-brand-accent/[0.05] p-6 sm:p-10"
            data-testid="section-wot-simple"
          >
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand-accent/25 bg-white dark:bg-slate-900">
                <TrustedTipIcon className="h-[18px] w-[18px] text-brand-deep" />
              </div>
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-brand-accent">
                A tip from a friend{" "}
              </span>
            </div>
            <p className="max-w-3xl text-lg leading-relaxed text-slate-700 dark:text-slate-200">
              When a friend says "you have to try this," you listen. You'd take that one tip over a hundred ads and a
              pile of anonymous reviews. Brainstorm works the same way, and pays attention to the people you already
              trust.
            </p>
          </section>

          {/* Trust fades with distance */}
          <section data-testid="section-wot-distance">
            <div className="mb-2.5 flex items-center gap-2.5">
              <h2
                className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Trust fades with distance
              </h2>
              <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
            <p className="mb-7 max-w-2xl text-[15px] leading-relaxed text-slate-500 dark:text-slate-400">
              You trust your friends more than strangers, and you'd take their word over a stranger's. Brainstorm does
              the same: the further someone is from you, the less they count.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {trustRings.map((ring, i) => {
                const Icon = ring.icon;
                return (
                  <Card
                    key={i}
                    className="flex flex-col p-5 sm:p-6"
                    style={{ opacity: ringFade[i] }}
                    data-testid={`card-ring-${i}`}
                  >
                    <div className="mb-4 flex items-center justify-between">
                      <div
                        className={
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border " + ringChip[i]
                        }
                      >
                        <Icon className={"h-5 w-5 " + ringIcon[i]} />
                      </div>
                      <span
                        className="text-sm font-bold tabular-nums text-slate-300 dark:text-slate-600"
                        style={{ fontFamily: "var(--font-display)" }}
                      >
                        {String(i + 1).padStart(2, "0")}
                      </span>
                    </div>
                    <h3 className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                      {ring.label}
                    </h3>
                    <p className="mt-1.5 flex-1 text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {ring.detail}
                    </p>
                    <div className="mt-4">
                      <div className="mb-1.5 flex items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-brand-accent">
                          {ring.levelLabel}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full bg-gradient-to-r from-brand-accent to-brand-deep ${ringWidth[ring.level]}`}
                        />
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </section>

          {/* What counts */}
          <section data-testid="section-wot-signals">
            <div className="mb-2.5 flex items-center gap-2.5">
              <h2
                className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                What counts{" "}
              </h2>
              <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
            <p className="mb-7 max-w-2xl text-[15px] leading-relaxed text-slate-500 dark:text-slate-400">
              Scores come from who people follow, mute and report. Each of those counts for as much as the person doing
              it is trusted.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {signalColumns.map((col, i) => {
                const Icon = col.icon;
                return (
                  <Card key={i} className="p-6 sm:p-7" data-testid={`card-signal-${i}`}>
                    <div className="mb-4 flex items-center gap-3">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${accentTile.bg} ${accentTile.border}`}
                      >
                        <Icon className={`h-5 w-5 ${accentTile.icon}`} />
                      </div>
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-brand-accent">
                        {col.kicker}
                      </span>
                    </div>
                    <h3 className="mb-3 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                      {col.title}
                    </h3>
                    <ul className="mb-4 space-y-2">
                      {col.examples.map((ex, j) => (
                        <li
                          key={j}
                          className="flex items-start gap-2.5 text-[15px] leading-snug text-slate-600 dark:text-slate-300"
                        >
                          <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand-accent" />
                          {ex}
                        </li>
                      ))}
                    </ul>
                    <p className="border-t border-slate-100 pt-4 text-[14px] leading-relaxed text-slate-500 dark:border-slate-800/60 dark:text-slate-400">
                      {col.insight}
                    </p>
                  </Card>
                );
              })}
            </div>
          </section>

          {/* Your network goes with you — house accent panel (subtle cyan tint),
              matching the How-Search-Works callout in both themes. */}
          <section
            className="rounded-2xl border border-brand-accent/25 bg-brand-accent/[0.06] px-6 py-7 sm:px-10 sm:py-9"
            data-testid="section-wot-portable"
          >
            <div className="flex max-w-3xl items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-brand-accent/20 bg-brand-accent/10">
                <Globe className="h-5 w-5 text-brand-deep dark:text-brand-accent" />
              </div>
              <div>
                <h2
                  className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl"
                  style={{ fontFamily: "var(--font-display)" }}
                >
                  Your network goes with you
                </h2>
                <p className="mt-2 text-[15px] leading-relaxed text-[#0A0E18] dark:text-slate-100 sm:text-base">
                  The people you follow aren't locked inside one app. Sign in to Brainstorm with the account you already
                  have, and your network is already there.
                </p>
              </div>
            </div>
          </section>

          {/* Where it helps */}
          <section data-testid="section-wot-usecases">
            <div className="mb-7 flex items-center gap-2.5">
              <h2
                className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Where it helps{" "}
              </h2>
              <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {useCases.map((uc, i) => {
                const Icon = uc.icon;
                return (
                  <Card key={i} interactive className="p-5 sm:p-6" data-testid={`card-usecase-${i}`}>
                    <div
                      className={`mb-4 flex h-11 w-11 items-center justify-center rounded-xl border ${accentTile.bg} ${accentTile.border}`}
                    >
                      <Icon className={`h-5 w-5 ${accentTile.icon}`} />
                    </div>
                    <h3 className="mb-1.5 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                      {uc.title}
                    </h3>
                    <p className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">{uc.body}</p>
                  </Card>
                );
              })}
            </div>

            {/* Facts strip */}
            <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 dark:border-slate-800 dark:bg-slate-800 lg:grid-cols-4">
              {facts.map((f, i) => (
                <div key={i} className="bg-white p-5 dark:bg-slate-900 sm:p-6" data-testid={`fact-${i}`}>
                  <div
                    className="text-xl font-bold tracking-tight text-brand-deep sm:text-2xl"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    {f.value}
                  </div>
                  <div className="mt-1 text-[13px] leading-snug text-slate-500 dark:text-slate-400">{f.label}</div>
                </div>
              ))}
            </div>
          </section>

          {/* FAQ */}
          <section data-testid="section-wot-faq">
            <div className="mb-5 flex items-center gap-2.5">
              <h2
                className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
                style={{ fontFamily: "var(--font-display)" }}
              >
                Common questions
              </h2>
              <div className="h-px flex-1 bg-slate-100 dark:bg-slate-800" />
            </div>
            <Card className="px-5 sm:px-7">
              <Accordion type="single" collapsible className="w-full">
                {faqs.map((faq, i) => (
                  <AccordionItem
                    key={i}
                    value={`faq-${i}`}
                    className="border-slate-100 last:border-0 dark:border-slate-800/60"
                    data-testid={`faq-${i}`}
                  >
                    <AccordionTrigger className="text-left text-[15px] font-semibold text-slate-900 hover:text-brand-deep hover:no-underline dark:text-slate-100 sm:text-base">
                      {faq.q}
                    </AccordionTrigger>
                    <AccordionContent className="text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {faq.a}
                    </AccordionContent>
                  </AccordionItem>
                ))}
              </Accordion>
            </Card>
          </section>

          {/* CTA + cross-link — photographic enterprise band */}
          <section
            className="relative overflow-hidden rounded-2xl shadow-[0_24px_70px_-20px_rgb(var(--brand-primary)/0.45)] ring-1 ring-brand-primary/20"
            data-testid="section-wot-cta"
          >
            <div className="grid md:grid-cols-2">
              {/* Left: brand panel — copy on a solid, perfectly legible background */}
              <div className="relative order-2 flex items-center overflow-hidden bg-gradient-to-br from-brand-primary to-[#0A0E18] px-7 py-10 sm:px-12 sm:py-14 md:order-1">
                {/* faint concentric "ripples of trust" radiating from the corner */}
                <svg
                  className="pointer-events-none absolute -right-28 -top-28 h-[460px] w-[460px] text-white opacity-[0.08]"
                  viewBox="0 0 200 200"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.7"
                  aria-hidden="true"
                >
                  <circle cx="100" cy="100" r="32" />
                  <circle cx="100" cy="100" r="58" />
                  <circle cx="100" cy="100" r="84" />
                  <circle cx="100" cy="100" r="100" />
                  <circle cx="100" cy="100" r="6" fill="currentColor" stroke="none" opacity="0.5" />
                </svg>
                {/* soft brand glow */}
                <div className="pointer-events-none absolute -left-12 bottom-0 h-56 w-56 rounded-full bg-brand-accent/20 blur-3xl" />

                <div className="relative z-10 max-w-md">
                  <div className="mb-5 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/25 bg-white/15">
                    <ShieldCheck className="h-5 w-5 text-white" />
                  </div>
                  <h2
                    className="text-2xl font-bold tracking-tight text-white sm:text-3xl"
                    style={{ fontFamily: "var(--font-display)" }}
                  >
                    See who your network trusts
                  </h2>
                  <p className="mt-3 leading-relaxed text-white/80">You don't need an account to start.</p>
                  <div className="mt-7 flex flex-wrap items-center gap-3">
                    <button
                      onClick={() => navigate("/")}
                      className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-sm font-semibold text-brand-primary shadow-[0_4px_20px_rgba(0,0,0,0.25)] transition-colors hover:bg-slate-100 active:scale-[0.98]"
                      data-testid="button-wot-cta-search"
                    >
                      <Search className="h-4 w-4" />
                      Start searching
                    </button>
                    <button
                      onClick={() => navigate("/how-search-works")}
                      className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-semibold text-white/85 transition-colors hover:text-white"
                      data-testid="button-wot-cta-how"
                    >
                      How search works
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Right: clean photo, blended into the panel at the seam */}
              <div className="relative order-1 min-h-[220px] bg-slate-900 sm:min-h-[300px] md:order-2 md:min-h-full">
                <img
                  src={ctaPhoto}
                  alt=""
                  aria-hidden="true"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover object-[center_38%]"
                />
                {/* desktop seam: fade the photo's left edge into the panel */}
                <div className="absolute inset-0 hidden bg-gradient-to-r from-[#0A0E18] via-[#0A0E18]/10 to-transparent md:block" />
                {/* mobile seam: fade the photo's bottom edge into the panel */}
                <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-[#16143a] md:hidden" />
              </div>
            </div>
          </section>
        </div>
      </div>
    </InfoPageLayout>
  );
}
