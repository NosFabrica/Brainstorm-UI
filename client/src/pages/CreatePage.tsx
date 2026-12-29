/**
 * Creating things to publish (/create): one page that opens on an empty post, and turns into an
 * article, a photo set, a video, audio, an event or a poll, its words kept, when asked to. Anything begun has a page of its own (/create/<id>), and all
 * of it, wherever it was begun, is listed at /create/drafts, beside what was published
 * (/create/published). What is written stays with its writer until they press Publish.
 */
import { useCallback, useState } from "react";
import { PenLine, Plus } from "lucide-react";
import { Link, useLocation } from "wouter";
import { logout } from "@/accounts/login-flow";
import { AppHeader } from "@/components/AppHeader";
import { TabRow } from "@/components/settings/TabRow";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useAllDrafts } from "@/components/write/allDrafts";
import { DraftRows } from "@/components/write/DraftRows";
import { PublishedRows } from "@/components/write/PublishedRows";
import { SyncBar } from "@/components/write/SyncMark";
import { WriteArticle } from "@/components/write/WriteArticle";
import { WriteMade } from "@/components/write/WriteMade";
import { WritePost } from "@/components/write/WritePost";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { newArticle } from "@/lib/articles/article";
import { dropArticle, newArticleId, syncRow, useArticleDrafts } from "@/lib/articles/drafts";
import { myZone, newMaking } from "@/lib/making";
import { pageWidth } from "@/lib/pageWidth";
import { dropPostDraft, postHasAny, usePostDrafts, type PostDraft } from "@/lib/postDrafts";
import type { PostAs } from "@/lib/postFiles";
import {
  articleAsText,
  isOnlyWords,
  isPostKind,
  kindOf,
  pieceOf,
  postAsStory,
  textAsStory,
  wordsIn,
  wordsMade,
  type Piece,
  type PieceKind,
} from "@/lib/turnInto";
import { cn } from "@/lib/utils";
import { useDraftSync } from "@/services/draftSync";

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

/** The addresses that list what there is, rather than open one of them. */
const TABS = [
  { key: "drafts", label: "Drafts" },
  { key: "published", label: "Published" },
] as const;

const newPost = (part: Partial<PostDraft> = {}): PostDraft => ({
  id: newArticleId(),
  text: "",
  people: [],
  at: Date.now(),
  ...part,
});
const asOf = (kind: PostAs) => (kind === "post" ? {} : { as: kind });
const begin = (kind: PieceKind): Piece =>
  kind === "article"
    ? { kind, draft: newArticle(newArticleId()) }
    : pieceOf(newPost(isPostKind(kind) ? asOf(kind) : { makes: newMaking(kind, myZone()) }));
const isBlank = (piece: Piece) => !(piece.kind === "article" ? articleAsText(piece.draft) : postHasAny(piece.draft));
/** As it is called where it is still among the drafts. */
const CALLED: Record<PieceKind, string> = {
  post: "post",
  article: "article",
  photos: "photo set",
  video: "video",
  audio: "audio",
  event: "event",
  poll: "poll",
};

/** The same words, begun as something else. What can't go with them stays with the first. */
function turned(piece: Piece, to: PieceKind): Piece {
  if (!isPostKind(to) && to !== "article") return pieceOf(newPost(wordsMade(to, piece, myZone())));
  const { title, text } = wordsIn(piece);
  if (to === "article") {
    // A post's lines are kept as lines.
    const body = piece.kind === "post" ? postAsStory(piece.draft) : textAsStory([text]);
    return { kind: to, draft: { ...newArticle(newArticleId()), title, body } };
  }
  // A photo set and a video have a title of their own.
  const titled = (to === "photos" || to === "video") && piece.kind !== "post" && !!title;
  const all = piece.kind === "post" || titled ? text : [title, text].filter(Boolean).join("\n\n");
  return pieceOf(newPost({ ...asOf(to), text: all, ...(titled && { title }) }));
}

export default function CreatePage() {
  const user = useActiveAccountDisplay();
  const [path, navigate] = useLocation();
  const me = user?.pubkey;
  const posts = usePostDrafts(me);
  const articles = useArticleDrafts(me);
  const drafts = useAllDrafts(me);
  const sync = useDraftSync(me);
  const at = decodeURIComponent(path.split("/")[2] ?? "");
  const [open, setOpen] = useState<Open | null>(null);
  // Beside whatever is being written: it stays as a post becomes an article.
  const [helped, setHelped] = useState(false);

  // Written in, what it was turned from has done its part: let go of where nothing goes with it.
  const kept = useCallback(() => {
    if (!open?.from || !me) return;
    const { from } = open;
    if (isOnlyWords(from)) (from.kind === "article" ? dropArticle : dropPostDraft)(me, from.draft.id);
    setOpen({ ...open, from: undefined });
  }, [open, me]);

  if (!user || !me) return null;
  const listed = at === "drafts" || at === "published";

  const isOpen = open && open.me === me && !listed && (open.at === at || open.piece.draft.id === at);
  if (!isOpen && (!at || at === "article")) {
    setOpen({ me, at, piece: begin(at ? "article" : "post") });
    return null;
  }
  if (helped && listed) {
    setHelped(false);
    return null;
  }
  // Left for the list, the next one opened from there is a new one.
  if (open && listed) {
    setOpen(null);
    return null;
  }
  const post = posts.find((d) => d.id === at);
  const article = articles.find((d) => d.id === at);
  const found: Piece | null = post ? pieceOf(post) : article ? { kind: "article", draft: article } : null;
  const piece = isOpen ? open.piece : found;

  if (piece) {
    const pick = (to: PieceKind, now: Piece) => {
      // Looked at and not written in: it is what it was that is turned, or gone back to.
      const from = (isOpen && open.from) || now;
      if (isBlank(from)) return setOpen({ me, at, piece: begin(to) });
      if (kindOf(from) === to) return setOpen({ me, at, piece: from });
      // One post is any of them but an article.
      if (from.kind === "post" && isPostKind(to) && !from.draft.then?.length)
        return setOpen({
          me,
          at,
          piece: { kind: "post", draft: { ...from.draft, as: to === "post" ? undefined : to } },
        });
      setOpen({
        me,
        at,
        piece: turned(from, to),
        from,
        note: isOnlyWords(from) ? undefined : `Your ${CALLED[kindOf(from)]} is still in your drafts, as it was.`,
      });
    };
    const kinds = { drafts: drafts.length, note: isOpen ? open.note : undefined };
    const key = `${me}:${piece.draft.id}`;
    const shared = { sync, kinds, helped, onHelp: setHelped };
    const named = (id: string) => {
      kept();
      if (at !== id) navigate(`/create/${encodeURIComponent(id)}`, { replace: true });
    };
    if (piece.kind === "made")
      return (
        <WriteMade
          key={key}
          me={user}
          start={piece.draft}
          {...shared}
          onPick={(to, draft) => pick(to, { kind: "made", draft })}
          onKept={named}
        />
      );
    return piece.kind === "post" ? (
      <WritePost
        key={key}
        me={user}
        start={piece.draft}
        {...shared}
        onPick={(to, draft) => pick(to, { kind: "post", draft })}
        onKept={named}
      />
    ) : (
      <WriteArticle
        key={key}
        me={me}
        author={user.displayName || "You"}
        start={piece.draft}
        {...shared}
        onPick={(to, draft) => pick(to, { kind: "article", draft })}
        onKept={kept}
      />
    );
  }

  const published = at === "published";
  // On a device that never met the others' drafts, they may be on their way.
  const looking = sync.state === "syncing" && !drafts.length && !syncRow(me).met;
  return (
    <div className="flex min-h-page flex-col bg-white dark:bg-slate-950">
      <AppHeader user={user} onLogout={() => logout()} />
      <main className={cn(pageWidth("standard"), "flex-1 pb-28 pt-6 sm:pt-8 lg:pb-8")}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            {published ? "Published" : "Your drafts"}
          </h1>
          <Button asChild>
            <Link href="/create">
              <Plus className="mr-1.5 h-4 w-4" aria-hidden /> Create
            </Link>
          </Button>
        </div>
        <div className="mb-5">
          <TabRow
            tabs={TABS}
            active={published ? "published" : "drafts"}
            onPick={(tab) => navigate(`/create/${tab}`)}
            label="What you've written"
            tabTestId="create-tab-"
          />
        </div>
        {!listed && !looking && (
          <p role="status" className="mb-4 text-sm text-slate-600 dark:text-slate-300">
            That draft isn't in this browser.
          </p>
        )}
        {published ? (
          <PublishedRows me={me} />
        ) : (
          <>
            {(!drafts.length || drafts.some((d) => d.from === "create")) && <SyncBar me={me} sync={sync} />}
            {looking ? (
              <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
                Looking for your drafts on your other devices…
              </p>
            ) : drafts.length ? (
              <DraftRows me={me} drafts={drafts} />
            ) : (
              <EmptyState
                icon={PenLine}
                title="No drafts yet"
                description="What you write is kept here until you publish it."
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
