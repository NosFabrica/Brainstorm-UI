import { Bot, Compass, KeyRound, Search, ShieldCheck, Telescope } from "lucide-react";
import { InfoPageLayout } from "@/components/InfoPageLayout";
import { CodeBlock } from "@/components/CodeBlock";
import { SectionCard, OpenSourceSection, DevBackLink } from "@/components/developers/DevShared";
import { mcpUrl, relayMcpUrl } from "@/lib/mcpAddresses";
import { pageWidth } from "@/lib/pageWidth";
import { cn } from "@/lib/utils";

// /developers/mcp — the two MCP servers an AI agent connects to, for the person
// setting one up. Agents read the same facts from /llms.txt, the server cards and
// the MCP Registry; this page is what those point people to (serverInfo.websiteUrl).
// The addresses follow this deployment's config (lib/mcpAddresses), so staging
// names staging's.

type Row = { name: string; what: string };

const RELAY_TOOLS: Row[] = [
  {
    name: "events_search",
    what: "Search the nostr events the search relay holds (NIP-50, the search-box language: words, from:, to:, #hashtag, kind:, since:/until:, sort:), ranked through a web of trust. Up to 20,000 events in one call; a bigger answer links to an NDJSON export.",
  },
  {
    name: "events_count",
    what: "Count what a search matches (NIP-45 COUNT), optionally broken down by kind, day, author or hashtag.",
  },
];

const BRAINSTORM_TOOLS: Row[] = [
  { name: "brainstorm_trust", what: "Trust scores for up to 200 pubkeys, through your web of trust." },
  { name: "brainstorm_profile", what: "One person's profile, score and counts (you, by default)." },
  {
    name: "brainstorm_connections",
    what: "Who follows, mutes or reports someone, and whom they do; reports listed with flagged.",
  },
  { name: "brainstorm_path", what: "How you reach someone through follows." },
  { name: "brainstorm_alerts", what: "Your recent trust alerts." },
  { name: "brainstorm_merchants", what: "Sellers (kind-30402 listings) ranked by your GrapeRank, by topic." },
  { name: "my_graperank", what: "Your last and next GrapeRank run." },
  { name: "my_preset", what: "Your GrapeRank preset; the one tool that changes something, and only when asked to." },
  { name: "my_subscription", what: "Your plan and its limits." },
  { name: "my_support", what: "Your support tickets." },
  { name: "my_assistant", what: "Your Brainstorm Assistant's key and profile." },
];

const PROTOCOL_VERSIONS = "2026-07-28, 2025-11-25, 2025-06-18 and 2025-03-26";

function ToolTable({ rows, testId }: { rows: Row[]; testId: string }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800" data-testid={testId}>
      <table className="w-full border-collapse text-left">
        <thead>
          <tr className="bg-slate-50 dark:bg-slate-900">
            <th className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-brand-deep">Tool</th>
            <th className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-brand-deep">What it does</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-t border-slate-100 align-top dark:border-slate-800/60">
              <td className="px-4 py-3">
                <code className="whitespace-nowrap font-mono text-[13px] font-semibold text-brand-primary">
                  {r.name}
                </code>
              </td>
              <td className="min-w-[220px] px-4 py-3 text-[14px] leading-relaxed text-slate-600 dark:text-slate-300">
                {r.what}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const P = "text-[15px] leading-relaxed text-slate-600 dark:text-slate-300";
// A long address breaks where it must: on a phone it would otherwise run past the card's edge.
const C = "break-words font-mono text-[13px] text-brand-primary";

export default function DeveloperMcpPage() {
  const brainstorm = mcpUrl();
  const relay = relayMcpUrl();
  const claudeCode = `claude mcp add --transport http brainstorm ${brainstorm}
claude mcp add --transport http brainstorm-relay ${relay}/<your npub>`;
  const jsonConfig = `{
  "mcpServers": {
    "brainstorm": { "url": "${brainstorm}" },
    "brainstorm-relay": { "url": "${relay}/<your npub>" }
  }
}`;

  return (
    <InfoPageLayout testId="page-developers-mcp">
      <div className={cn(pageWidth("standard"), "py-10 sm:py-16")}>
        <div className="animate-fade-up space-y-10">
          <header className="max-w-3xl">
            <div className="mb-5">
              <DevBackLink />
            </div>
            <div className="mb-5 flex items-center gap-2.5">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.25em] text-brand-accent">
                MCP for AI agents
              </span>
              <div className="h-px w-12 bg-brand-accent/40" />
            </div>
            <h1
              className="text-4xl font-bold leading-[1.08] tracking-tight text-slate-900 dark:text-slate-100 sm:text-5xl"
              style={{ fontFamily: "var(--font-display)" }}
              data-testid="text-mcp-title"
            >
              Your web of trust, <span className="text-brand-link">in any AI agent</span>.
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-600 dark:text-slate-300">
              Brainstorm runs two MCP servers. Add both to Claude, Cursor, VS Code or any MCP client: the Brainstorm MCP
              for people, trust and your account, the Relay MCP for searching and counting nostr events in bulk. Each
              tells the agent when to use the other.
            </p>
          </header>

          <SectionCard
            icon={<Compass className="h-5 w-5 text-brand-deep" />}
            title="The two servers"
            testId="card-mcp-servers"
          >
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-[14px] text-slate-600 dark:text-slate-300">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-900">
                    <th className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-brand-deep" />
                    <th className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-brand-deep">
                      Brainstorm MCP
                    </th>
                    <th className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-wide text-brand-deep">
                      Relay MCP
                    </th>
                  </tr>
                </thead>
                <tbody className="align-top">
                  <tr className="border-t border-slate-100 dark:border-slate-800/60">
                    <td className="px-4 py-3 font-semibold">Address</td>
                    <td className="px-4 py-3">
                      <code className={C} data-testid="text-mcp-url">
                        {brainstorm}
                      </code>
                    </td>
                    <td className="px-4 py-3">
                      <code className={C} data-testid="text-relay-mcp-url">
                        {relay}/&lt;npub&gt;
                      </code>
                    </td>
                  </tr>
                  <tr className="border-t border-slate-100 dark:border-slate-800/60">
                    <td className="px-4 py-3 font-semibold">For</td>
                    <td className="px-4 py-3">People, trust scores, paths, alerts, merchants, your own account</td>
                    <td className="px-4 py-3">Searching, counting and exporting nostr events, up to 20,000 per call</td>
                  </tr>
                  <tr className="border-t border-slate-100 dark:border-slate-800/60">
                    <td className="px-4 py-3 font-semibold">Sign-in</td>
                    <td className="px-4 py-3">Yes, with any nostr key (OAuth)</td>
                    <td className="px-4 py-3">None; read-only</td>
                  </tr>
                  <tr className="border-t border-slate-100 dark:border-slate-800/60">
                    <td className="px-4 py-3 font-semibold">Whose view</td>
                    <td className="px-4 py-3">Yours: every answer is ranked through your web of trust</td>
                    <td className="px-4 py-3">The npub in its address, or an observer: in the query</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </SectionCard>

          <SectionCard icon={<Bot className="h-5 w-5 text-brand-deep" />} title="Connect" testId="card-mcp-connect">
            <p className={P}>Claude Code:</p>
            <CodeBlock code={claudeCode} testId="mcp-claude-code" />
            <p className={P}>
              Cursor, Windsurf and most other clients take a JSON config (VS Code calls the key{" "}
              <code className={C}>servers</code> and wants <code className={C}>"type": "http"</code> in each):
            </p>
            <CodeBlock code={jsonConfig} testId="mcp-json-config" />
            <p className={P}>
              Not sure of your npub? Connect the Brainstorm MCP first: once you sign in, it tells the agent your Relay
              MCP address, and Brainstorm's own (its House view).
            </p>
          </SectionCard>

          <SectionCard
            icon={<ShieldCheck className="h-5 w-5 text-brand-deep" />}
            title="Brainstorm MCP"
            testId="card-mcp-brainstorm"
          >
            <p className={P}>
              Eleven tools, all reading through your web of trust. Only <code className={C}>my_preset</code> changes
              anything, and only when the agent asks it to.
            </p>
            <ToolTable rows={BRAINSTORM_TOOLS} testId="table-brainstorm-tools" />
          </SectionCard>

          <SectionCard icon={<Search className="h-5 w-5 text-brand-deep" />} title="Relay MCP" testId="card-mcp-relay">
            <p className={P}>
              Read-only search over everything Brainstorm's search relay holds. Every search reads through someone's web
              of trust, and the relay keeps no default: name it with the npub in the address, an{" "}
              <code className={C}>observer:&lt;npub&gt;</code> in the query, or <code className={C}>include:spam</code>{" "}
              to read every event unranked.
            </p>
            <ToolTable rows={RELAY_TOOLS} testId="table-relay-tools" />
          </SectionCard>

          <SectionCard
            icon={<KeyRound className="h-5 w-5 text-brand-deep" />}
            title="Signing in"
            testId="card-mcp-sign-in"
          >
            <p className={P}>
              The first time an agent calls the Brainstorm MCP, your browser opens Brainstorm's consent page. It names
              the app and where it will send you back; you allow it with the account you're signed in with (any nostr
              key: extension, bunker or passkey). The app gets a token for this MCP only, never your key.
            </p>
            <p className={P}>
              See and disconnect every app in Settings › Connected apps. Signing out everywhere disconnects them all.
            </p>
          </SectionCard>

          <SectionCard
            icon={<Telescope className="h-5 w-5 text-brand-deep" />}
            title="Discovery"
            testId="card-mcp-discovery"
          >
            <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-slate-600 dark:text-slate-300">
              <li>
                MCP Registry: <code className={C}>world.brainstorm/brainstorm</code> and{" "}
                <code className={C}>world.brainstorm/relay</code>
              </li>
              <li>
                Server cards: <code className={C}>{brainstorm}/server-card</code> and{" "}
                <code className={C}>{relay}/server-card</code>, listed in{" "}
                <code className={C}>/.well-known/ai-catalog.json</code>
              </li>
              <li>
                For agents reading this site: <code className={C}>/llms.txt</code>
              </li>
              <li>Streamable HTTP, stateless; protocol versions {PROTOCOL_VERSIONS}</li>
            </ul>
          </SectionCard>

          <OpenSourceSection />
        </div>
      </div>
    </InfoPageLayout>
  );
}
