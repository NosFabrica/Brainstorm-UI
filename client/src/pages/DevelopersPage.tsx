import { Link } from "wouter";
import { AgentSetupCard } from "@/components/settings/AgentSetupCard";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { ArrowRight, BadgeCheck, Bot } from "lucide-react";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { ConnectionIcon, FavoriteChartIcon, OpenSourceSection } from "@/components/developers/DevShared";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { tone as getTone } from "@/lib/tones";
import { pageWidth } from "@/lib/pageWidth";

// The developer landing/index: an editorial hero + one clickable card per way to
// bring Brainstorm's web-of-trust scores into a nostr client. Each card links to
// its own detail page, Trusted Assertions first: scores as ordinary nostr events
// are the way in we lead with. (Relay Tools is intentionally omitted until confirmed.)
const METHODS: {
  href: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  testId: string;
}[] = [
  {
    href: "/developers/trusted-assertions",
    icon: <BadgeCheck className="h-5 w-5 text-brand-deep" />,
    title: "Trusted Assertions",
    description:
      "Web-of-trust scores published as ordinary nostr events (NIP-85), so any client can fetch and verify them.",
    testId: "card-method-trusted-assertions",
  },
  {
    href: "/developers/nip-50",
    icon: <ConnectionIcon className="h-5 w-5 text-brand-deep" />,
    title: "NIP-50 relay search",
    description:
      "Full-text profile search over the nostr relay protocol (WebSocket), with web-of-trust sort/filter extensions.",
    testId: "card-method-nip50",
  },
  {
    href: "/developers/open-ranking",
    icon: <FavoriteChartIcon className="h-5 w-5 text-brand-deep" />,
    title: "Open Ranking (ORE)",
    description:
      "An HTTP/JSON interface to the web of trust — capability discovery, per-pubkey stats, and ranked profile search.",
    testId: "card-method-open-ranking",
  },
  {
    href: "/developers/mcp",
    icon: <Bot className="h-5 w-5 text-brand-deep" />,
    title: "MCP for AI agents",
    description:
      "Two MCP servers for Claude, Cursor and any MCP client: people, trust and your account, and bulk search over nostr events.",
    testId: "card-method-mcp",
  },
];

export default function DevelopersPage() {
  // The AI agent setup is internal for now: admins only, as in Settings.
  const isAdmin = useActiveAccountDisplay()?.isAdmin === true;
  const accent = getTone("accent");
  return (
    <InfoPageLayout testId="page-developers">
      <div className={cn(pageWidth("standard"), "py-10 sm:py-16")}>
        <div className="animate-fade-up space-y-10">
          {/* Editorial hero */}
          <header className="max-w-3xl" data-testid="section-dev-header">
            <div className="mb-5 flex items-center gap-2.5">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.25em] text-brand-accent">
                For developers
              </span>
              <div className="h-px w-12 bg-brand-accent/40" />
            </div>
            <h1
              className="text-4xl font-bold leading-[1.08] tracking-tight text-slate-900 dark:text-slate-100 sm:text-5xl"
              style={{ fontFamily: "var(--font-display)" }}
              data-testid="text-dev-title"
            >
              Integrate the web of trust into <span className="text-brand-link">your nostr client</span>.
            </h1>
            <p
              className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-600 dark:text-slate-300"
              data-testid="text-dev-subtitle"
            >
              Four ways to bring this instance's Brainstorm scores into your app or your AI agent. Pick a method.
            </p>
          </header>

          {/* Method cards */}
          <div className="space-y-4" data-testid="section-dev-methods">
            {METHODS.map((m) => (
              <Link key={m.href} href={m.href} className="group block" data-testid={m.testId}>
                {/* A phone: icon, title and arrow on one row, the description under them at the card's
                    full width. From sm up: one row, the words between the icon and the arrow. */}
                <Card
                  interactive
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-3 p-5 sm:flex sm:gap-5 sm:p-6"
                >
                  <div
                    className={cn(
                      "order-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border sm:order-none sm:h-12 sm:w-12",
                      accent.bg,
                      accent.border,
                    )}
                  >
                    {m.icon}
                  </div>
                  <div className="contents sm:block sm:min-w-0 sm:flex-1">
                    <p
                      className="order-2 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:order-none"
                      style={{ fontFamily: "var(--font-display)" }}
                    >
                      {m.title}
                    </p>
                    <p className="order-4 col-span-3 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300 sm:order-none sm:mt-1">
                      {m.description}
                    </p>
                  </div>
                  <ArrowRight className="order-3 h-5 w-5 shrink-0 text-brand-accent transition-transform group-hover:translate-x-1 sm:order-none" />
                </Card>
              </Link>
            ))}
          </div>

          {/* Quick "which one?" chooser — organized by goal, not by method, so it
              stays useful alongside the cards above (a method can serve more than
              one goal; Open Ranking appears under both). Trusted Assertions leads
              here as it does above. */}
          <div
            className="rounded-xl border border-brand-accent/20 bg-brand-accent/[0.04] px-5 py-4"
            data-testid="dev-chooser"
          >
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Which one do you need?</p>
            <ul className="mt-2 space-y-1.5 text-[14px] text-slate-600 dark:text-slate-300">
              <li>
                <span className="text-slate-500 dark:text-slate-400">Have a pubkey, want its scores</span> →{" "}
                <Link href="/developers/trusted-assertions" className="font-medium text-brand-deep hover:underline">
                  Trusted Assertions
                </Link>{" "}
                or{" "}
                <Link href="/developers/open-ranking" className="font-medium text-brand-deep hover:underline">
                  Open Ranking
                </Link>
              </li>
              <li>
                <span className="text-slate-500 dark:text-slate-400">Looking up pubkeys (search / discovery)</span> →{" "}
                <Link href="/developers/nip-50" className="font-medium text-brand-deep hover:underline">
                  NIP-50
                </Link>{" "}
                <span className="text-slate-400 dark:text-slate-500">(WebSocket)</span> or{" "}
                <Link href="/developers/open-ranking" className="font-medium text-brand-deep hover:underline">
                  Open Ranking
                </Link>{" "}
                <span className="text-slate-400 dark:text-slate-500">(HTTP)</span>
              </li>
              <li>
                <span className="text-slate-500 dark:text-slate-400">Working through an AI agent</span> →{" "}
                <Link href="/developers/mcp" className="font-medium text-brand-deep hover:underline">
                  MCP
                </Link>
              </li>
            </ul>
          </div>

          <OpenSourceSection />
          {isAdmin && <AgentSetupCard internal />}
        </div>
      </div>
    </InfoPageLayout>
  );
}
