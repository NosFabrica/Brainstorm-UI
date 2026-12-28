/**
 * Creating things to publish (/create): one page that opens on an empty post, and turns into an
 * article, its words kept, when asked to. Anything begun has a page of its own (/create/<id>), and all
 * of it is listed at /create/drafts. What is written stays with its writer until they press Publish.
 */
import { useCallback, useState } from "react";
import { FileText, MessageSquare, PenLine, Plus, Trash2 } from "lucide-react";
import { Link, useLocation } from "wouter";
import { logout } from "@/accounts/login-flow";
import { AppHeader } from "@/components/AppHeader";
import { BusyConfirmDialog } from "@/components/BusyConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SyncBar } from "@/components/write/SyncMark";
import { WriteArticle } from "@/components/write/WriteArticle";
import { WritePost } from "@/components/write/WritePost";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { newArticle, wordCount } from "@/lib/articles/article";
import { dropArticle, newArticleId, syncRow, useArticleDrafts } from "@/lib/articles/drafts";
import { pageWidth } from "@/lib/pageWidth";
import { dropPostDraft, usePostDrafts, type PostDraft } from "@/lib/postDrafts";
import { textsOf } from "@/lib/postTemplate";
import { articleAsText, isOnlyWords, postAsStory, type Piece, type PieceKind } from "@/lib/turnInto";
import { cn } from "@/lib/utils";
import { useArticleSync } from "@/services/articleSync";

/** What is open to be written, and where it was opened. */
interface Open {
  me: string;
  /** The end of the page's address as it was opened: its own comes with its first words. */
  at: string;
  piece: Piece;
  /** What it was turned from, with nothing written in it since. */
  from?: Piece;
  note?: string;
}

const newPost = (text = ""): PostDraft => ({ id: newArticleId(), text, people: [], at: Date.now() });
const begin = (kind: PieceKind): Piece =>
  kind === "post" ? { kind, draft: newPost() } : { kind, draft: newArticle(newArticleId()) };
const wordsIn = (piece: Piece) =>
  piece.kind === "post" ? textsOf(piece.draft).join("").trim() : articleAsText(piece.draft);

function turned(piece: Piece): Piece {
  return piece.kind === "post"
    ? { kind: "article", draft: { ...newArticle(newArticleId()), body: postAsStory(piece.draft) } }
    : { kind: "post", draft: newPost(articleAsText(piece.draft)) };
}

export default function CreatePage() {
  const user = useActiveAccountDisplay();
  const [path, navigate] = useLocation();
  const me = user?.pubkey;
  const posts = usePostDrafts(me);
  const articles = useArticleDrafts(me);
  const sync = useArticleSync(me);
  const at = decodeURIComponent(path.split("/")[2] ?? "");
  const [open, setOpen] = useState<Open | null>(null);

  // Written in, what it was turned from has done its part: let go of where nothing goes with it.
  const kept = useCallback(() => {
    if (!open?.from || !me) return;
    const { from } = open;
    if (isOnlyWords(from)) (from.kind === "post" ? dropPostDraft : dropArticle)(me, from.draft.id);
    setOpen({ ...open, from: undefined });
  }, [open, me]);

  if (!user || !me) return null;
  const drafts: Piece[] = [
    ...posts.map((draft) => ({ kind: "post" as const, draft })),
    ...articles.filter((d) => !d.untouched).map((draft) => ({ kind: "article" as const, draft })),
  ].sort((a, b) => b.draft.at - a.draft.at);

  const isOpen = open && open.me === me && at !== "drafts" && (open.at === at || open.piece.draft.id === at);
  if (!isOpen && (!at || at === "article")) {
    setOpen({ me, at, piece: begin(at ? "article" : "post") });
    return null;
  }
  // Left for the list, the next one opened from there is a new one.
  if (open && at === "drafts") {
    setOpen(null);
    return null;
  }
  const post = posts.find((d) => d.id === at);
  const article = articles.find((d) => d.id === at);
  const found: Piece | null = post
    ? { kind: "post", draft: post }
    : article
      ? { kind: "article", draft: article }
      : null;
  const piece = isOpen ? open.piece : found;

  if (piece) {
    const pick = (now: Piece) => {
      const from = isOpen ? open.from : undefined;
      // Looked at and not written in: back to what it was.
      if (from) return setOpen({ me, at, piece: from });
      if (!wordsIn(now)) return setOpen({ me, at, piece: begin(now.kind === "post" ? "article" : "post") });
      setOpen({
        me,
        at,
        piece: turned(now),
        from: now,
        note: isOnlyWords(now) ? undefined : `Your ${now.kind} is still in your drafts, as it was.`,
      });
    };
    const kinds = { drafts: drafts.length, note: isOpen ? open.note : undefined };
    const key = `${me}:${piece.draft.id}`;
    return piece.kind === "post" ? (
      <WritePost
        key={key}
        me={user}
        start={piece.draft}
        kinds={kinds}
        onPick={(draft) => pick({ kind: "post", draft })}
        onKept={(id) => {
          kept();
          if (at !== id) navigate(`/create/${encodeURIComponent(id)}`, { replace: true });
        }}
      />
    ) : (
      <WriteArticle
        key={key}
        me={me}
        author={user.displayName || "You"}
        start={piece.draft}
        sync={sync}
        kinds={kinds}
        onPick={(draft) => pick({ kind: "article", draft })}
        onKept={kept}
      />
    );
  }

  // On a device that never met the others' drafts, they may be on their way.
  const looking = sync.state === "syncing" && !drafts.length && !syncRow(me).met;
  return (
    <div className="flex min-h-page flex-col bg-white dark:bg-slate-950">
      <AppHeader user={user} onLogout={() => logout()} />
      <main className={cn(pageWidth("standard"), "flex-1 py-6 sm:py-8")}>
        <div className="mb-5 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Your drafts</h1>
          <Button asChild>
            <Link href="/create">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Create
            </Link>
          </Button>
        </div>
        {at !== "drafts" && !looking && (
          <p role="status" className="mb-4 text-sm text-slate-600 dark:text-slate-300">
            That draft isn't in this browser.
          </p>
        )}
        {(!drafts.length || drafts.some((d) => d.kind === "article")) && <SyncBar me={me} sync={sync} />}
        {looking ? (
          <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
            Looking for your drafts on your other devices…
          </p>
        ) : drafts.length ? (
          <DraftList me={me} drafts={drafts} />
        ) : (
          <EmptyState
            icon={PenLine}
            title="No drafts yet"
            description="What you write is kept here until you publish it."
          />
        )}
      </main>
    </div>
  );
}

const nameOf = ({ kind, draft }: Piece): string =>
  kind === "article"
    ? draft.title.trim() || "Untitled"
    : (textsOf(draft)
        .find((text) => text.trim())
        ?.trim()
        .split("\n")[0] ?? "Untitled");

function whatIs({ kind, draft }: Piece): string {
  if (kind === "post") return draft.then?.length ? `Thread of ${draft.then.length + 1}` : "Post";
  const what = draft.copy ? "From your other device" : draft.published ? "Changes to a published article" : "Article";
  return `${what} · ${wordCount(draft.body)} words`;
}

function DraftList({ me, drafts }: { me: string; drafts: Piece[] }) {
  const [going, setGoing] = useState<Piece | null>(null);
  const lost = (piece: Piece): string => {
    if (piece.kind === "post" && piece.draft.sent?.out.length)
      return "The posts already published stay up. You can't get the rest back.";
    if (piece.kind === "article" && piece.draft.published)
      return "This deletes your unpublished changes. The published article isn't affected.";
    if (piece.kind === "article" && syncRow(me).drafts[piece.draft.id])
      return "This deletes it from all your devices, and you can't get it back.";
    return "It's only saved in this browser, so you can't get it back.";
  };
  return (
    <>
      <ul className="space-y-3">
        {drafts.map((piece) => {
          const Icon = piece.kind === "post" ? MessageSquare : FileText;
          return (
            <li key={piece.draft.id}>
              <Card className="flex items-center gap-2 p-2 pl-4">
                <Link
                  href={`/create/${encodeURIComponent(piece.draft.id)}`}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50"
                >
                  <Icon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-slate-900 dark:text-slate-100">
                      {nameOf(piece)}
                    </span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {whatIs(piece)} ·{" "}
                      {new Date(piece.draft.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </span>
                  </span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Discard ${nameOf(piece)}`}
                  onClick={() => setGoing(piece)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              </Card>
            </li>
          );
        })}
      </ul>
      {drafts.some((d) => d.kind === "post") && (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          {drafts.some((d) => d.kind === "article") && "Only articles go to your other devices. "}
          Posts stay in this browser until you publish them.
        </p>
      )}
      <BusyConfirmDialog
        open={!!going}
        onOpenChange={(is) => !is && setGoing(null)}
        title={`Discard "${going ? nameOf(going) : ""}"?`}
        description={going ? lost(going) : ""}
        confirmLabel="Discard"
        destructive
        onConfirm={async () => {
          if (going) (going.kind === "post" ? dropPostDraft : dropArticle)(me, going.draft.id);
          setGoing(null);
        }}
      />
    </>
  );
}
