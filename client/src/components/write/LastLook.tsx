/** The last look at something before it is published: how it will be listed, its topics, and the press that signs it. */
import { useState, type ReactNode } from "react";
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
import { topicOf } from "@/lib/articles/template";

const topicsIn = (said: string) => [
  ...new Set(
    said
      .split(/[\s,]+/)
      .map(topicOf)
      .filter(Boolean),
  ),
];

export function LastLook({
  title,
  says,
  children,
  topics,
  undescribed = 0,
  note,
  go,
  onClose,
  onPublish,
}: {
  title: string;
  says: string;
  /** How it will be listed. */
  children: ReactNode;
  /** Not asked for without it. */
  topics?: string[];
  /** How many of its photos have no description. */
  undescribed?: number;
  /** What else is to be known before it goes. */
  note?: string;
  /** What the press that publishes it is called. */
  go: string;
  onClose: () => void;
  /** Throws, in words for the writer, where it wasn't published. */
  onPublish: (topics: string[]) => Promise<void>;
}) {
  const [said, setSaid] = useState((topics ?? []).join(", "));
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
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{says}</DialogDescription>
        </DialogHeader>
        <div className="rounded-xl border border-border bg-card p-4">{children}</div>
        {topics && (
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
        )}
        {undescribed > 0 && (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {undescribed === 1
              ? "One photo has no description for people who can't see it."
              : `${undescribed} photos have no description for people who can't see them.`}
          </p>
        )}
        {note && <p className="text-sm text-slate-600 dark:text-slate-300">{note}</p>}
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
            {go}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
