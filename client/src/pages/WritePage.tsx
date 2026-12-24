/**
 * Writing articles (/write). With articles begun, they are listed; an article's own page (/write/<id>)
 * is where it is written, in place and as it will be read: title, subtitle and story, with the
 * formatting along the top. It is kept in this browser as it is typed (lib/articles/drafts), and
 * locked to its writer on their other devices (services/articleSync); nobody else reads it until they
 * press Publish.
 *
 * The Brainstorm Assistant is beside it for whoever asks for it (hooks/useAssistantPage `beside`):
 * what it suggests comes in through the draft as it is kept, and is drawn over the writer's words.
 *
 * One screen tall, as Messages is, and on a phone held to what shows above the keyboard, so the
 * formatting stands just over it.
 */
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { UpLink } from "@/components/UpLink";
import { ArrowLeft, FileText, PenLine, Plus, Trash2 } from "lucide-react";
import { Link, useLocation } from "wouter";
import { logout } from "@/accounts/login-flow";
import { AppHeader } from "@/components/AppHeader";
import { BusyConfirmDialog } from "@/components/BusyConfirmDialog";
import { Button } from "@/components/ui/button";
import { BrainLogo } from "@/components/BrainLogo";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { CoverPhoto } from "@/components/write/CoverPhoto";
import { PublishArticle } from "@/components/write/PublishArticle";
import { SyncBar, SyncMark } from "@/components/write/SyncMark";
import { FEATURES } from "@/config/featureFlags";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useAssistant, useOnScreen } from "@/hooks/useAssistant";
import { useAssistantPage } from "@/hooks/useAssistantPage";
import { useEditingText } from "@/hooks/useEditingText";
import { useKeyboardViewport } from "@/hooks/useKeyboardViewport";
import {
  applyChange,
  hasWords,
  newArticle,
  wordCount,
  type ArticleDraft,
  type HeadChange,
  type StoryChange,
} from "@/lib/articles/article";
import {
  articleDraft,
  articleDrafts,
  dropArticle,
  keepArticle,
  newArticleId,
  syncRow,
  useArticleDrafts,
} from "@/lib/articles/drafts";
import { sizesOf } from "@/lib/articles/photos";
import { lazyWithReload } from "@/lib/lazyWithReload";
import { pageWidth } from "@/lib/pageWidth";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";
import { beforeMeeting, sendOnLeaving, useArticleSync, type ArticleSync } from "@/services/articleSync";
import { publishArticle } from "@/services/notes";
import { makePhoto, sendPhoto } from "@/services/photos";

const StoryEditor = lazyWithReload(() => import("@/components/write/StoryEditor"));

/** How long after the last key it is kept: every key of a long article would be written out whole. */
const KEEP_AFTER_MS = 400;

export default function WritePage() {
  const user = useActiveAccountDisplay();
  const [path] = useLocation();
  const me = user?.pubkey;
  const drafts = useArticleDrafts(me).filter((d) => !d.untouched);
  const sync = useArticleSync(me);
  // Which is written is settled as the page is come to: the first words typed make a draft of it.
  const at = decodeURIComponent(path.split("/")[2] ?? "");
  const [begun, setBegun] = useState<ArticleDraft | null>(null);
  if (!user || !me) return null;
  // On a device that never met the others' drafts, they may be on their way.
  const looking = sync.state === "syncing" && !drafts.length && !syncRow(me).met;
  const fresh = at === "new" || (!at && !drafts.length && !looking);
  if (begun && (fresh || begun.id === at))
    return <Writing key={begun.id} me={me} author={user.displayName || "You"} start={begun} sync={sync} />;
  if (fresh) {
    setBegun(newArticle(newArticleId()));
    return null;
  }
  const found = at ? articleDraft(me, at) : undefined;
  if (found)
    return <Writing key={`${me}:${found.id}`} me={me} author={user.displayName || "You"} start={found} sync={sync} />;
  return (
    <div className="flex min-h-page flex-col bg-white dark:bg-slate-950">
      <AppHeader user={user} onLogout={() => logout()} />
      <main className={cn(pageWidth("standard"), "flex-1 py-6 sm:py-8")}>
        <div className="mb-5 flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Your drafts</h1>
          <Button asChild>
            <Link href="/write/new" onClick={() => setBegun(null)}>
              <Plus className="mr-1.5 h-4 w-4" aria-hidden /> New article
            </Link>
          </Button>
        </div>
        {at && !looking && (
          <p role="status" className="mb-4 text-sm text-slate-600 dark:text-slate-300">
            That draft isn't in this browser.
          </p>
        )}
        <SyncBar me={me} sync={sync} />
        {looking ? (
          <p role="status" className="py-10 text-center text-sm text-slate-600 dark:text-slate-300">
            Looking for your drafts on your other devices…
          </p>
        ) : drafts.length ? (
          <DraftList me={me} drafts={drafts} />
        ) : (
          <EmptyState
            icon={PenLine}
            title="Nothing begun"
            description="What you write is kept here until you publish it."
          />
        )}
      </main>
    </div>
  );
}

function DraftList({ me, drafts }: { me: string; drafts: ArticleDraft[] }) {
  const [going, setGoing] = useState<ArticleDraft | null>(null);
  const nameOf = (d: ArticleDraft) => d.title.trim() || "Untitled";
  return (
    <>
      <ul className="space-y-3">
        {drafts.map((d) => (
          <li key={d.id}>
            <Card className="flex items-center gap-2 p-2 pl-4">
              <Link
                href={`/write/${encodeURIComponent(d.id)}`}
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50"
              >
                <FileText className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-slate-900 dark:text-slate-100">{nameOf(d)}</span>
                  <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                    {d.copy ? "From your other device" : d.published ? "Changes to a published article" : "Draft"} ·{" "}
                    {wordCount(d.body)} words ·{" "}
                    {new Date(d.at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </span>
                </span>
              </Link>
              <Button variant="ghost" size="icon" aria-label={`Discard ${nameOf(d)}`} onClick={() => setGoing(d)}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </Card>
          </li>
        ))}
      </ul>
      <BusyConfirmDialog
        open={!!going}
        onOpenChange={(open) => !open && setGoing(null)}
        title={`Discard "${going ? nameOf(going) : ""}"?`}
        description={
          going?.published
            ? "Your changes go. The published article stays as it is."
            : going && syncRow(me).drafts[going.id]
              ? "It goes from all your devices, and can't be brought back."
              : "It is only in this browser, so it can't be brought back."
        }
        confirmLabel="Discard"
        destructive
        onConfirm={async () => {
          if (going) dropArticle(me, going.id);
          setGoing(null);
        }}
      />
    </>
  );
}

/** A line that grows with what is typed in it. Enter goes on to what is under it. */
function Line({
  label,
  value,
  onChange,
  onNext,
  className,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onNext: () => void;
  className: string;
  autoFocus?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const fit = useCallback(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, []);
  useLayoutEffect(fit, [fit, value]);
  useEffect(() => {
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [fit]);
  return (
    <textarea
      ref={field}
      rows={1}
      autoFocus={autoFocus}
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n+/g, " "))}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onNext();
      }}
      className={cn(
        "block w-full resize-none overflow-hidden bg-transparent outline-none placeholder:text-slate-400 dark:placeholder:text-slate-500",
        className,
      )}
    />
  );
}

const canPublish = (d: ArticleDraft) => !!d.title.trim() && !!d.body.trim();

/** Other titles, or subtitles, to pick from: under the one there is, which stays until one is picked. */
function Offered({
  part,
  texts,
  onPick,
}: {
  part: HeadChange["part"];
  texts: string[];
  onPick: (text?: string) => void;
}) {
  if (!texts.length) return null;
  return (
    <div
      role="group"
      aria-label={`Other ${part}s from Brainstorm`}
      className="mt-3 rounded-xl p-2"
      style={{ background: "rgb(16 185 129 / 0.12)" }}
      data-offered
    >
      {texts.map((text) => (
        <button
          key={text}
          type="button"
          onClick={() => onPick(text)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left font-semibold text-slate-900 hover:bg-white/60 dark:text-slate-100 dark:hover:bg-white/10"
        >
          <span className="min-w-0 break-words">{text}</span>
          <span className="shrink-0 text-sm text-emerald-700 dark:text-emerald-400">Use this</span>
        </button>
      ))}
      <Button variant="ghost" size="sm" onClick={() => onPick()}>
        {`Keep my ${part}`}
      </Button>
    </div>
  );
}

function Writing({ me, author, start, sync }: { me: string; author: string; start: ArticleDraft; sync: ArticleSync }) {
  const [, navigate] = useLocation();
  const assistant = useAssistant();
  const [draft, setDraft] = useState(start);
  const [kept, setKept] = useState<"empty" | "saving" | "saved" | "not">(hasWords(start) ? "saved" : "empty");
  // Come to from the chat's card to be read over and published.
  const [publishing, setPublishing] = useState(
    () => new URLSearchParams(window.location.search).has("publish") && canPublish(start),
  );
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const editing = useEditingText();
  useKeyboardViewport(editing && !publishing, page);

  // The last words typed that aren't kept yet, and the wait to keep them.
  const waiting = useRef<{ draft: ArticleDraft; timer: ReturnType<typeof setTimeout> } | null>(null);
  const keep = useCallback(() => {
    if (!waiting.current) return;
    clearTimeout(waiting.current.timer);
    const { draft: last } = waiting.current;
    waiting.current = null;
    setKept(!keepArticle(me, last) ? "not" : hasWords(last) ? "saved" : "empty");
  }, [me]);
  // What another device wrote is met with every word typed here.
  useEffect(() => beforeMeeting(keep), [keep]);
  const latest = useRef(start);
  /** A page reloaded finds it by its address. */
  const addressed = useCallback(
    (id: string) => {
      const address = `/write/${encodeURIComponent(id)}`;
      if (window.location.pathname !== address) navigate(address, { replace: true });
    },
    [navigate],
  );
  const write = useCallback(
    (part: Partial<ArticleDraft>) => {
      const next = { ...latest.current, ...part, untouched: undefined };
      latest.current = next;
      setDraft(next);
      setKept("saving");
      if (waiting.current) clearTimeout(waiting.current.timer);
      waiting.current = { draft: next, timer: setTimeout(keep, KEEP_AFTER_MS) };
      addressed(next.id);
    },
    [keep, addressed],
  );
  // Left, closed or put away on a phone before the wait was up.
  useEffect(() => {
    window.addEventListener("pagehide", keep);
    document.addEventListener("visibilitychange", keep);
    return () => {
      window.removeEventListener("pagehide", keep);
      document.removeEventListener("visibilitychange", keep);
      keep();
      sendOnLeaving(me);
    };
  }, [keep, me]);

  // Photos: sent as they are added, their sizes kept beside the story.
  const [sending, setSending] = useState(0);
  const sizes = useMemo(() => sizesOf(draft.photos), [draft.photos]);
  const photos = useMemo(
    () =>
      FEATURES.photos
        ? {
            title: draft.title.trim(),
            onSending: setSending,
            sizeOf: (url: string) => sizesOf(latest.current.photos).get(url),
            send: async (file: File) => {
              const { url, tag } = await sendPhoto(await makePhoto(file));
              write({ photos: [...(latest.current.photos ?? []), tag] });
              return url;
            },
          }
        : undefined,
    [draft.title, write],
  );

  const words = wordCount(draft.body);
  const ready = canPublish(draft);
  const story = () => page.current?.querySelector<HTMLElement>('[aria-label="Your story"]')?.focus();
  const settle = (change: StoryChange, kept: boolean) => {
    const now = latest.current;
    const changed = kept ? applyChange(now, change) : now;
    write({ ...(changed ?? now), changes: now.changes?.filter((c) => c.id !== change.id) });
    // At once: what the chat suggests next is put beside what is kept.
    keep();
  };
  /** One of the titles or subtitles offered taken, or none of them. */
  const pick = (part: HeadChange["part"], text?: string) => {
    write({
      ...(text !== undefined && { [part]: text }),
      changes: latest.current.changes?.filter((c) => c.part !== part),
    });
    keep();
  };
  const offered = (part: HeadChange["part"]) =>
    (draft.changes ?? []).filter((c): c is HeadChange => c.part === part).map((c) => c.text);

  // What else wrote it while it is open: the chat, beside it, or another tab. Words typed and not kept
  // yet are the newer ones; what was suggested meanwhile joins them.
  const stored = useArticleDrafts(me).find((d) => d.id === start.id);
  useEffect(() => {
    if (!stored) return;
    const now = latest.current;
    const same = (keys: (keyof ArticleDraft)[]) =>
      keys.every((key) => JSON.stringify(stored[key] ?? null) === JSON.stringify(now[key] ?? null));
    const typing = !!waiting.current && hasWords(now);
    if (typing ? same(["changes"]) : same(["title", "subtitle", "body", "topics", "changes", "cover", "photos"]))
      return;
    const next = typing ? { ...now, changes: stored.changes } : stored;
    latest.current = next;
    if (waiting.current) waiting.current.draft = next;
    setDraft(next);
    if (!typing) setKept("saved");
    addressed(next.id);
  }, [stored, addressed]);

  // The assistant's room beside it.
  const [helped, setHelped] = useState(false);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const room = useAssistantPage();
  const beside = useMemo(
    () => ({
      element: panel,
      open: () => setHelped(true),
      close: () => setHelped(false),
      show: () => {
        // Over the article rather than beside it, it is put away to see it.
        if (!window.matchMedia("(min-width: 1024px)").matches) setHelped(false);
        const find = () => page.current?.querySelector("[data-offered], .story-new, .story-old");
        requestAnimationFrame(() => find()?.scrollIntoView({ block: "center" }));
      },
    }),
    [panel],
  );
  useEffect(() => room?.beside(beside), [room, beside]);
  useEffect(() => () => room?.beside(null), [room]);
  const begun = hasWords(draft);
  useOnScreen(
    useMemo(
      () => ({ kind: "article", id: draft.id, title: draft.title.trim(), begun }),
      [draft.id, draft.title, begun],
    ),
  );

  return (
    <div
      ref={page}
      className={cn(
        "relative flex flex-col bg-background text-foreground",
        // As pages/AssistantPage has it: the phone's tab bar steps aside while a field has focus.
        editing
          ? "mb-[calc(-1*var(--bs-chrome-tabbar,0px))] h-[calc(100dvh-var(--bs-bottom-chrome,0px)+var(--bs-chrome-tabbar,0px))]"
          : "h-[calc(100dvh-var(--bs-bottom-chrome,0px))]",
      )}
      data-testid="page-write"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-2 sm:px-4">
        <Button variant="ghost" size="icon" asChild>
          <UpLink
            // With nothing begun, the drafts are only this page again.
            href={hasWords(draft) || articleDrafts(me).length ? "/write" : "/dashboard"}
            onClick={keep}
            aria-label="Back"
            title="Back"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden />
          </UpLink>
        </Button>
        <p role="status" className="min-w-0 truncate text-sm text-slate-500 dark:text-slate-400">
          {sending > 0 ? (
            sending === 1 ? (
              "Adding your photo…"
            ) : (
              `Adding ${sending} photos…`
            )
          ) : kept === "not" ? (
            <span className="text-red-600 dark:text-red-400">Not saved: this browser is out of room</span>
          ) : kept === "empty" ? (
            "New article"
          ) : kept === "saving" ? (
            "Saving…"
          ) : (
            <>
              Saved<span className="hidden sm:inline"> · only you can see this</span> · {words}{" "}
              {words === 1 ? "word" : "words"}
            </>
          )}
        </p>
        {stored && !stored.untouched && <SyncMark me={me} draft={stored} sync={sync} />}
        <span className="flex-1" />
        {assistant && (
          <Button
            size="sm"
            variant="outline"
            aria-expanded={helped}
            onClick={() => (helped ? setHelped(false) : assistant.open())}
            className="gap-1.5"
            data-testid="write-help"
          >
            <span aria-hidden className="flex">
              <BrainLogo size={16} />
            </span>
            Help
          </Button>
        )}
        <Button size="sm" disabled={!ready || sending > 0} onClick={() => (keep(), setPublishing(true))}>
          Publish
        </Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col" onBlur={keep}>
          {/* On a phone it comes with the keyboard, and the story has the room until then. */}
          <div
            ref={setBar}
            className={cn(
              "order-last shrink-0 border-t border-border md:order-none md:block md:border-b md:border-t-0",
              !editing && "hidden",
            )}
          />
          <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="mx-auto w-full max-w-[46rem] px-4 pb-24 pt-8 md:px-14 md:pt-12">
              <h1 className="sr-only">Write an article</h1>
              {FEATURES.photos && (
                <CoverPhoto
                  cover={draft.cover}
                  size={draft.cover && sizes.get(draft.cover.url)}
                  title={draft.title.trim()}
                  onChange={(cover, sent) =>
                    write({ cover, ...(sent && { photos: [...(latest.current.photos ?? []), sent.tag] }) })
                  }
                />
              )}
              <Line
                label="Title"
                value={draft.title}
                autoFocus={!hasWords(start)}
                onChange={(title) => write({ title })}
                onNext={() => page.current?.querySelector<HTMLElement>('[aria-label="Subtitle"]')?.focus()}
                className="text-3xl font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100 sm:text-4xl"
              />
              <Offered part="title" texts={offered("title")} onPick={(text) => pick("title", text)} />
              <Line
                label="Subtitle"
                value={draft.subtitle}
                onChange={(subtitle) => write({ subtitle })}
                onNext={story}
                className="mt-3 text-lg leading-snug text-slate-600 dark:text-slate-300 sm:text-xl"
              />
              <Offered part="subtitle" texts={offered("subtitle")} onPick={(text) => pick("subtitle", text)} />
              <hr className="my-6 border-border" />
              <Suspense fallback={<div className="min-h-56" />}>
                <StoryEditor
                  story={draft.body}
                  changes={(draft.changes ?? []).filter((c): c is StoryChange => c.part === "story")}
                  focus={false}
                  bar={bar}
                  onChange={(body) => write({ body })}
                  onKeep={(change) => settle(change, true)}
                  onDrop={(change) => settle(change, false)}
                  onAsk={assistant ? () => assistant.open() : undefined}
                  photos={photos}
                />
              </Suspense>
            </div>
          </main>
        </div>
        {helped && (
          <aside
            ref={setPanel}
            aria-label="Help from Brainstorm"
            className="absolute inset-x-0 bottom-0 top-14 z-40 border-border bg-background shadow-2xl md:left-auto md:w-[26rem] md:border-l lg:static lg:z-auto lg:w-[24rem] lg:shrink-0 lg:shadow-none"
          />
        )}
      </div>
      {publishing && (
        <PublishArticle
          draft={draft}
          author={author}
          onClose={() => setPublishing(false)}
          onPublish={async (topics) => {
            write({ topics });
            keep();
            const sent = await publishArticle(latest.current);
            dropArticle(me, latest.current.id);
            navigate(eventPath(sent), { replace: true });
          }}
        />
      )}
    </div>
  );
}
