/**
 * An article in the chat: what it could be, to choose from (`PlanCard`), and the draft itself or
 * what was suggested in it (`ArticleCard`), small, with the way to the page it is written on.
 */
import type { MouseEvent } from "react";
import { FileText, PenLine } from "lucide-react";
import { Link } from "wouter";
import { ChoiceList } from "@/components/items/assistant/ChoiceList";
import { Voiced } from "@/components/items/assistant/Voiced";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { minutesToRead, wordCount } from "@/lib/articles/article";
import { useArticleDrafts } from "@/lib/articles/drafts";
import type { ArticlePlan } from "@/lib/assistant/articles/articles";
import type { ArticleEntry } from "./entries";

/** What picking an angle says. */
export const angleSaid = ({ name, about }: { name: string; about: string }) => `${name}: ${about}`;

export function PlanCard({
  plan,
  live,
  picked,
  onSay,
  onBegin,
}: {
  plan: ArticlePlan;
  /** Whether it is still to be chosen from: not once something was said after it. */
  live: boolean;
  /** Of angles, the one picked, or the one a number typed means; -1 for none. */
  picked?: number;
  onSay: (text: string) => void;
  onBegin: (plan: { title: string; outline: string[] }) => void;
}) {
  if ("angles" in plan)
    return (
      <div data-testid="assistant-plan">
        <ChoiceList
          label="Ways to write it"
          options={plan.angles.map(({ name, about }) => ({ label: name, about }))}
          live={live}
          picked={picked}
          onPick={(i) => onSay(angleSaid(plan.angles[i]))}
        />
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
  const at = `/create/${encodeURIComponent(entry.id)}`;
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
          {draft && <Voiced by={entry} />}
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
