/** The last look at an article before it is published: how it will be listed, its topics, and the press that signs it. */
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { minutesToRead, wordCount, type ArticleDraft } from "@/lib/articles/article";
import { photosIn } from "@/lib/articles/photos";
import { topicOf } from "@/lib/articles/template";

const topicsIn = (said: string) => [
  ...new Set(
    said
      .split(/[\s,]+/)
      .map(topicOf)
      .filter(Boolean),
  ),
];

export function PublishArticle({
  draft,
  author,
  onClose,
  onPublish,
}: {
  draft: ArticleDraft;
  author: string;
  onClose: () => void;
  /** Throws, in words for the writer, where it wasn't published. */
  onPublish: (topics: string[]) => Promise<void>;
}) {
  const [said, setSaid] = useState(draft.topics.join(", "));
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const publish = async () => {
    setBusy(true);
    setWrong("");
    try {
      await onPublish(topicsIn(said));
    } catch (e) {
      setWrong(e instanceof Error && e.message ? e.message : "It wasn't published. Try again.");
      setBusy(false);
    }
  };
  const again = !!draft.published;
  const unsaid = [...(draft.cover ? [draft.cover] : []), ...photosIn(draft.body)].filter((p) => !p.alt.trim()).length;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{again ? "Publish your changes?" : "Publish this article?"}</DialogTitle>
          <DialogDescription>
            {again
              ? "This version takes the place of the one people read now."
              : "Anyone on Nostr will be able to read it, under your name."}
          </DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-border bg-card p-4">
          {draft.cover && (
            <img src={draft.cover.url} alt={draft.cover.alt} className="mb-3 max-h-40 w-full rounded-lg object-cover" />
          )}
          <p className="break-words text-lg font-bold leading-snug text-slate-900 dark:text-slate-100">{draft.title}</p>
          {draft.subtitle.trim() && (
            <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">{draft.subtitle}</p>
          )}
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {author} · {minutesToRead(wordCount(draft.body))} min read
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="article-topics">Topics</Label>
          <Input
            id="article-topics"
            value={said}
            disabled={busy}
            onChange={(e) => setSaid(e.target.value)}
            autoCapitalize="none"
            placeholder="travel, history"
            className="text-base sm:text-sm"
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            They help people find it. Separate them with commas.
          </p>
        </div>
        {unsaid > 0 && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {unsaid === 1 ? "One photo has" : `${unsaid} photos have`} no description for people who can't see it.
          </p>
        )}
        {!!draft.changes?.length && (
          <p className="text-sm text-slate-600 dark:text-slate-300">Suggestions you haven't kept are left out.</p>
        )}
        {wrong && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {wrong}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" disabled={busy} onClick={onClose}>
            Keep writing
          </Button>
          <Button disabled={busy} onClick={() => void publish()}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {again ? "Publish changes" : "Publish now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
