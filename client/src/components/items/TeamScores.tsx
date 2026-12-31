/**
 * What a team has played and plays next, on its own page (./TeamView): its last match and its
 * next, the other results and fixtures, the table around it, and whose the scores are. From
 * OpenLigaDB (lib/scores), which covers the league alone. A team is drawn by its three letters:
 * the source's licence doesn't cover crests.
 */
import { useId, type ReactNode } from "react";
import { MapPin } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { dictionaryRelays, observerList } from "@/config/dictionary";
import { useEntryState } from "@/hooks/useEntryState";
import { parseCoordinate } from "@/lib/dlistFields";
import {
  against,
  formOf,
  LICENCE,
  matchesOf,
  outcomeFor,
  SOURCE,
  tableOf,
  type Match,
  type MatchTeam,
  type Outcome,
  type Season,
} from "@/lib/scores/season";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";

const DAY_SEC = 86_400;
/** Of the matches the boards don't show, how many are listed each way. */
const LISTED = 5;
/** The rows of the table shown around the team until the rest is asked for. */
const AROUND = 5;

const day = (at: number) =>
  new Date(at * 1000).toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });
const hour = (at: number) => new Date(at * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** The day a match is on, as a person would say it from `now`. */
function whenIs(at: number, now: number): string {
  const midnight = (seconds: number) => new Date(seconds * 1000).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(at) - midnight(now)) / (DAY_SEC * 1000));
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : day(at);
}

const SAYS: Record<Outcome, string> = { W: "Won", D: "Drew", L: "Lost" };
const TONE: Record<Outcome, string> = {
  W: "bg-emerald-700 text-white dark:bg-emerald-500 dark:text-slate-950",
  D: "bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-100",
  L: "bg-white text-rose-700 ring-1 ring-inset ring-rose-300 dark:bg-transparent dark:text-rose-300 dark:ring-rose-400/50",
};
const QUIET = "text-slate-600 dark:text-slate-400";
const STRONG = "text-slate-900 dark:text-slate-100";
const FIGURE = cn("block whitespace-nowrap font-bold tabular-nums tracking-tight", STRONG);

/** A team's own page, by the address of its item on our list; its name alone when the list has none. */
function TeamLink({ team, className, children }: { team: MatchTeam; className?: string; children: ReactNode }) {
  const author = parseCoordinate(observerList("teams"))?.pubkey;
  if (!team.item || !author) return <span className={className}>{children}</span>;
  const item = { id: "", kind: 39999, pubkey: author, tags: [["d", team.item]] };
  return (
    <Link href={eventPath(item, dictionaryRelays())} className={cn(className, "hover:text-brand-link")}>
      {children}
    </Link>
  );
}

function OutcomeMark({ outcome, says = SAYS[outcome] }: { outcome: Outcome; says?: string }) {
  return (
    <span
      title={says}
      className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold", TONE[outcome])}
    >
      <span aria-hidden="true">{outcome}</span>
      <span className="sr-only">{says}</span>
    </span>
  );
}

/** The last five results as letters, for beside the team's name. */
export function Form({ season, team }: { season: Season; team: number }) {
  const form = formOf(season, team);
  if (form.length === 0) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <ul className="flex gap-1.5" aria-label="Last five in the league, oldest first">
        {form.map((m) => {
          const outcome = outcomeFor(m, team)!;
          const { other, atHome } = against(m, team);
          return (
            <li key={m.id}>
              <OutcomeMark
                outcome={outcome}
                says={`${SAYS[outcome]}, ${atHome ? "v" : "at"} ${other.name}, ${day(m.at)}`}
              />
            </li>
          );
        })}
      </ul>
      <span className={cn("text-xs", QUIET)} aria-hidden="true">
        Last five in the league
      </span>
    </div>
  );
}

function Side({ team, mine }: { team: MatchTeam; mine: boolean }) {
  return (
    <TeamLink team={team} className="flex min-w-0 flex-col items-center gap-1.5 text-center">
      <span
        aria-hidden="true"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-primary/10 text-xs font-bold tracking-wide text-brand-deep ring-1 ring-inset ring-brand-primary/15 dark:bg-brand-primary/25 dark:text-brand-link"
      >
        {team.code}
      </span>
      <span className={cn("max-w-full break-words text-sm leading-tight", mine ? "font-bold" : "font-medium")}>
        {team.name}
      </span>
    </TeamLink>
  );
}

/** One match, large: its two sides, and between them the score or when it starts. */
function Board({
  match,
  team,
  head,
  children,
  testId,
}: {
  match: Match;
  team: number;
  head: string;
  children: ReactNode;
  testId: string;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border p-4" data-testid={testId}>
      <p className={cn("text-center text-xs font-medium", QUIET)}>{head}</p>
      <div className={cn("grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2", STRONG)}>
        <Side team={match.home} mine={match.home.id === team} />
        <div className="text-center" style={{ fontFamily: "var(--font-display)" }}>
          {children}
        </div>
        <Side team={match.away} mine={match.away.id === team} />
      </div>
      {match.ground && (
        <p className={cn("mt-auto flex items-center justify-center gap-1 text-center text-xs", QUIET)}>
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> {match.ground}
        </p>
      )}
    </div>
  );
}

function MatchRow({ match, team, now }: { match: Match; team: number; now: number }) {
  const { other, atHome } = against(match, team);
  const outcome = outcomeFor(match, team);
  // The team's own goals first, whichever side it was on.
  const score = match.score && (atHome ? match.score : [match.score[1], match.score[0]]);
  return (
    <li className="flex min-h-12 items-center gap-2.5 border-b border-border last:border-0">
      <time dateTime={new Date(match.at * 1000).toISOString()} className={cn("w-[4.2rem] shrink-0 text-xs", QUIET)}>
        {day(match.at)}
      </time>
      <TeamLink
        team={other}
        className={cn("min-w-0 flex-1 break-words py-3 text-sm font-medium leading-tight", STRONG)}
      >
        <span className={cn("font-normal", QUIET)}>{atHome ? "v " : "at "}</span>
        {other.name}
      </TeamLink>
      {score ? (
        <span className={cn("shrink-0 text-sm font-semibold tabular-nums", STRONG)}>{score.join("–")}</span>
      ) : (
        <span className={cn("shrink-0 text-xs tabular-nums", match.at > now ? STRONG : QUIET)}>
          {match.at > now ? hour(match.at) : "No result yet"}
        </span>
      )}
      {outcome && <OutcomeMark outcome={outcome} />}
    </li>
  );
}

function Matches({ title, matches, team, now }: { title: string; matches: Match[]; team: number; now: number }) {
  const id = useId();
  if (matches.length === 0) return null;
  return (
    <section aria-labelledby={id} className="min-w-0">
      <SectionHeader id={id} variant="title" kicker={title} />
      <ul className="mt-1">
        {matches.slice(0, LISTED).map((m) => (
          <MatchRow key={m.id} match={m} team={team} now={now} />
        ))}
      </ul>
    </section>
  );
}

const WIDE = "hidden sm:table-cell";
const COLUMNS: { short: string; long: string; className?: string }[] = [
  { short: "P", long: "Played" },
  { short: "W", long: "Won", className: WIDE },
  { short: "D", long: "Drawn", className: WIDE },
  { short: "L", long: "Lost", className: WIDE },
  { short: "GD", long: "Goal difference" },
  { short: "Pts", long: "Points" },
];

function Table({ season, team }: { season: Season; team: number }) {
  const id = useId();
  // Kept on the entry: Back from another team's page finds the table as it was left.
  const [whole, setWhole] = useEntryState("teamPage.wholeTable", false);
  const rows = tableOf(season);
  if (rows.length === 0) return null;
  const at = rows.findIndex((r) => r.team.id === team);
  const from = Math.max(0, Math.min(at - 2, rows.length - AROUND));
  const number = "px-1.5 py-3 text-right tabular-nums sm:px-3";
  return (
    <section aria-labelledby={id} className="space-y-2">
      <SectionHeader id={id} variant="title" kicker={season.league.name} />
      <div className="rounded-xl border border-border p-1.5 sm:p-2">
        <table className="w-full text-sm" aria-labelledby={id}>
          <thead className={cn("text-xs", QUIET)}>
            <tr>
              <th scope="col" className="w-8 px-1.5 py-2 text-right font-medium sm:px-3">
                <span className="sr-only">Place</span>
              </th>
              <th scope="col" className="px-1.5 py-2 text-left font-medium">
                Team
              </th>
              {COLUMNS.map(({ short, long, className }) => (
                <th key={short} scope="col" className={cn("px-1.5 py-2 text-right font-medium sm:px-3", className)}>
                  <abbr title={long} className="no-underline">
                    {short}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(whole ? rows : rows.slice(from, from + AROUND)).map((r) => {
              const mine = r.team.id === team;
              const difference = r.scored - r.conceded;
              return (
                <tr
                  key={r.team.id}
                  aria-current={mine || undefined}
                  className={cn(
                    "border-t border-border",
                    mine
                      ? cn("bg-brand-primary/[0.08] font-bold dark:bg-brand-primary/20", STRONG)
                      : "text-slate-600 dark:text-slate-300",
                  )}
                >
                  <td className={number}>{r.place}</td>
                  <td className="px-1.5">
                    <TeamLink team={r.team} className="block py-3">
                      {r.team.name}
                    </TeamLink>
                  </td>
                  <td className={number}>{r.played}</td>
                  <td className={cn(number, WIDE)}>{r.won}</td>
                  <td className={cn(number, WIDE)}>{r.drawn}</td>
                  <td className={cn(number, WIDE)}>{r.lost}</td>
                  <td className={number}>
                    {difference > 0 ? "+" : difference < 0 ? "−" : ""}
                    {Math.abs(difference)}
                  </td>
                  <td className={cn(number, "font-bold", STRONG)}>{r.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length > AROUND && (
          <Button variant="ghost" className="mt-1 h-11 w-full" onClick={() => setWhole(!whole)} aria-expanded={whole}>
            {whole ? "Show less" : "Show the whole table"}
          </Button>
        )}
      </div>
    </section>
  );
}

function Out({ to }: { to: { name: string; href: string } }) {
  return (
    <a href={to.href} target="_blank" rel="noopener noreferrer" className="text-brand-link hover:underline">
      {to.name}
    </a>
  );
}

/** `now`, in seconds, is when the season was last asked for (hooks/useSeason). */
export function TeamScores({ season, team, now }: { season: Season; team: number; now: number }) {
  const { played, waiting, coming } = matchesOf(season, team, now);
  const [last] = played;
  // A match under way, or just over and not typed in yet, stands where the next one would.
  const started = waiting.find((m) => now - m.at < DAY_SEC);
  const next = started ?? coming[0];
  const others = [...played, ...waiting].filter((m) => m !== last && m !== started).sort((a, b) => b.at - a.at);
  const round = next?.round ? ` · Round ${next.round}` : "";
  return (
    <div className="space-y-7">
      <div className={cn("grid gap-3", last && next && "sm:grid-cols-2")}>
        {last?.score && (
          <Board match={last} team={team} head={`Full time · ${day(last.at)}`} testId="team-last">
            <span className={cn(FIGURE, "text-4xl leading-none")}>{last.score.join("–")}</span>
            {last.half && <span className={cn("text-xs", QUIET)}>Half time {last.half.join("–")}</span>}
          </Board>
        )}
        {next && (
          <Board
            match={next}
            team={team}
            head={`${started ? "No result yet" : "Next in the league"}${round}`}
            testId="team-next"
          >
            <span className={cn(FIGURE, "text-2xl leading-9")}>{hour(next.at)}</span>
            <span className={cn("text-xs", QUIET)}>{whenIs(next.at, now)}</span>
          </Board>
        )}
      </div>
      <div className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
        <Matches title="Results" matches={others} team={team} now={now} />
        <Matches title="Coming up" matches={coming.filter((m) => m !== next)} team={team} now={now} />
      </div>
      <Table season={season} team={team} />
      <p className={cn("text-xs", QUIET)}>
        {season.askedAt !== null && `Checked ${day(season.askedAt)}, ${hour(season.askedAt)}. `}
        Scores from <Out to={SOURCE} />, entered by volunteers, under the <Out to={LICENCE} />. Cup matches aren&apos;t
        in them, and the table is counted from the results.
      </p>
    </div>
  );
}
