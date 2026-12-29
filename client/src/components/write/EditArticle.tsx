/** On an article its reader wrote: opens it to be changed on the writing page, with any changes already begun. */
import { PenLine } from "lucide-react";
import { useLocation } from "wouter";
import type { NostrEvent } from "nostr-tools";
import { FEATURES } from "@/config/featureFlags";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { toast } from "@/hooks/use-toast";
import { beginEditing } from "@/lib/articles/beginEditing";
import { ARTICLE_KIND } from "@/lib/articles/template";

export function EditArticle({
  event,
  plain,
}: {
  event: Pick<NostrEvent, "pubkey" | "kind" | "tags" | "content" | "created_at">;
  /** It was written as plain text, not Markdown. */
  plain: boolean;
}) {
  const me = useActiveAccountDisplay()?.pubkey;
  const [, navigate] = useLocation();
  if (!FEATURES.articles || event.kind !== ARTICLE_KIND || event.pubkey !== me) return null;
  const edit = () => {
    const id = beginEditing(me, event, plain);
    if (id) navigate(`/create/${id}`);
    else toast({ title: "This browser's storage is full, so it can't keep your changes.", variant: "destructive" });
  };
  return (
    <button
      type="button"
      onClick={edit}
      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:border-brand-accent/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      <PenLine className="h-3.5 w-3.5" aria-hidden /> Edit
    </button>
  );
}
