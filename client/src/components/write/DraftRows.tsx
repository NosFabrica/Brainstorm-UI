/**
 * The drafts themselves, one row each: what it is, where it was begun, and the way to it. One begun on
 * the Create page opens there, and a post Brainstorm drafted is taken there; an answer opens under its
 * post, and what only the chat can publish opens at its card in its conversation.
 */
import { useState, type ReactNode } from "react";
import {
  AudioLines,
  CalendarDays,
  FileText,
  Image,
  List,
  ListChecks,
  MessageSquare,
  Reply,
  Trash2,
  Video,
  type LucideIcon,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import { BusyConfirmDialog } from "@/components/BusyConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AnyDraft } from "@/components/write/allDrafts";
import { toast } from "@/hooks/use-toast";
import { useAssistant } from "@/hooks/useAssistant";
import { openAnswer } from "@/lib/answerBox";
import { dropAnswerDraft } from "@/lib/answerDrafts";
import { wordCount } from "@/lib/articles/article";
import { dropArticle, syncRow } from "@/lib/articles/drafts";
import { myZone, whenOf, type Making } from "@/lib/making";
import { dropPostDraft, postsMet } from "@/lib/postDrafts";
import { filesIn, type PostFile } from "@/lib/postFiles";
import { textsOf } from "@/lib/postTemplate";
import { eventPath } from "@/lib/shareId";
import { kindOf, type Piece, type PieceKind } from "@/lib/turnInto";
import { letGoOf, shownAt, stopFiles } from "@/services/postUploads";

const NAMES = {
  post: "Post",
  reply: "Reply",
  comment: "Comment",
  quote: "Quote",
  event: "Event",
  poll: "Poll",
  item: "List item",
} as const;
type Said = keyof typeof NAMES;

export const KIND_ICONS: Record<PieceKind, LucideIcon> = {
  post: MessageSquare,
  article: FileText,
  photos: Image,
  video: Video,
  audio: AudioLines,
  event: CalendarDays,
  poll: ListChecks,
};
const filesOf = (all: AnyDraft): PostFile[] =>
  all.from === "create" && all.piece.kind === "post" ? (all.piece.draft.files ?? []) : [];
const photosSaid = (n: number) => (n === 1 ? "1 photo" : `${n} photos`);
/** What it is made with, in a word or two; nothing for words alone. */
const madeWith = ([first, ...rest]: PostFile[]) =>
  !first
    ? ""
    : [first, ...rest].every((f) => f.kind === "photo")
      ? photosSaid(rest.length + 1)
      : rest.length
        ? `${rest.length + 1} files`
        : first.kind === "video"
          ? "Video"
          : "Audio";

export const shortDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const firstLine = (words: string | undefined) => words?.trim().split("\n")[0] || "Untitled";
const firstOf = (texts: string[]) => firstLine(texts.find((text) => text.trim()));
const whatOf = (is: Said, author?: string, after = 0) => {
  if (after) return `Thread of ${after + 1}`;
  return author ? `${NAMES[is]} ${is === "quote" ? "of" : is === "comment" ? "on" : "to"} ${author}` : NAMES[is];
};

function nameOf(all: AnyDraft): string {
  if (all.from === "post") return firstOf(textsOf(all.answer));
  if (all.from === "chat") return firstLine(all.draft.words);
  const { piece } = all;
  if (piece.kind === "article") return piece.draft.title.trim() || "Untitled";
  if (piece.kind === "made") return firstLine(piece.draft.text);
  const { title, as = "post", files } = piece.draft;
  const texts = textsOf(piece.draft);
  if (title?.trim() && as !== "post" && as !== "audio") return title.trim();
  return texts.some((t) => t.trim()) ? firstOf(texts) : title?.trim() || madeWith(filesIn(as, files)) || "Untitled";
}

function madeSaid(makes: Making): string {
  if (makes.what === "event") return ["Event", whenOf(makes, myZone()).when].filter(Boolean).join(" · ");
  const answers = makes.options.filter((o) => o.trim()).length;
  return `Poll${answers ? ` · ${answers} ${answers === 1 ? "answer" : "answers"}` : ""}`;
}

const NAMES_OF = { video: "Video", audio: "Audio" } as const;

function whatIs(all: AnyDraft): string {
  if (all.from === "post") return whatOf(all.answer.as, all.answer.on.author);
  if (all.from === "chat") return `${whatOf(all.draft.is, all.draft.author, all.draft.then)} · From Brainstorm`;
  const { piece } = all;
  const copy = piece.draft.copy && "From your other device";
  if (piece.kind === "made") return copy || madeSaid(piece.draft.makes);
  if (piece.kind === "post") {
    const { as = "post", then, files } = piece.draft;
    const made = madeWith(filesIn(as, files));
    if (copy) return copy;
    if (as !== "post") return as === "photos" ? made || "Photos" : NAMES_OF[as];
    return [whatOf("post", undefined, then?.length), made && made.toLowerCase()].filter(Boolean).join(" · ");
  }
  const what = copy || (piece.draft.published ? "Changes to a published article" : "Article");
  return `${what} · ${wordCount(piece.draft.body)} words`;
}

function iconOf(all: AnyDraft): LucideIcon {
  if (all.from === "create") return KIND_ICONS[kindOf(all.piece)];
  const is = all.from === "post" ? all.answer.as : all.draft.is;
  return is === "reply" || is === "comment"
    ? Reply
    : is === "item"
      ? List
      : is === "event" || is === "poll"
        ? KIND_ICONS[is]
        : MessageSquare;
}

/** What shows it: its first photo, or its video's cover. */
function pictureOf(all: AnyDraft): string | undefined {
  const as = all.from === "create" && all.piece.kind === "post" ? all.piece.draft.as : undefined;
  const first = filesIn(as ?? "post", filesOf(all)).find((f) => f.kind === "photo" || f.cover);
  const url = first && (first.kind === "photo" ? first.url : first.cover?.url);
  return url && shownAt(url);
}

const isShared = (me: string, { kind, draft }: Piece) =>
  !!(kind === "article" ? syncRow(me) : postsMet(me)).drafts[draft.id]?.words;

/** What is lost where it is discarded. */
function lost(me: string, draft: AnyDraft): string {
  const out =
    draft.from === "post"
      ? draft.answer.sent?.out.length
      : draft.from === "chat"
        ? draft.draft.out
        : draft.piece.kind === "post" && draft.piece.draft.sent?.out.length;
  if (out) return "The posts already published stay up. You can't get the rest back.";
  if (draft.from === "create" && draft.piece.kind === "article" && draft.piece.draft.published)
    return "This deletes your unpublished changes. The published article isn't affected.";
  if (draft.from === "create" && isShared(me, draft.piece))
    return "This deletes it from all your devices, and you can't get it back.";
  return "It's only saved in this browser, so you can't get it back.";
}

function discard(me: string, draft: AnyDraft): void {
  if (draft.from === "post") dropAnswerDraft(me, draft.answer.on.event.id, draft.answer.as);
  else if (draft.from === "chat") draft.draft.discard();
  else if (draft.piece.kind === "article") dropArticle(me, draft.piece.draft.id);
  else {
    const { id, files = [], copy } = draft.piece.draft;
    stopFiles(id);
    dropPostDraft(me, id);
    // One kept beside another device's version has the files that one has: they are that one's to let go of.
    if (!copy) letGoOf(me, files);
  }
}

/** What takes the row's width, and is pressed. */
export const rowMain =
  "flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50";

/** What a row says: its first words, and under them what it is. */
export function RowWords({
  Icon,
  name,
  about,
  way,
  picture,
}: {
  Icon: LucideIcon;
  /** Shown in place of the icon. */
  picture?: string;
  name: string;
  about: string;
  /** Where pressing it leads, where that isn't this page. */
  way?: string;
}) {
  return (
    <>
      {picture ? (
        <img
          src={picture}
          alt=""
          loading="lazy"
          className="-ml-1 h-11 w-11 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
        />
      ) : (
        <Icon className="h-5 w-5 shrink-0 text-slate-400" aria-hidden />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-slate-900 dark:text-slate-100">{name}</span>
        <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{about}</span>
        {way && <span className="mt-0.5 block text-xs font-medium text-brand-link">{way}</span>}
      </span>
    </>
  );
}

export function Row({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <li>
      <Card className="flex items-center gap-2 p-2 pl-4">
        {children}
        {action}
      </Card>
    </li>
  );
}
export function DraftRows({ me, drafts }: { me: string; drafts: AnyDraft[] }) {
  const [, navigate] = useLocation();
  const assistant = useAssistant();
  const [going, setGoing] = useState<AnyDraft | null>(null);
  const wayTo = (draft: AnyDraft): { way: string; go: () => void } | null => {
    if (draft.from === "create") return null;
    if (draft.from === "post") {
      const { on, as } = draft.answer;
      return {
        way: "Open the post",
        go: () => {
          navigate(eventPath(on.event));
          openAnswer(on.event.id, as);
        },
      };
    }
    const { chat, key, toCreate } = draft.draft;
    if (!toCreate) return { way: "Open in chat", go: () => assistant?.open({ draft: { chat, key } }) };
    return {
      way: "Open in Create",
      go: () => {
        const id = toCreate();
        if (id) navigate(`/create/${encodeURIComponent(id)}`);
        else toast({ title: "Couldn't open it in Create. It's still in your chat.", variant: "destructive" });
      },
    };
  };
  return (
    <>
      <ul className="space-y-3">
        {drafts.map((draft) => {
          const name = nameOf(draft);
          const to = wayTo(draft);
          const words = (
            <RowWords
              Icon={iconOf(draft)}
              picture={pictureOf(draft)}
              name={name}
              about={`${whatIs(draft)} · ${shortDate(draft.at)}`}
              way={to?.way}
            />
          );
          return (
            <Row
              key={`${draft.from}:${draft.id}`}
              action={
                <Button variant="ghost" size="icon" aria-label={`Discard ${name}`} onClick={() => setGoing(draft)}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </Button>
              }
            >
              {to ? (
                <button type="button" onClick={to.go} className={rowMain}>
                  {words}
                </button>
              ) : (
                <Link href={`/create/${encodeURIComponent(draft.id)}`} className={rowMain}>
                  {words}
                </Link>
              )}
            </Row>
          );
        })}
      </ul>
      {drafts.some((d) => d.from !== "create") && (
        <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
          Replies don't sync to your other devices. Neither do drafts from Brainstorm until you open them in Create.
        </p>
      )}
      <BusyConfirmDialog
        open={!!going}
        onOpenChange={(is) => !is && setGoing(null)}
        title={`Discard "${going ? nameOf(going) : ""}"?`}
        description={
          going
            ? `${lost(me, going)}${filesOf(going).length ? " We'll also ask the file server to delete its files." : ""}`
            : ""
        }
        confirmLabel="Discard"
        destructive
        onConfirm={async () => {
          if (going) discard(me, going);
          setGoing(null);
        }}
      />
    </>
  );
}
