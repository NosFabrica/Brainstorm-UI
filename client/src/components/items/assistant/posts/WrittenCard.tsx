/** What a turn did to the post on the Create page (lib/assistant/posts/onPage), in the chat: small, with the way to it. */
import type { MouseEvent } from "react";
import { CalendarDays, ListChecks, MessageSquare, PenLine } from "lucide-react";
import { Link } from "wouter";
import { Voiced } from "@/components/items/assistant/Voiced";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { fixedOf, usePostDrafts } from "@/lib/postDrafts";
import { stillFor } from "@/lib/postOffers";
import { textsOf } from "@/lib/postTemplate";
import type { WrittenEntry } from "./entries";

export function WrittenCard({
  me,
  entry,
  onOpen,
  onShow,
}: {
  me: string;
  entry: WrittenEntry;
  /** Opened on its own page: the chat steps aside. */
  onOpen: (e: MouseEvent) => void;
  /** Where it is the one being written beside the chat: brings it into sight. */
  onShow?: () => void;
}) {
  const draft = usePostDrafts(me).find((d) => d.id === entry.id);
  const texts = draft ? textsOf(draft) : [];
  const waiting =
    stillFor(draft?.offers ?? [], fixedOf(draft?.sent)).reduce((n, o) => n + o.ways.length, 0) +
    (draft?.suggested ? 1 : 0);
  const what = draft?.makes?.what ?? "post";
  const Icon = { post: MessageSquare, event: CalendarDays, poll: ListChecks }[what];
  return (
    <Card className="ml-8 space-y-3 p-3" data-testid="assistant-written">
      <div className="flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary dark:text-brand-link" aria-hidden />
        <div className="min-w-0">
          <p className="line-clamp-2 break-words font-semibold text-slate-900 dark:text-slate-100">
            {texts.find((text) => text.trim())?.trim() || `Your ${what}`}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {!draft
              ? "No longer a draft in this browser"
              : waiting
                ? `${waiting} ${waiting === 1 ? "suggestion" : "suggestions"} to look at`
                : texts.length > 1
                  ? `Draft · Thread of ${texts.length}`
                  : "Draft"}
          </p>
          {draft && <Voiced by={entry} />}
        </div>
      </div>
      {draft &&
        (onShow ? (
          <Button size="sm" variant="outline" onClick={onShow}>
            See it in your {what}
          </Button>
        ) : (
          <Button size="sm" asChild>
            <Link href={`/create/${encodeURIComponent(entry.id)}`} onClick={onOpen}>
              <PenLine className="mr-1.5 h-4 w-4" aria-hidden /> Open and write
            </Link>
          </Button>
        ))}
    </Card>
  );
}
