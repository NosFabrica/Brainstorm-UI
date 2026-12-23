/**
 * Whether what is being written is on the writer's other devices (services/articleSync), and what to do
 * where it isn't: a mark beside "Saved" on the writing page, and the same words over the list of drafts.
 */
import { CloudOff, CloudUpload, MonitorSmartphone, RefreshCw, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ArticleDraft } from "@/lib/articles/article";
import { syncRow } from "@/lib/articles/drafts";
import { wordsOf } from "@/lib/articles/sync";
import { asksOutside, syncArticles, type ArticleSync } from "@/services/articleSync";

type Shown = "off" | "unable" | "syncing" | "synced" | "behind" | "waiting" | "long";

const ICONS: Record<Shown, LucideIcon> = {
  off: CloudOff,
  unable: CloudOff,
  syncing: RefreshCw,
  synced: MonitorSmartphone,
  behind: CloudUpload,
  waiting: TriangleAlert,
  long: TriangleAlert,
};

const TITLES: Record<Shown, string> = {
  off: "Only in this browser",
  unable: "Only in this browser",
  syncing: "Syncing…",
  synced: "On all your devices",
  behind: "Not synced yet",
  waiting: "Not synced yet",
  long: "Too long to sync",
};

function wordsFor(shown: Shown): string {
  const outside = asksOutside();
  switch (shown) {
    case "off":
      return `Keep your drafts on every device you sign in on. They're locked, so only you can read them. ${
        outside ? "Your signer may ask you to approve it a few times." : "You'll unlock your key first."
      }`;
    case "unable":
      return "Your signer can't lock drafts for you, so they stay here.";
    case "syncing":
      return "Checking your other devices for changes.";
    case "synced":
      return "It's locked, so only you can read it. Relays can tell that you have a draft and when it last changed, not what it says.";
    case "behind":
      return `It's saved here, and goes to your other devices when you ${outside ? "leave this page" : "pause"}.`;
    case "waiting":
      return "It's saved here. Your relays or your signer didn't answer, so your other devices don't have the latest yet.";
    case "long":
      return "It's saved here. A draft this long, about 10,000 words, stays on the device it's written on.";
  }
}

function SyncNote({ me, shown }: { me: string; shown: Shown }) {
  const press = shown === "off" ? "Sync my drafts" : shown === "waiting" ? "Try again" : null;
  return (
    <>
      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{TITLES[shown]}</p>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{wordsFor(shown)}</p>
      {press && (
        <Button size="sm" className="mt-3" onClick={() => void syncArticles(me, { asked: true })}>
          {press}
        </Button>
      )}
    </>
  );
}

/** For the article on screen, as it was last kept. */
export function SyncMark({ me, draft, sync }: { me: string; draft: ArticleDraft; sync: ArticleSync }) {
  const there = syncRow(me).drafts[draft.id]?.words === wordsOf(draft);
  const shown: Shown = sync.long.includes(draft.id)
    ? "long"
    : sync.state !== "synced"
      ? sync.state
      : there
        ? "synced"
        : "behind";
  const Icon = ICONS[shown];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={TITLES[shown]}
          title={TITLES[shown]}
          className="shrink-0 text-slate-500 dark:text-slate-400"
        >
          <Icon className="h-4 w-4" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] rounded-xl">
        <SyncNote me={me} shown={shown} />
      </PopoverContent>
    </Popover>
  );
}

/** Over the list of drafts, where there is something to do about it. */
export function SyncBar({ me, sync }: { me: string; sync: ArticleSync }) {
  if (sync.state !== "off" && sync.state !== "waiting") return null;
  return (
    <div className="mb-4 rounded-xl border border-border bg-muted/40 p-4" data-testid="drafts-sync">
      <SyncNote me={me} shown={sync.state} />
    </div>
  );
}
