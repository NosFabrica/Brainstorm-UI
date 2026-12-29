/** The ways to add a file to a post being written: a place to begin with none, a row of buttons under a post, and a recorder. */
import { AudioLines, Image, Mic, Square, Upload, Video, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FileAdding } from "@/components/write/useFileAdding";
import { canRecordVoice, useVoiceRecorder } from "@/hooks/useVoiceRecorder";
import { formatTime } from "@/lib/audioPlayer";
import { MOST_MB, PHOTOS_MOST, type FileKind, type PostAs } from "@/lib/postFiles";

const KINDS: { kind: FileKind; label: string; Icon: LucideIcon }[] = [
  { kind: "photo", label: "Photo", Icon: Image },
  { kind: "video", label: "Video", Icon: Video },
  { kind: "audio", label: "Audio", Icon: AudioLines },
];

/** Under a post's words. */
export const AddRow = ({ adding }: { adding: FileAdding }) => (
  <div role="group" aria-label="Add to your post" className="mt-3 flex border-t border-border pt-2">
    {KINDS.map(({ kind, label, Icon }) => (
      <button
        key={kind}
        type="button"
        onClick={() => adding.choose(kind)}
        className="flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      >
        <Icon className="h-5 w-5" aria-hidden />
        {label}
      </button>
    ))}
  </div>
);

/** What plays everywhere first: people listen in other apps. */
const TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/webm;codecs=opus", "audio/webm"];
const LONGEST = 60 * 60;

const BEGIN: Record<
  Exclude<PostAs, "post">,
  { kind: FileKind; name: string; says: string; go: string; them: string }
> = {
  photos: {
    kind: "photo",
    name: "Add your photos",
    says: `Up to ${PHOTOS_MOST}. The first one is the cover.`,
    go: "Choose photos",
    them: "them",
  },
  video: {
    kind: "video",
    name: "Add your video",
    says: `One video, up to ${MOST_MB} MB.`,
    go: "Choose a video",
    them: "it",
  },
  audio: {
    kind: "audio",
    name: "Record or add audio",
    says: `Under a minute works best as a voice note. Files up to ${MOST_MB} MB.`,
    go: "Choose a file",
    them: "it",
  },
};

/** Where there is none yet, and it is made of them. */
export function BeginWith({ as, adding }: { as: Exclude<PostAs, "post">; adding: FileAdding }) {
  const voice = useVoiceRecorder({ types: TYPES, most: LONGEST, onLimit: () => void stop() });
  const stop = async () => {
    const file = await voice.stop();
    if (file) adding.add([file]);
  };
  const { kind, name, says, go, them } = BEGIN[as];
  const { Icon } = KINDS.find((k) => k.kind === kind)!;
  const records = as === "audio" && canRecordVoice(TYPES);
  if (as === "audio" && voice.state !== "idle")
    return (
      <div className="flex min-h-[4.5rem] flex-wrap items-center gap-3 rounded-2xl border border-border p-3 sm:pl-5">
        <span
          className="h-2.5 w-2.5 shrink-0 animate-pulse rounded-full bg-red-600 motion-reduce:animate-none"
          aria-hidden
        />
        <p className="min-w-0 flex-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          <span role="status">{voice.state === "starting" ? "Starting…" : "Recording"}</span>
          {voice.state === "recording" && <span role="timer"> {formatTime(voice.seconds)}</span>}
        </p>
        <Button variant="ghost" onClick={voice.cancel}>
          Cancel
        </Button>
        <Button onClick={() => void stop()} disabled={voice.state !== "recording"}>
          <Square className="fill-current" aria-hidden /> Stop
        </Button>
      </div>
    );
  return (
    <div className="flex flex-col items-center rounded-2xl border-2 border-dashed border-slate-300 px-5 py-8 text-center dark:border-slate-700 sm:py-10">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-brand-primary/10 text-brand-link">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{name}</h2>
      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
        {says}
        <span className="hidden [@media(hover:hover)]:inline"> You can drop {them} here.</span>
      </p>
      <div className="mt-4 flex w-full flex-wrap items-center justify-center gap-3">
        {records && (
          <Button onClick={() => void voice.start()}>
            <Mic aria-hidden /> Record
          </Button>
        )}
        <Button variant={records ? "outline" : "primary"} onClick={() => adding.choose(kind)}>
          <Upload aria-hidden /> {go}
        </Button>
      </div>
      {as === "audio" && voice.error && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {voice.error}
        </p>
      )}
    </div>
  );
}
