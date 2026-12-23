/**
 * An article in the chat: what it could be, to choose from (`PlanCard`), and the draft itself or
 * what was suggested in it (`ArticleCard`), small, with the way to the page it is written on.
 */
import type { MouseEvent } from "react";
import { FileText, PenLine } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { minutesToRead, wordCount } from "@/lib/articles/article";
import { useArticleDrafts } from "@/lib/articles/drafts";
import type { ArticlePlan } from "@/lib/assistant/articles/articles";
import type { ArticleEntry } from "./entries";

export function PlanCard({
  plan,
  live,
  onSay,
  onBegin,
}: {
  plan: ArticlePlan;
  /** Whether it is still to be chosen from: not once something was said after it. */
  live: boolean;
  onSay: (text: string) => void;
  onBegin: (plan: { title: string; outline: string[] }) => void;
}) {
  if ("angles" in plan)
    return (
      <div className="space-y-2 pl-8" role="group" aria-label="Ways to write it" data-testid="assistant-plan">
        {plan.angles.map((angle) => (
          <button
            key={angle.name}
            type="button"
            disabled={!live}
            onClick={() => onSay(`${angle.name}: ${angle.about}`)}
            className="block min-h-11 w-full rounded-xl border border-border bg-card px-3 py-2 text-left enabled:hover:border-brand-primary/50 enabled:hover:bg-muted disabled:opacity-60"
          >
            <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{angle.name}</span>
            <span className="block text-sm text-slate-600 dark:text-slate-300">{angle.about}</span>
          </button>
        ))}
      </div>
    );
  return (
    <Card className="ml-8 space-y-3 p-3" data-testid="assistant-plan">
      {plan.title && <p className="font-semibold text-slate-900 dark:text-slate-100">{plan.title}</p>}
      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700 dark:text-slate-200">
        {plan.outline.map((part, i) => (
          <li key={i}>{part}</li>
        ))}
      </ol>
      {live && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => onSay("Draft it from this outline")}>
            Draft it
          </Button>
          <Button size="sm" variant="outline" onClick={() => onBegin(plan)}>
            I&apos;ll write it
          </Button>
        </div>
      )}
    </Card>
  );
}

export function ArticleCard({
  me,
  entry,
  onOpen,
  onShow,
}: {
  me: string;
  entry: ArticleEntry;
  /** Opened on its own page: the chat steps aside. */
  onOpen: (e: MouseEvent) => void;
  /** Where it is the one being written beside the chat: brings it into sight. */
  onShow?: () => void;
}) {
  const draft = useArticleDrafts(me).find((d) => d.id === entry.id);
  const words = draft ? wordCount(draft.body) : 0;
  const waiting = draft?.changes?.length ?? 0;
  const at = `/write/${encodeURIComponent(entry.id)}`;
  return (
    <Card className="ml-8 space-y-3 p-3" data-testid="assistant-article">
      <div className="flex items-start gap-3">
        <FileText className="mt-0.5 h-5 w-5 shrink-0 text-brand-primary dark:text-brand-link" aria-hidden />
        <div className="min-w-0">
          <p className="line-clamp-2 break-words font-semibold text-slate-900 dark:text-slate-100">
            {draft?.title.trim() || entry.title || "Untitled"}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {!draft
              ? "No longer a draft in this browser"
              : waiting
                ? `${waiting} ${waiting === 1 ? "suggestion" : "suggestions"} to look at`
                : `Draft · ${words} ${words === 1 ? "word" : "words"} · ${minutesToRead(words)} min read`}
          </p>
        </div>
      </div>
      {draft &&
        (onShow ? (
          <Button size="sm" variant="outline" onClick={onShow}>
            See it in your article
          </Button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" asChild>
              <Link href={at} onClick={onOpen}>
                <PenLine className="mr-1.5 h-4 w-4" aria-hidden /> Open and write
              </Link>
            </Button>
            {/* Read over as it will look, and signed, on its own page. */}
            {words > 0 && !waiting && (
              <Button size="sm" variant="outline" asChild>
                <Link href={`${at}?publish`} onClick={onOpen}>
                  Publish…
                </Link>
              </Button>
            )}
          </div>
        ))}
    </Card>
  );
}
