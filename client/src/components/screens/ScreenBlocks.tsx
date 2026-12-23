/**
 * A screen drawn: the blocks a program laid out (lib/assistant/screens/view), each by a component of
 * ours. Words are shown as words, never as markup or a link, and a post is its own card, as anywhere.
 */
import { useMemo, useState, type MouseEvent } from "react";
import { Link } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { ChartPlot } from "@/components/ChartPlot";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { ScreenOffers } from "@/components/acts/ScreenOffers";
import { ShareNoteCard } from "@/components/share/ShareNoteCard";
import { AllResultRow } from "@/components/search/AllResultRow";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatTile } from "@/components/ui/stat-tile";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { nameIn, shortNpub } from "@/lib/displayName";
import { eventPath, profilePath } from "@/lib/shareId";
import { ACTS_ON } from "@/lib/assistant/actions/allowed";
import type { HeldAct } from "@/lib/assistant/actions/act";
import { peopleOf, type Block, type LeafBlock, type ScreenRun } from "@/lib/assistant/screens/view";

type Profiles = ReturnType<typeof useLiveProfiles>;
interface Drawn {
  run: Pick<ScreenRun, "blocks" | "posts" | "names">;
  posts: Map<string, NostrEvent>;
  profiles: Profiles;
  onAct?: (act: HeldAct) => void;
  onOpen?: (e: MouseEvent) => void;
}

/** What the person can do to a whole list of them, where its program offered it. */
function Offers({ block, run, posts, profiles, onAct, onOpen }: { block: LeafBlock } & Drawn) {
  if (block.type !== "posts" && block.type !== "people") return null;
  // One kept from when more was switched on offers what still is.
  const offer = block.offer?.filter((does) => ACTS_ON.includes(does)) ?? [];
  if (!offer.length) return null;
  const nameFor = (pubkey: string) => nameIn(profiles.get(pubkey)) ?? run.names[pubkey] ?? shortNpub(pubkey);
  const events = block.type === "posts" ? block.items.flatMap((p) => posts.get(p.id) ?? []) : [];
  const people = block.type === "people" ? block.items.map((p) => p.pubkey) : events.map((e) => e.pubkey);
  return (
    <ScreenOffers
      offer={offer}
      about={{
        people: [...new Set(people)].map((pubkey) => ({ pubkey, name: nameFor(pubkey) })),
        posts: events.map((event) => ({ event, author: nameFor(event.pubkey) })),
      }}
      onAct={onAct}
      onOpen={onOpen}
    />
  );
}

/** Posts and people drawn before the rest are asked for: a card each, and a drawer is narrow. */
const FIRST = 10;

function MoreAfter<T>({ items, children }: { items: T[]; children: (item: T, i: number) => React.ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      {(all ? items : items.slice(0, FIRST)).map(children)}
      {!all && items.length > FIRST && (
        <Button size="sm" variant="outline" onClick={() => setAll(true)} data-testid="screen-more">
          Show {items.length - FIRST} more
        </Button>
      )}
    </>
  );
}

const Note = ({ children }: { children: string }) =>
  children ? (
    <p className="mb-1 text-xs text-slate-500 dark:text-slate-400" data-testid="screen-note">
      {children}
    </p>
  ) : null;

function Post({
  event,
  note,
  posts,
  profiles,
}: { event: NostrEvent; note: string } & Pick<Drawn, "posts" | "profiles">) {
  const profile = profiles.get(event.pubkey);
  return (
    <div data-testid="screen-post">
      <Note>{note}</Note>
      {event.kind === 1 ? (
        <Card className="p-2">
          <ShareNoteCard event={event} profiles={profiles} eventsById={posts} href={eventPath(event)} showAuthor />
        </Card>
      ) : (
        <AllResultRow event={event} author={null} name={nameIn(profile)} picture={profile?.picture} query="" />
      )}
    </div>
  );
}

function ChartBlock({ block }: { block: Extract<LeafBlock, { type: "chart" }> }) {
  const [table, setTable] = useState(false);
  return (
    <Card className="space-y-3 p-3" data-testid="screen-chart">
      <div className="flex items-start justify-between gap-3">
        <h4 className="min-w-0 text-sm font-semibold text-slate-900 dark:text-slate-100">{block.title}</h4>
        <button
          type="button"
          onClick={() => setTable((was) => !was)}
          className="shrink-0 text-xs font-medium text-slate-500 hover:text-slate-900 hover:underline dark:text-slate-400 dark:hover:text-slate-100"
        >
          {table ? "Chart" : "Table"}
        </button>
      </div>
      <ChartPlot title={block.title} points={block.points} layout={block.layout} table={table} />
    </Card>
  );
}

function Leaf({ block, ...drawn }: { block: LeafBlock } & Drawn) {
  const { run, posts, profiles } = drawn;
  switch (block.type) {
    case "heading":
      return <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{block.text}</h3>;
    case "text":
      return (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700 dark:text-slate-200">
          {block.text}
        </p>
      );
    case "stats":
      return (
        <div className="flex flex-wrap gap-2">
          {block.items.map((s, i) => (
            <StatTile key={i} compact value={s.value} label={s.label} />
          ))}
        </div>
      );
    case "posts":
      return (
        <div className="space-y-3">
          <MoreAfter items={block.items}>
            {({ id, note }) => {
              const event = posts.get(id);
              return event && <Post key={id} event={event} note={note} posts={posts} profiles={profiles} />;
            }}
          </MoreAfter>
          <Offers block={block} {...drawn} />
        </div>
      );
    case "people":
      return (
        <div className="space-y-2">
          <MoreAfter items={block.items}>
            {({ pubkey, note }, i) => {
              const profile = profiles.get(pubkey);
              const name = nameIn(profile) ?? run.names[pubkey];
              return (
                <Link
                  key={i}
                  href={profilePath(pubkey)}
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-2 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
                  data-testid="screen-person"
                >
                  <Avatar className="h-9 w-9">
                    {profile?.picture ? <AvatarImage src={profile.picture} alt="" className="object-cover" /> : null}
                    <AvatarFallback className="overflow-hidden rounded-full">
                      <DefaultAvatarImg />
                    </AvatarFallback>
                  </Avatar>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {name}
                    </span>
                    {note && <span className="block text-xs text-slate-500 dark:text-slate-400">{note}</span>}
                  </span>
                </Link>
              );
            }}
          </MoreAfter>
          <Offers block={block} {...drawn} />
        </div>
      );
    case "chart":
      return <ChartBlock block={block} />;
    case "table":
      return (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="screen-table">
            <thead>
              <tr className="text-left text-xs text-slate-500 dark:text-slate-400">
                {block.columns.map((c, i) => (
                  <th key={i} className="pb-1 pr-3 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={i} className="border-t border-slate-100 dark:border-slate-800">
                  {row.map((cell, j) => (
                    <td key={j} className="py-1.5 pr-3 align-top text-slate-700 dark:text-slate-200">
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export function ScreenBlocks({ run, onOpen, onAct }: Pick<Drawn, "run" | "onOpen" | "onAct">) {
  const posts = useMemo(() => new Map(run.posts.map((p) => [p.id, p])), [run.posts]);
  const people = useMemo(
    () => [...new Set([...run.posts.map((p) => p.pubkey), ...peopleOf(run.blocks)])],
    [run.posts, run.blocks],
  );
  const profiles = useLiveProfiles(people);
  const drawn = { run, posts, profiles, onAct, onOpen };
  const draw = (block: Block, i: number) =>
    block.type === "tabs" ? (
      <Tabs key={i} defaultValue="0">
        <TabsList className="h-auto max-w-full flex-wrap justify-start rounded-2xl">
          {block.tabs.map((t, j) => (
            <TabsTrigger key={j} value={String(j)} data-testid="screen-tab">
              {t.title}
            </TabsTrigger>
          ))}
        </TabsList>
        {block.tabs.map((t, j) => (
          <TabsContent key={j} value={String(j)} className="space-y-4 pt-2">
            {t.blocks.map((b, k) => (
              <Leaf key={k} block={b} {...drawn} />
            ))}
          </TabsContent>
        ))}
      </Tabs>
    ) : (
      <Leaf key={i} block={block} {...drawn} />
    );
  return (
    <div
      className="space-y-4"
      // As the feed's cards: heard on its way down, so the drawer steps aside for the page a card opens.
      onClickCapture={(e) => {
        if (
          (e.target as HTMLElement).closest("a, [data-testid=screen-post]") &&
          !(e.target as HTMLElement).closest("button, video, [data-noopen]")
        )
          onOpen?.(e);
      }}
      data-testid="screen-blocks"
    >
      {run.blocks.map(draw)}
    </div>
  );
}
