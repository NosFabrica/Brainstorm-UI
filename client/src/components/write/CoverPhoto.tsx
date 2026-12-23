/**
 * An article's cover, over its title: chosen from the writer's photos, cut to one of two shapes from the
 * part of it they drag into view, and described as any photo is.
 */
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { ImagePlus, Loader2 } from "lucide-react";
import { DescribePhoto } from "@/components/write/DescribePhoto";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cutTo, SHAPES, type Cover, type Shape, type Size } from "@/lib/articles/photos";
import { cn } from "@/lib/utils";
import { makePhoto, openPhoto, sendPhoto, type SentPhoto } from "@/services/photos";

interface Chosen {
  file: File;
  url: string;
  size: Size;
  close: () => void;
}

export function CoverPhoto({
  cover,
  size,
  title,
  onChange,
}: {
  cover?: Cover;
  /** The cover's, so its place is held before it loads. */
  size?: Size;
  title: string;
  /** The new cover, with its `imeta` tag where it was just sent; none, where it was taken off. */
  onChange: (cover?: Cover, sent?: SentPhoto) => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [describing, setDescribing] = useState(false);
  const [wrong, setWrong] = useState("");
  useEffect(() => () => chosen?.close(), [chosen]);
  const choose = async (file?: File) => {
    if (!file) return;
    setWrong("");
    try {
      const { url, size: its, close } = await openPhoto(file);
      setChosen({ file, url, size: its, close });
    } catch (e) {
      setWrong(e instanceof Error ? e.message : "This browser can't open that photo.");
    }
  };
  const pick = () => picker.current?.click();
  return (
    <div className="mb-6">
      {cover ? (
        <>
          <img
            src={cover.url}
            alt={cover.alt}
            width={size?.w}
            height={size?.h}
            className="h-auto w-full rounded-2xl border border-slate-200 dark:border-slate-800"
          />
          <div role="group" aria-label="Cover" className="mt-1 flex flex-wrap justify-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => setDescribing(true)}>
              {cover.alt ? "Description added" : "Add a description"}
            </Button>
            <Button variant="ghost" size="sm" onClick={pick} aria-label="Change cover">
              Change
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onChange()} aria-label="Remove cover">
              Remove
            </Button>
          </div>
        </>
      ) : (
        <Button variant="ghost" size="sm" onClick={pick} className="-ml-3 text-slate-600 dark:text-slate-300">
          <ImagePlus className="mr-2 h-4 w-4" aria-hidden /> Add a cover photo
        </Button>
      )}
      {/* Of the story's photos too: they are added with one press, with nowhere on the way to say it. */}
      <p className={cn("text-xs text-slate-500 dark:text-slate-400", cover && "mt-1 text-center")}>
        Photos are public as soon as you add them, even before you publish.
      </p>
      {wrong && (
        <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
          {wrong}
        </p>
      )}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        aria-label="Cover photo"
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {chosen && (
        <CutCover
          chosen={chosen}
          onClose={() => setChosen(null)}
          onSent={(sent) => {
            onChange({ url: sent.url, alt: "" }, sent);
            setChosen(null);
          }}
        />
      )}
      {describing && cover && (
        <DescribePhoto
          photo={{ ...cover, caption: "" }}
          title={title}
          onKeep={(alt) => {
            onChange({ ...cover, alt });
            setDescribing(false);
          }}
          onClose={() => setDescribing(false)}
        />
      )}
    </div>
  );
}

const NAMES: Record<Shape, string> = { normal: "Normal", wide: "Wide" };

function CutCover({
  chosen,
  onClose,
  onSent,
}: {
  chosen: Chosen;
  onClose: () => void;
  onSent: (sent: SentPhoto) => void;
}) {
  const [shape, setShape] = useState<Shape>("normal");
  const [at, setAt] = useState(0.5);
  const [sending, setSending] = useState(false);
  const [wrong, setWrong] = useState("");
  const from = useRef<{ x: number; y: number; at: number } | null>(null);
  const cut = cutTo(chosen.size, shape, at);
  const across = cut.h === chosen.size.h;
  const spare = across ? chosen.size.w - cut.w : chosen.size.h - cut.h;
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (!from.current || !spare) return;
    // How far the photo went, in its own pixels.
    const by = cut.w / e.currentTarget.clientWidth;
    const moved = (across ? e.clientX - from.current.x : e.clientY - from.current.y) * by;
    setAt(Math.min(1, Math.max(0, from.current.at - moved / spare)));
  };
  const use = async () => {
    setSending(true);
    setWrong("");
    try {
      onSent(await sendPhoto(await makePhoto(chosen.file, { shape, at })));
    } catch (e) {
      setWrong(e instanceof Error && e.message ? e.message : "The photo wasn't added.");
      setSending(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !sending && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Your cover</DialogTitle>
          <DialogDescription>Pick a shape, then drag the photo to choose the part that shows.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Shape" className="flex gap-2">
          {(Object.keys(SHAPES) as Shape[]).map((one) => (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={shape === one}
              disabled={sending}
              onClick={() => setShape(one)}
              className={cn(
                "flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50",
                shape === one
                  ? "border-brand-primary bg-brand-primary/10 text-brand-link"
                  : "border-border text-slate-700 dark:text-slate-200",
              )}
            >
              <span
                className="block h-4 rounded-sm border-2 border-current"
                style={{ aspectRatio: SHAPES[one] }}
                aria-hidden
              />
              {NAMES[one]}
            </button>
          ))}
        </div>
        <div
          className={cn(
            "relative w-full touch-none select-none overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800",
            spare > 0 && !sending && "cursor-grab active:cursor-grabbing",
          )}
          style={{ aspectRatio: `${cut.w} / ${cut.h}` }}
          data-testid="cover-frame"
          onPointerDown={(e) => {
            if (sending) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            from.current = { x: e.clientX, y: e.clientY, at };
          }}
          onPointerMove={drag}
          onPointerUp={() => (from.current = null)}
          onPointerCancel={() => (from.current = null)}
        >
          <img
            src={chosen.url}
            alt=""
            draggable={false}
            className="pointer-events-none h-full w-full object-cover"
            style={{ objectPosition: across ? `${at * 100}% 50%` : `50% ${at * 100}%` }}
          />
        </div>
        {spare > 0 && (
          <label className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
            Move
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(at * 100)}
              disabled={sending}
              onChange={(e) => setAt(Number(e.target.value) / 100)}
              aria-label={across ? "Which part shows, from left to right" : "Which part shows, from top to bottom"}
              className="h-11 flex-1 accent-brand-primary"
            />
          </label>
        )}
        {wrong && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {wrong}
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" disabled={sending} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={sending} onClick={() => void use()}>
            {sending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />}
            {sending ? "Adding…" : "Use this cover"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
