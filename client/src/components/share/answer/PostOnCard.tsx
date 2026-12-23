/**
 * The post something is said to, or that is quoted, as much of it as says which: shown where an
 * answer is written (AnswerBox), and on the chat's drafts (components/items/assistant/posts).
 */
import type { ReactNode } from "react";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { NoteContent } from "@/components/share/NoteContent";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { kindLabel } from "@/lib/kindLabel";
import type { PostOn } from "@/lib/postTemplate";
import { relativeTime } from "@/lib/relativeTime";
import { cn } from "@/lib/utils";

export type Profiles = ReturnType<typeof useLiveProfiles>;

/** Someone, by their face and name, and what they said. */
export function Said({
  pubkey,
  name,
  profiles,
  at,
  leads,
  children,
}: {
  pubkey: string;
  name: string;
  profiles: Profiles;
  at?: number;
  /** A line runs from it to what answers it. */
  leads?: boolean;
  children: ReactNode;
}) {
  const picture = profiles.get(pubkey)?.picture;
  return (
    <div className="flex gap-2.5">
      <div className="flex flex-col items-center">
        <Avatar className="h-8 w-8 rounded-full ring-1 ring-slate-200 dark:ring-slate-800">
          {picture ? <AvatarImage src={picture} alt="" className="object-cover" /> : null}
          <AvatarFallback className="overflow-hidden rounded-full">
            <DefaultAvatarImg />
          </AvatarFallback>
        </Avatar>
        {leads && <span aria-hidden className="mt-1 w-px flex-1 bg-slate-200 dark:bg-slate-700" />}
      </div>
      <div className={cn("min-w-0 flex-1", leads && "pb-3")}>
        <p className="flex items-baseline gap-1.5 text-sm">
          <span className="truncate font-semibold text-slate-900 dark:text-slate-100">{name}</span>
          {at !== undefined && (
            <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">{relativeTime(at)}</span>
          )}
        </p>
        {children}
      </div>
    </div>
  );
}

/** What it answers or quotes, as much of it as says which: its words, or its title where it has one. */
export function PostOnCard({ on, profiles, leads }: { on: PostOn; profiles: Profiles; leads?: boolean }) {
  const { event, author } = on;
  const title = event.tags.find((t) => (t[0] === "title" || t[0] === "name") && t[1]?.trim())?.[1];
  const worded = event.kind === 1 || event.kind === 1111;
  return (
    <div data-testid="answer-on">
      <Said pubkey={event.pubkey} name={author} profiles={profiles} at={event.created_at} leads={leads}>
        {worded ? (
          <div className="line-clamp-4 text-sm text-slate-600 dark:text-slate-300">
            <NoteContent content={event.content} compact profiles={profiles} tags={event.tags} />
          </div>
        ) : (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {title ? <span className="font-medium text-slate-800 dark:text-slate-100">{title}</span> : null}
            {title && " · "}
            {kindLabel(event)}
          </p>
        )}
      </Said>
    </div>
  );
}
