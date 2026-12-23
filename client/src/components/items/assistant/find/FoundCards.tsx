/**
 * What the chat found (lib/assistant/find), each a card with the one thing to do with it. Music plays
 * in the app's own player and goes on when the chat is closed; a stream plays on its card; the rest
 * opens a page: ours for an article, an event, a place or a person, the seller's or the app's own for
 * those. Nothing starts by itself.
 */
import { lazy, Suspense, useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "wouter";
import {
  AppWindow,
  ArrowRight,
  BookMarked,
  BookOpen,
  CalendarDays,
  ChefHat,
  CircleDot,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  HandHeart,
  ListChecks,
  Loader2,
  MapPin,
  MessagesSquare,
  Music,
  Pause,
  Play,
  Radio,
  ScrollText,
  ShoppingBag,
  Star,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { RowMenu, RowPlace } from "@/components/share/answer/RowMenu";
import { SaveButton } from "@/components/share/SaveButton";
import { steppingAside } from "@/components/items/assistant/stepAside";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { MediaImg } from "@/components/ui/media-img";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { FINDS, type FindRead, type FindWhat, type FoundThing } from "@/lib/assistant/find/find";
import { setPlaylist, toggleTrack, useTrackPlayer } from "@/lib/audioPlayer";
import { publicOrigin } from "@/lib/publicOrigin";
import { eventPath } from "@/lib/shareId";
import { TAB_LABELS } from "@/services/search/tabs";
import { cn } from "@/lib/utils";
import { GoingRow, goingTo } from "./GoingRow";

const LiveVideoPlayer = lazy(() =>
  import("@/components/share/LiveVideoPlayer").then((m) => ({ default: m.LiveVideoPlayer })),
);

export const FIND_ICONS: Record<FindWhat, LucideIcon> = {
  listen: Music,
  watch: Radio,
  read: BookOpen,
  shop: ShoppingBag,
  apps: AppWindow,
  events: CalendarDays,
  places: MapPin,
  recipes: ChefHat,
  books: BookMarked,
  people: Users,
  communities: MessagesSquare,
  repos: FolderGit2,
  issues: CircleDot,
  prs: GitPullRequest,
  nips: ScrollText,
  fundraisers: HandHeart,
  reviews: Star,
  lists: ListChecks,
};

/** What the button that opens a thing's own page says: what they do there. "View", for the rest. */
const SEE: Partial<Record<FindWhat, string>> = {
  events: "See details",
  places: "See details",
  fundraisers: "See details",
  reviews: "Read",
  repos: "Open",
  issues: "Open",
  prs: "Open",
  nips: "Open",
  lists: "Open",
};

/** Where all of them are: a tab of the Search page's, or a list's own page there. */
const TABS: Record<string, string> = { ...TAB_LABELS, places: "Places", books: "Books" };

const trackOf = (t: FoundThing) => ({ title: t.title, artist: t.by, cover: t.picture, href: t.href });

/** Its page: ours in place, anyone else's in a tab of its own. */
function PageLink({
  to,
  children,
  ...rest
}: {
  to: string;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return to.startsWith("/") ? (
    <Link href={to} {...rest}>
      {children}
    </Link>
  ) : (
    <a href={to} target="_blank" rel="noopener noreferrer" {...rest}>
      {children}
    </a>
  );
}

const PILL = "h-9 gap-1.5 rounded-full px-3.5";

function PlayButton({ thing, src, onPlay }: { thing: FoundThing; src: string; onPlay: () => void }) {
  const { isPlaying, isLoading } = useTrackPlayer(thing.id);
  const Icon = isLoading ? Loader2 : isPlaying ? Pause : Play;
  const says = isPlaying ? "Pause" : "Play";
  return (
    <Button
      type="button"
      size="sm"
      className={PILL}
      aria-label={`${says} ${thing.title}`}
      onClick={() => {
        onPlay();
        toggleTrack(thing.id, src, trackOf(thing));
      }}
    >
      <Icon aria-hidden className={cn(isLoading && "animate-spin")} />
      {says}
    </Button>
  );
}

function PageButton({
  thing,
  to,
  says,
  icon: Icon,
}: {
  thing: FoundThing;
  to: string;
  says: string;
  icon: LucideIcon;
}) {
  return (
    <Button asChild size="sm" className={PILL}>
      <PageLink to={to} aria-label={`${says} ${thing.title}`}>
        <Icon aria-hidden />
        {says}
      </PageLink>
    </Button>
  );
}

function FoundRow({ thing, what, onPlay }: { thing: FoundThing; what?: FindWhat; onPlay: () => void }) {
  const [watching, setWatching] = useState(false);
  const [broken, setBroken] = useState(false);
  const { act, event } = thing;
  const going = goingTo(thing, useActiveAccountDisplay()?.pubkey);
  const saves = event ?? thing.keep;
  const menu = event && (
    <RowMenu
      event={event}
      author={thing.by}
      at={`found-${thing.id}`}
      link={publicOrigin() + eventPath(event)}
      className="ml-auto"
    />
  );
  const Kind = what ? FIND_ICONS[what] : FileText;
  const none = (
    <span className="flex h-full w-full items-center justify-center">
      <Kind className="h-6 w-6 text-slate-400 dark:text-slate-500" aria-hidden />
    </span>
  );
  return (
    <li className="px-3 py-3" data-testid="assistant-found-thing">
      {act.do === "watch" && watching && (
        <div className="mb-3 overflow-hidden rounded-xl bg-black">
          <Suspense fallback={<div className="aspect-video" />}>
            <LiveVideoPlayer
              src={act.src}
              poster={thing.picture}
              autoStart
              frameless
              onError={() => {
                setWatching(false);
                setBroken(true);
              }}
            />
          </Suspense>
        </div>
      )}
      <div className="flex gap-3">
        <div
          className={cn(
            "h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800",
            what === "people" && "rounded-full",
          )}
        >
          {thing.picture ? (
            <MediaImg
              src={thing.picture}
              preset="media_320"
              alt=""
              loading="lazy"
              className={cn("h-full w-full object-cover", what === "books" && "object-contain")}
              fallback={none}
            />
          ) : (
            none
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-1">
            <PageLink
              to={thing.href}
              className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-semibold text-slate-900 hover:underline dark:text-slate-100"
            >
              {thing.title}
            </PageLink>
            {saves && <SaveButton event={saves} of={thing.title} className="-mb-2 -mt-2" />}
          </div>
          {thing.by && <p className="truncate text-xs text-slate-500 dark:text-slate-400">{thing.by}</p>}
          {thing.line && (
            <p
              className={cn(
                "line-clamp-2 break-words text-xs",
                act.do === "buy"
                  ? "font-semibold text-slate-900 dark:text-slate-100"
                  : "text-slate-500 dark:text-slate-400",
              )}
            >
              {thing.line}
            </p>
          )}
          {going ? (
            <GoingRow event={going} title={thing.title} menu={menu} />
          ) : (
            <div className="mt-2 flex items-center gap-1">
              {act.do === "play" && <PlayButton thing={thing} src={act.src} onPlay={onPlay} />}
              {act.do === "watch" && (
                <Button
                  type="button"
                  size="sm"
                  variant={watching ? "outline" : "primary"}
                  className={PILL}
                  aria-label={`${watching ? "Close" : "Watch"} ${thing.title}`}
                  onClick={() => {
                    setBroken(false);
                    setWatching((was) => !was);
                  }}
                >
                  {watching ? <X aria-hidden /> : <Play aria-hidden />}
                  {watching ? "Close" : "Watch"}
                </Button>
              )}
              {act.do === "read" && <PageButton thing={thing} to={thing.href} says="Read" icon={BookOpen} />}
              {act.do === "buy" && (
                <PageButton
                  thing={thing}
                  to={act.to ?? thing.href}
                  says="View and buy"
                  icon={act.to ? ExternalLink : ShoppingBag}
                />
              )}
              {(act.do === "see" || act.do === "go") && (
                <PageButton thing={thing} to={thing.href} says={(what && SEE[what]) ?? "View"} icon={ArrowRight} />
              )}
              {act.do === "get" && <PageButton thing={thing} to={act.to} says="Get the app" icon={Download} />}
              {menu}
            </div>
          )}
          {broken && (
            <p role="alert" className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              This stream won&apos;t play here. Its page may have another way to watch it.
            </p>
          )}
        </div>
      </div>
      {event && <RowPlace event={event} author={thing.by} at={`found-${thing.id}`} />}
    </li>
  );
}

/** What stands over the cards where nothing is spelled as asked. */
const nearSaid = (near: string[]) =>
  near.length === 1
    ? `Showing ${near[0]}`
    : `Did you mean ${near.slice(0, -1).join(", ")} or ${near[near.length - 1]}?`;

export function FoundCards({ read, onOpen }: { read: FindRead; onOpen: (e: MouseEvent) => void }) {
  const { ask, things, feeds, near, href } = read;
  const me = useActiveAccountDisplay()?.pubkey;
  const [open, setOpen] = useState(false);
  const songs = things.flatMap((t) => (t.act.do === "play" ? [{ id: t.id, src: t.act.src, ...trackOf(t) }] : []));
  return (
    <Card className="overflow-hidden" onClickCapture={steppingAside(onOpen)} data-testid="assistant-found">
      {near && (
        <p className="border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-600 dark:border-slate-800 dark:text-slate-300">
          {nearSaid(near)}
        </p>
      )}
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {things.map((thing) => (
          <FoundRow
            key={thing.id}
            thing={thing}
            what={ask.saved ? thing.what : ask.what}
            onPlay={() => setPlaylist(songs)}
          />
        ))}
      </ul>
      {things.some((t) => goingTo(t, me)) && (
        <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          Your answer is public, under your name. Press it again to take it back.
        </p>
      )}
      {feeds.length > 0 && (
        <div className="border-t border-slate-100 px-3 py-1 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setOpen((was) => !was)}
            aria-expanded={open}
            className="flex min-h-9 items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
          >
            {open ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            )}
            {feeds.length}
            {things.length > 0 && " more"} from automated accounts
          </button>
          {open && (
            <ul className="space-y-2 pb-2 pl-5">
              {feeds.map((t) => (
                <li key={t.id} className="text-sm">
                  <PageLink to={t.href} className="line-clamp-2 text-slate-700 hover:underline dark:text-slate-200">
                    {t.title} <span className="text-xs text-slate-500 dark:text-slate-400">{t.by}</span>
                  </PageLink>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {/* Their own events have no page of them all: these are all of them. */}
      {!ask.mine && (
        <Link
          href={href}
          className="block border-t border-slate-100 px-3 py-3 text-sm font-semibold text-brand-link hover:underline dark:border-slate-800"
        >
          See all in {ask.saved ? "Saved" : TABS[FINDS[ask.what].tab]}
        </Link>
      )}
    </Card>
  );
}
