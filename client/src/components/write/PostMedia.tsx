/** The photos, video or sound of a post being written, those on their way among them, to be described, put first or taken out. */
import { useEffect, useRef, useState } from "react";
import { Check, Loader2, MapPinOff, Plus, X } from "lucide-react";
import { EmbeddedTrackCard } from "@/components/share/EmbeddedTrackCard";
import { Button } from "@/components/ui/button";
import type { FileAdding } from "@/components/write/useFileAdding";
import { PHOTOS_MOST, type PostAs, type PostFile } from "@/lib/postFiles";
import { cn } from "@/lib/utils";
import { sha256Hex } from "@/services/blossom";
import { stillsOf } from "@/services/postFiles";
import { setCover, shownAt, type Coming } from "@/services/postUploads";

/** On a picture, in either theme. 44px to a finger, whatever is drawn. */
const ON_PICTURE =
  "relative flex h-8 items-center justify-center rounded-full bg-black/65 text-xs font-semibold text-white after:absolute after:-inset-1.5 hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white";

const Far = ({ stage, far, kind }: Coming) =>
  stage === "failed" ? (
    <span className="absolute inset-0 flex items-center justify-center bg-black/65 text-sm font-semibold text-white">
      Not added
    </span>
  ) : (
    <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/60 p-3 text-center text-sm font-medium text-white">
      {stage === "making"
        ? kind === "audio"
          ? "Getting it ready…"
          : "Removing the location…"
        : far < 1
          ? `Adding… ${Math.round(far * 100)}%`
          : "Almost there…"}
      <span className="h-1.5 w-2/3 max-w-48 overflow-hidden rounded-full bg-white/30" aria-hidden>
        <span
          className="block h-full rounded-full bg-white transition-[width] motion-reduce:transition-none"
          style={{ width: `${far * 100}%` }}
        />
      </span>
    </span>
  );

function Remove({ what, onPress, className }: { what: string; onPress: () => void; className?: string }) {
  return (
    <button
      type="button"
      aria-label={`Remove this ${what}`}
      title="Remove"
      onClick={onPress}
      className={cn(ON_PICTURE, "absolute right-2 top-2 z-10 w-8", className)}
    >
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
}

/** Other stills of a video to pick its cover from, where this browser can draw them. */
function Covers({ me, draft, video }: { me: string; draft: string; video: PostFile }) {
  const [stills, setStills] = useState<{ url: string; blob: Blob }[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const { url } = video;
  const first = useRef(video.cover?.hash);
  useEffect(() => {
    let here = true;
    let urls: string[] = [];
    void stillsOf(shownAt(url)).then((blobs) => {
      if (!here) return;
      const made = blobs.map((blob) => ({ blob, url: URL.createObjectURL(blob) }));
      urls = made.map((s) => s.url);
      setStills(made);
      // Drawn again here, one can come out the very picture it has.
      void Promise.all(blobs.map(sha256Hex)).then((hashes) => {
        const at = hashes.indexOf(first.current ?? "");
        if (here && at >= 0) setPicked((now) => now ?? at);
      });
    });
    return () => {
      here = false;
      urls.forEach((one) => URL.revokeObjectURL(one));
    };
  }, [url]);
  if (stills.length < 2) return null;
  const pick = async (i: number) => {
    setBusy(true);
    setWrong("");
    try {
      await setCover(me, draft, video, stills[i].blob);
      setPicked(i);
    } catch (e) {
      setWrong(e instanceof Error && e.message ? e.message : "The cover wasn't changed. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div role="group" aria-label="Cover" className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">Cover</span>
      {stills.map((still, i) => (
        <button
          key={still.url}
          type="button"
          aria-label={`Cover ${i + 1}`}
          aria-pressed={picked === i}
          disabled={busy}
          onClick={() => void pick(i)}
          className={cn(
            "h-11 w-14 overflow-hidden rounded-lg bg-slate-100 ring-offset-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary disabled:opacity-60 dark:bg-slate-800 sm:w-16",
            picked === i && "ring-2 ring-brand-primary",
          )}
        >
          <img src={still.url} alt="" className="h-full w-full object-cover" />
        </button>
      ))}
      {busy && <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-label="Changing the cover" />}
      {wrong && (
        <p role="alert" className="w-full text-sm text-red-600 dark:text-red-400">
          {wrong}
        </p>
      )}
    </div>
  );
}

export function PostMedia({
  me,
  draft,
  as,
  files,
  adding,
  locked,
  onDescribe,
  onRemove,
}: {
  me: string;
  draft: string;
  as: PostAs;
  /** Those that go out with it. */
  files: PostFile[];
  adding: FileAdding;
  /** They are as they are: it is going out, or is out. */
  locked: boolean;
  onDescribe: (photo: PostFile) => void;
  onRemove: (file: PostFile) => void;
}) {
  const { coming } = adding;
  const failed = coming.filter((c) => c.stage === "failed");
  const photos = files.filter((f) => f.kind === "photo");
  const onWay = coming.filter((c) => c.kind === "photo");
  const clip = files.find((f) => f.kind !== "photo");
  // The next one is on its way to its place.
  const next = coming.find((c) => c.kind !== "photo");
  const count = photos.length + onWay.length;
  const set = as === "photos";
  // A set leads with its cover; a post's stand as readers see them, one alone as it is.
  const cell = (i: number) =>
    set ? cn("aspect-square", i === 0 && count > 1 && "col-span-2 row-span-2") : count > 1 ? "aspect-square" : "";
  const alone = !set && count === 1;
  const picture = cn("w-full", alone ? "max-h-[32rem] object-contain" : "h-full object-cover");
  const frame = "relative overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800";
  return (
    <div className="space-y-3">
      {count > 0 && (
        <ul
          aria-label="Photos"
          className={cn("grid gap-2", (count > 1 || set) && "grid-cols-2", set && count > 1 && "sm:grid-cols-3")}
        >
          {photos.map((photo, i) => (
            <li key={photo.hash} className={cn(frame, cell(i))}>
              <img
                src={shownAt(photo.url)}
                alt={photo.alt}
                width={alone ? photo.size?.w : undefined}
                height={alone ? photo.size?.h : undefined}
                className={cn(picture, alone && "h-auto")}
              />
              {!locked && (
                <>
                  <Remove what="photo" onPress={() => onRemove(photo)} />
                  <button
                    type="button"
                    onClick={() => onDescribe(photo)}
                    className={cn(ON_PICTURE, "absolute bottom-2 left-2 gap-1.5 px-3")}
                  >
                    {photo.alt ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden />
                        Described
                      </>
                    ) : (
                      "Describe"
                    )}
                  </button>
                </>
              )}
              {set && i === 0 && (
                <span className="absolute left-2 top-2 flex h-8 items-center rounded-full bg-white/95 px-3 text-xs font-semibold text-slate-900">
                  Cover
                </span>
              )}
            </li>
          ))}
          {onWay.map((one, i) => (
            <li key={one.id} className={cn(frame, cell(photos.length + i), alone && "min-h-48")}>
              <img src={one.preview} alt="" className={picture} />
              <Far {...one} />
              <Remove what="photo" onPress={() => adding.stop(one.id)} />
            </li>
          ))}
          {set && !locked && count < PHOTOS_MOST && (
            <li className="aspect-square">
              <button
                type="button"
                onClick={() => adding.choose("photo")}
                className="flex h-full w-full flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 text-sm font-medium text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Plus className="h-6 w-6" aria-hidden />
                Add photos
                <span className="text-xs font-normal">
                  {count} of {PHOTOS_MOST}
                </span>
              </button>
            </li>
          )}
        </ul>
      )}
      {next ? (
        next.kind === "video" ? (
          <div className="relative overflow-hidden rounded-xl bg-black">
            <video src={next.preview} muted playsInline preload="metadata" className="max-h-[28rem] min-h-48 w-full" />
            <Far {...next} />
            <Remove what="video" onPress={() => adding.stop(next.id)} />
          </div>
        ) : (
          <div className="relative flex h-[4.5rem] overflow-hidden rounded-xl">
            <Far {...next} />
            <Remove what="audio" onPress={() => adding.stop(next.id)} className="top-1/2 -translate-y-1/2" />
          </div>
        )
      ) : clip?.kind === "video" ? (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-xl bg-black">
            <video
              key={clip.url}
              src={shownAt(clip.url)}
              poster={clip.cover && shownAt(clip.cover.url)}
              controls
              playsInline
              preload="metadata"
              style={clip.size && { aspectRatio: `${clip.size.w} / ${clip.size.h}` }}
              className="mx-auto max-h-[28rem] w-full"
              aria-label="Your video"
            />
            {!locked && <Remove what="video" onPress={() => onRemove(clip)} />}
          </div>
          {!locked && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Covers me={me} draft={draft} video={clip} />
              <span className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                <MapPinOff className="h-4 w-4" aria-hidden />
                Location removed
              </span>
            </div>
          )}
        </div>
      ) : (
        clip && (
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <EmbeddedTrackCard
                id={`draft:${clip.hash}`}
                title="Your audio"
                audio={shownAt(clip.url)}
                durationSec={clip.secs}
              />
            </div>
            {!locked && (
              <Button
                variant="ghost"
                size="icon"
                className="h-11 w-11 shrink-0"
                aria-label="Remove this audio"
                onClick={() => onRemove(clip)}
              >
                <X className="h-4 w-4" aria-hidden />
              </Button>
            )}
          </div>
        )
      )}
      {failed.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-red-50 py-2 pl-4 pr-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300"
        >
          <span className="min-w-0 flex-1 basis-48">{[...new Set(failed.map((c) => c.why))].join(" ")}</span>
          <Button size="sm" variant="ghost" onClick={adding.again}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
