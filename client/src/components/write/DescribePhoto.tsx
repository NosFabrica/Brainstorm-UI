/** Asks the writer what a photo shows, for whoever can't see it. Brainstorm can suggest it, when they press for that. */
import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useAssistant } from "@/hooks/useAssistant";
import type { StoryPhoto } from "@/lib/articles/photos";
import { toLookAt } from "@/services/photos";

const MOST = 500;

export function DescribePhoto({
  photo,
  title,
  onKeep,
  onCover,
  onClose,
}: {
  photo: StoryPhoto;
  /** Of what it is in. */
  title: string;
  onKeep: (alt: string) => void;
  /** Kept, and put first; not where it is already, or there is no first. */
  onCover?: (alt: string) => void;
  onClose: () => void;
}) {
  const assistant = useAssistant();
  const [said, setSaid] = useState(photo.alt);
  const [looking, setLooking] = useState(false);
  const [noModel, setNoModel] = useState(false);
  const [wrong, setWrong] = useState("");
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const now = () => said.replace(/\s+/g, " ").trim();
  const suggest = async () => {
    if (!assistant) return;
    const { signal } = (stop.current = new AbortController());
    setLooking(true);
    setWrong("");
    setNoModel(false);
    try {
      const answer = await assistant.help({ photo: await toLookAt(photo.url), title, caption: photo.caption }, signal);
      if (signal.aborted) return;
      if ("setup" in answer) setNoModel(true);
      // Words typed while it looked are the writer's.
      else if ("text" in answer) setSaid((now) => (now.trim() ? now : answer.text.slice(0, MOST)));
    } catch (e) {
      if (!signal.aborted)
        setWrong(
          e instanceof Error && e.message ? e.message : "Couldn't get a suggestion. Try again, or write it yourself.",
        );
    } finally {
      if (!signal.aborted) setLooking(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>What does this photo show?</DialogTitle>
          <DialogDescription>It's read aloud to people who can't see the photo.</DialogDescription>
        </DialogHeader>
        <img src={photo.url} alt="" className="mx-auto max-h-[30dvh] max-w-full rounded-lg" />
        <Textarea
          aria-label="Description"
          value={said}
          maxLength={MOST}
          rows={3}
          placeholder="A yellow tram climbs a steep street at night."
          onChange={(e) => setSaid(e.target.value)}
        />
        {assistant && !said.trim() && (
          <div className="space-y-1">
            <Button type="button" variant="outline" size="sm" disabled={looking} onClick={() => void suggest()}>
              {looking ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <span aria-hidden className="mr-2 flex">
                  <BrainLogo size={16} />
                </span>
              )}
              {looking ? "Looking at the photo…" : "Suggest one"}
            </Button>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your AI model will see the photo and write a description you can edit.
            </p>
          </div>
        )}
        {noModel && (
          <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
            Suggesting one needs an AI model.{" "}
            <button
              type="button"
              onClick={() => (onClose(), assistant?.open())}
              className="font-semibold text-brand-link hover:underline"
            >
              Choose an AI model
            </button>{" "}
            or write it yourself.
          </p>
        )}
        {wrong && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {wrong}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          {onCover && (
            <Button variant="outline" onClick={() => onCover(now())}>
              Make it the cover
            </Button>
          )}
          <Button onClick={() => onKeep(now())}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
