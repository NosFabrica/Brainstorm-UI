/**
 * A sports team on its own page (ADR 0007, tier three): who they are, the way into the reader's
 * Observer, and the other teams of their league. For a league the app has the scores of
 * (config/scores), what they have played and what is next stand in for those (./TeamScores).
 */
import { useId, useMemo, type ReactNode } from "react";
import { ExternalLink, Search } from "lucide-react";
import { Link } from "wouter";
import { DListItemNeighbours } from "@/components/dictionary/DListItemNeighbours";
import type { ItemViewProps } from "@/components/items/itemViews";
import { TEAM_FIELDS, teamOf } from "@/components/items/sportsTeam";
import { AdminDefinition, ConceptLink } from "@/components/share/DListItemParts";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { Skeleton } from "@/components/ui/skeleton";
import { dictionaryRelays, observerList } from "@/config/dictionary";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { isCurated, playsIn, useObserverListItems } from "@/hooks/useObserverListItems";
import { useSeason } from "@/hooks/useSeason";
import { fieldCell, httpUrl, parseCoordinate, undeclaredFields } from "@/lib/dlistFields";
import { siteOf } from "@/lib/frontPage/readerSettings";
import { written } from "@/lib/frontPage/teamSuggestions";
import { useProxiedSrc } from "@/lib/imageProxy";
import { ordinal, tableOf, teamOfItem } from "@/lib/scores/season";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";
import type { DictionaryItem } from "@/services/dictionary";
import { AddToObserver } from "./AddToObserver";
import { Form, TeamScores } from "./TeamScores";

/** A description as plain words: a few carry leftover markup from their source. */
const plain = (text: string | null) =>
  text
    ?.replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim() || null;

export function TeamView({ event, view }: ItemViewProps) {
  const { resolved, usedFields } = view;
  const team = useMemo(() => teamOf(event, resolved.governing)!, [event, resolved.governing]);
  const isAdmin = useActiveAccountDisplay()?.isAdmin === true;
  const curated = isCurated(event, observerList("teams"));
  // Only the list's own item: a stranger's may use the same `d` for any team.
  const covered = curated ? teamOfItem(event.tags.find((t) => t[0] === "d")?.[1] ?? "") : null;
  const scores = useSeason(covered?.league ?? null);
  // A new season's, before its fixtures are out, has nothing to show.
  const season = scores.season?.matches.length ? scores.season : null;
  const row = covered && season && tableOf(season).find((r) => r.team.id === covered.team.id);

  const league = parseCoordinate(team.league);
  const leagueLink = covered && league && (
    <Link
      href={eventPath({ id: "", kind: 39999, pubkey: league.pubkey, tags: [["d", league.d]] }, dictionaryRelays())}
      className="text-brand-link hover:underline"
    >
      {covered.league.name}
    </Link>
  );
  const facts: { label: string; value: ReactNode; wide?: boolean }[] = [
    { label: "League", value: leagueLink },
    { label: "Home city", value: team.city },
    { label: "Home venue", value: team.venue },
    {
      label: "Website",
      value: team.website && (
        <a
          href={team.website}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex max-w-full items-center gap-1.5 text-brand-link hover:underline"
        >
          <span className="truncate">{siteOf(team.website) ?? "Open"}</span>
          <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </a>
      ),
    },
    { label: "Also known as", value: team.knownAs, wide: true },
  ].filter((f) => f.value);
  // The name people write, which an encyclopedia's often isn't: what a paper and a search look for.
  const name = team.commonName ?? written(team.name);
  const about = plain(team.description);
  const line = [team.sport, team.country, row && `${ordinal(row.place)} of ${covered.league.teams.length}`];

  // The admin's fold: declared fields the page doesn't show, and tags outside the definition.
  const used = new Set<string>([...usedFields, ...Object.values(TEAM_FIELDS)]);
  const unshown = resolved.governing.fields
    .map((field) => ({ field, cell: fieldCell(event, field) }))
    .filter((c) => !used.has(c.field.name) && c.cell.value != null);

  return (
    <div className="space-y-6" data-testid="dlist-item-hero" data-definition="read" data-view="team">
      {isAdmin && (
        <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-brand-primary">
          <ConceptLink event={event} list={resolved.governing.plural}>
            {resolved.governing.singular}
          </ConceptLink>
        </p>
      )}
      <div className="flex items-start gap-4 sm:gap-5">
        <Mark
          src={team.image}
          letters={covered?.team.code ?? initials(team.name)}
          className="h-16 w-16 rounded-2xl text-lg sm:h-24 sm:w-24 sm:text-2xl"
        />
        <div className="min-w-0 flex-1">
          <h1
            className="break-words text-2xl font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl"
            style={{ fontFamily: "var(--font-display)" }}
          >
            {team.name}
          </h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{line.filter(Boolean).join(" · ")}</p>
          {covered && season && <Form season={season} team={covered.team.id} />}
        </div>
      </div>
      {about && <p className="break-words text-[15px] text-slate-700 dark:text-slate-300">{about}</p>}

      <div className="flex flex-col items-start gap-x-3 gap-y-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        {curated && <AddToObserver team={name} />}
        <Button asChild variant="outline" className="h-11 w-full sm:w-auto">
          <Link href={`/?q=${encodeURIComponent(name)}`}>
            <Search aria-hidden="true" />
            See what people say
          </Link>
        </Button>
      </div>

      {covered && scores.loading && <ScoresLoading />}
      {covered && scores.failed && (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-slate-600 dark:text-slate-400" role="status">
          The scores didn&apos;t load.
          <Button variant="link" className="h-11 px-1" onClick={scores.retry}>
            Try again
          </Button>
        </p>
      )}
      {covered && season && <TeamScores season={season} team={covered.team.id} now={scores.now} />}

      {facts.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
          {facts.map((f) => (
            <div key={f.label} className={cn("min-w-0", f.wide && "col-span-full")}>
              <dt className="text-xs text-slate-600 dark:text-slate-400">{f.label}</dt>
              <dd className="break-words text-sm font-medium text-slate-900 dark:text-slate-100">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {/* A covered team's table links the others of its league: the list isn't read for them. */}
      {!covered && team.league ? (
        <LeagueTeams event={event} view={view} league={team.league} />
      ) : (
        <DListItemNeighbours event={event} resolved={resolved} more={!covered} />
      )}
      <AdminDefinition
        event={event}
        resolved={resolved}
        cells={unshown}
        extras={undeclaredFields(event, resolved.governing.fields)}
      />
    </div>
  );
}

/** The league's other teams as small pictures, each a way to its own page; the list's own when there are none. */
function LeagueTeams({ event, view, league }: ItemViewProps & { league: string }) {
  const id = useId();
  const others = useObserverListItems(observerList("teams")).filter(
    (t) => playsIn(t.item, league) && t.item.id !== event.id,
  );
  return (
    <>
      {others.length > 0 && (
        <section aria-labelledby={id}>
          <SectionHeader id={id} variant="title" kicker="More from this league" />
          <ul className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-6">
            {others.map(({ name, item }) => (
              <li key={item.id} className="min-w-0">
                <TeamTile name={name} item={item} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <DListItemNeighbours event={event} resolved={view.resolved} more={others.length === 0} />
    </>
  );
}

function TeamTile({ name, item }: { name: string; item: DictionaryItem }) {
  return (
    <Link href={eventPath(item, dictionaryRelays())} className="group block" title={name}>
      <Mark
        src={httpUrl(item.tags.find((t) => t[0] === TEAM_FIELDS.image)?.[1])}
        letters={initials(name)}
        className="aspect-square w-full rounded-xl text-base"
      />
      <span className="mt-1.5 line-clamp-2 block break-words text-xs font-medium leading-snug text-slate-800 group-hover:text-brand-link dark:text-slate-200">
        {name}
      </span>
    </Link>
  );
}

/** The two boards' room, held while the scores are asked for. */
function ScoresLoading() {
  return (
    <div className="grid gap-3 sm:grid-cols-2" role="status">
      <span className="sr-only">Loading the scores</span>
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-40 rounded-xl" />
    </div>
  );
}

/** Two letters to stand in for a picture the list doesn't hold: "AV" for Aston Villa F.C. */
function initials(name: string): string {
  const parts = name
    .replace(/(?:A\.)?F\.C\.|\b(?:FC|CF|AFC|The)\b/g, " ")
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w));
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? name).slice(0, 2)).toUpperCase();
}

/** The team's picture, whole and on white as they are drawn to be; its letters where none loads. */
function Mark({ src, letters, className }: { src: string | null; letters: string; className: string }) {
  // The resized copy first, then the picture itself: some hosts' pictures the resizer won't take.
  const picture = useProxiedSrc(src ?? undefined, "media_320", "normal");
  const shown = picture.spent ? undefined : picture.src;
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden font-bold tracking-wide ring-1 ring-inset",
        shown
          ? "bg-white ring-black/10 dark:ring-white/10"
          : "bg-brand-primary/10 text-brand-deep ring-brand-primary/15 dark:bg-brand-primary/25 dark:text-brand-link",
        className,
      )}
    >
      {shown ? (
        <img
          src={shown}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={picture.onError}
          className="h-full w-full object-contain p-1.5"
        />
      ) : (
        <span aria-hidden="true">{letters}</span>
      )}
    </span>
  );
}
