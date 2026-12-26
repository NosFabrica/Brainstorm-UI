/**
 * What the reader saved (services/saves), the newest first, all of it or one kind of thing. Opening
 * the page opens the list, so an extension or a phone may ask them to; one opened earlier this visit
 * shows at once. What another app saved in the
 * open is set apart: anyone can see it, and nothing saved here is there.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useEntryState } from "@/hooks/useEntryState";
import { Bookmark, Loader2, Lock } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { logout } from "@/accounts/login-flow";
import { AppHeader } from "@/components/AppHeader";
import { Footer } from "@/components/Footer";
import { AllResults } from "@/components/search/AllResults";
import { TagFilterChip } from "@/components/tags/TagFilterChip";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useTaggedItems } from "@/hooks/useTaggedItems";
import { pageWidth } from "@/lib/pageWidth";
import type { Saved } from "@/lib/saves";
import { taggableType } from "@/lib/taggable";
import { cn } from "@/lib/utils";
import { heldSaves, isSavedAt, openSaves, savesVersion, watchSaves, type NotSaved } from "@/services/saves";

/** Read at most, the newest: past this a relay turns the question away. */
const MOST = 300;

const CANT: Record<NotSaved, string> = {
  unread: "Your saved list couldn't be read just now.",
  sealed: "Your saved list wouldn't open with this account.",
  declined: "Your saved list is locked, so only you can see it. Approve it in your signer to open it.",
  signer: "Your signer didn't answer. Open it, then try again.",
  unsent: "Your saved list couldn't be read just now.",
  full: "Your saved list couldn't be read just now.",
};

export default function SavedPage() {
  const user = useActiveAccountDisplay();
  if (!user) return null;
  return (
    <div className="flex min-h-page flex-col bg-background text-foreground">
      <AppHeader user={user} onLogout={() => logout()} />
      <main className={cn(pageWidth("reading"), "flex-1 py-6 sm:py-8")} data-testid="page-saved">
        <h1 className="font-brand text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          Saved
        </h1>
        <p className="mb-5 mt-1 flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden /> Only you can see what you save.
        </p>
        <SavedList key={user.pubkey} me={user.pubkey} />
      </main>
      <Footer minimal />
    </div>
  );
}

function SavedList({ me }: { me: string }) {
  // Opened earlier this visit: shown at once, and read again behind it.
  const [read, setRead] = useState<Awaited<ReturnType<typeof openSaves>> | null>(() => {
    const saved = heldSaves(me);
    return saved && { success: true, saved };
  });
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let here = true;
    // A list on screen stays there: only a newer one takes its place, never "couldn't be read".
    const orShown = (next: typeof read) => (shown: typeof read) => (shown?.success && !next?.success ? shown : next);
    setRead(orShown(null));
    void openSaves(me).then((r) => here && setRead(orShown(r)));
    return () => {
      here = false;
    };
  }, [me, asked]);

  if (!read) return <Waiting />;
  if (!read.success)
    return (
      <EmptyState
        icon={Lock}
        title="Not opened"
        description={CANT[read.why]}
        action={<Button onClick={() => setAsked((n) => n + 1)}>Try again</Button>}
      />
    );
  return <SavedThings me={me} all={read.saved} />;
}

const Waiting = () => (
  <p className="flex items-center gap-2 py-10 text-sm text-slate-500 dark:text-slate-400" role="status">
    <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Opening what you saved…
  </p>
);

function SavedThings({ me, all }: { me: string; all: Saved[] }) {
  const version = useSyncExternalStore(watchSaves, savesVersion, savesVersion);
  const saved = useMemo(
    () => all.filter((s) => isSavedAt(me, s.target)).slice(0, MOST),
    // Taken off here, it is gone from here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, me, version],
  );
  const targets = useMemo(() => all.slice(0, MOST).map((s) => s.target), [all]);
  const { eventOf, listOf, loading } = useTaggedItems(targets);
  const [only, setOnly] = useEntryState<string | null>("saved.only", null);

  const things = useMemo(
    () =>
      saved.flatMap((s) => {
        const event = eventOf(s.target);
        return event ? [{ ...s, event, type: taggableType(event, listOf(s.target)) }] : [];
      }),
    [saved, eventOf, listOf],
  );
  const types = useMemo(() => {
    const found = new Map<string, { key: string; plural: string; count: number }>();
    for (const { type } of things)
      found.set(type.key, { key: type.key, plural: type.plural, count: (found.get(type.key)?.count ?? 0) + 1 });
    return [...found.values()].sort((a, b) => b.count - a.count);
  }, [things]);
  const picked = types.some((t) => t.key === only) ? only : null;
  const shown = picked ? things.filter((t) => t.type.key === picked) : things;

  const none = useCallback(() => null, []);
  const rows = (these: { event: NostrEvent }[]) => (
    <AllResults
      hits={these.map(({ event }) => ({ event, author: null, rank: null }))}
      settled={!loading}
      scoreOf={none}
      query=""
    />
  );
  const own = shown.filter((t) => !t.open);
  const open = shown.filter((t) => t.open);
  const lost = loading ? 0 : saved.length - things.length;

  if (!saved.length)
    return (
      <EmptyState
        icon={Bookmark}
        title="Nothing saved yet"
        description="Press the bookmark under a post, an article, an event or a place, and you'll find it here."
      />
    );
  if (loading && !things.length) return <Waiting />;
  return (
    <>
      {types.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show">
          <TagFilterChip active={!picked} onClick={() => setOnly(null)} count={things.length} testId="saved-all">
            All
          </TagFilterChip>
          {types.map((t) => (
            <TagFilterChip
              key={t.key}
              active={picked === t.key}
              onClick={() => setOnly(t.key)}
              count={t.count}
              testId={`saved-type-${t.key}`}
            >
              {t.plural}
            </TagFilterChip>
          ))}
        </div>
      )}
      {own.length > 0 && rows(own)}
      {open.length > 0 && (
        <section className={cn(own.length > 0 && "mt-8")}>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Bookmarks anyone can see</h2>
          <p className="mb-3 mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Another app saved these publicly. Anything you save here is private.
          </p>
          {rows(open)}
        </section>
      )}
      {all.length > MOST && (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          These are the newest {MOST} of {all.length.toLocaleString("en-US")}.
        </p>
      )}
      {lost > 0 && (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          {lost === 1 ? "1 saved thing" : `${lost} saved things`} couldn&apos;t be found just now. Some may have been
          deleted.
        </p>
      )}
    </>
  );
}
