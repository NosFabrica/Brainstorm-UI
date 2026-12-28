/** One notification: who, what they did, their words, and the reader's post it is about; answered where it is. */
import { AtSign, MessageCircle, MessagesSquare, Quote, Repeat2, type LucideIcon } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { useMemo } from "react";
import { Link, useLocation } from "wouter";
import { AnswerOnCard } from "@/components/share/answer/Answer";
import { NoteContent } from "@/components/share/NoteContent";
import { FacePile, NameList } from "@/components/tags/FacePile";
import type { useLiveProfiles } from "@/hooks/useLiveProfile";
import type { NoticeRow, NoticeWhat } from "@/lib/notices";
import { aboutLine, didWhat } from "@/lib/noticeText";
import { relativeTime } from "@/lib/relativeTime";
import { eventPath } from "@/lib/shareId";
import { cn } from "@/lib/utils";

const ICONS: Record<NoticeWhat, LucideIcon> = {
  reply: MessageCircle,
  comment: MessageCircle,
  thread: MessagesSquare,
  quote: Quote,
  mention: AtSign,
  repost: Repeat2,
};

export function NoticeItem({
  row,
  about,
  fresh,
  profiles,
}: {
  row: NoticeRow;
  about?: NostrEvent;
  /** Came since they last looked. */
  fresh: boolean;
  profiles: ReturnType<typeof useLiveProfiles>;
}) {
  const [, navigate] = useLocation();
  const { event, what, people } = row;
  const repost = what === "repost";
  const Icon = ICONS[what];
  // A repost says nothing of its own: it opens what was reposted.
  const path = eventPath(repost && about ? about : event);
  const line = aboutLine(about);
  // The post it quotes is the line under it.
  const quoted = useMemo(() => new Set(what === "quote" && about ? [about.id] : []), [what, about]);
  return (
    <li
      className={cn(
        "relative cursor-pointer px-4 py-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/40",
        fresh && "bg-brand-primary/[0.05] dark:bg-brand-primary/10",
      )}
      onClick={(e) => {
        // Its own links and buttons, the box under it, and words being selected are not a press on the row.
        const pressed = e.target as Element;
        if (!e.currentTarget.contains(pressed) || pressed.closest("a, button, textarea, [data-noopen]")) return;
        if (!window.getSelection()?.toString()) navigate(path);
      }}
      data-testid="notice"
      data-new={fresh || undefined}
    >
      <div className="flex gap-3">
        <FacePile pubkeys={people} profiles={profiles} max={repost ? 3 : 1} />
        <div className="min-w-0 flex-1">
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            <Icon
              className="mr-1.5 inline h-3.5 w-3.5 align-[-2px] text-brand-primary dark:text-brand-link"
              aria-hidden
            />
            <NameList
              pubkeys={people}
              profiles={profiles}
              max={people.length === 2 ? 2 : 1}
              className="font-semibold text-slate-900 hover:text-brand-primary dark:text-slate-100"
            />{" "}
            {didWhat(row, about)}
            <span aria-hidden> · </span>
            <Link href={path} className="whitespace-nowrap text-xs text-slate-500 hover:underline dark:text-slate-400">
              {relativeTime(row.at)}
            </Link>
            {fresh && <span className="sr-only"> New</span>}
          </p>
          {!repost && (
            <div className="mt-1 line-clamp-4 text-[15px] text-slate-900 dark:text-slate-100">
              <NoteContent content={event.content} compact profiles={profiles} tags={event.tags} embeddedIds={quoted} />
            </div>
          )}
          {line && (
            <p
              className="mt-2 truncate border-l-2 border-slate-200 pl-2.5 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400"
              data-testid="notice-about"
            >
              <span className="sr-only">Your post: </span>
              {line}
            </p>
          )}
          {!repost && <AnswerOnCard event={event} />}
        </div>
      </div>
    </li>
  );
}
