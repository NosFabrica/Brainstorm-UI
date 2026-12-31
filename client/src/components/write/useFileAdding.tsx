/** How files come into a post on the Create page: chosen, dropped or pasted, and what is said of one that can't. */
import { useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { FILE_KINDS, fileKindOf, whyNotIn, type FileKind, type PostAs, type PostFile } from "@/lib/postFiles";
import { addFiles, stopFile, tryAgain, useComing, type Coming } from "@/services/postUploads";

const ACCEPT: Record<FileKind, string> = {
  photo: "image/*",
  video: "video/*",
  // Some phones know a recording only by the end of its name.
  audio: "audio/*,.mp3,.m4a,.wav",
};

export interface FileAdding {
  coming: Coming[];
  /** Why the last ones couldn't be added. */
  wrong: string;
  clearWrong: () => void;
  choose: (kind: FileKind) => void;
  add: (files: File[]) => void;
  again: () => void;
  stop: (id: string) => void;
  /** Files are held over the page. */
  over: boolean;
  /** For what they can be dropped on, and pasted in. */
  drop: {
    onDragOver?: (e: DragEvent) => void;
    onDragLeave?: (e: DragEvent) => void;
    onDrop?: (e: DragEvent) => void;
    onPaste?: (e: ClipboardEvent) => void;
  };
  input: ReactNode;
}

export function useFileAdding({
  me,
  id,
  as,
  files,
  on,
  before,
}: {
  me: string;
  id: string;
  as: PostAs;
  files: PostFile[];
  /** Whether any can be added just now. */
  on: boolean;
  /** Before they are: what is written is kept, for them to join it. */
  before: () => void;
}): FileAdding {
  const coming = useComing(id);
  const picker = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState("");
  const [over, setOver] = useState(false);
  // By the time the first of them is kept, it may be made as something else.
  const made = useRef(as);
  made.current = as;
  const draft = { id, as: () => made.current };

  const add = (chosen: File[]) => {
    if (!on || !chosen.length) return;
    let photos = [...files, ...coming].filter((f) => f.kind === "photo").length;
    let why = "";
    let taken: File[] = [];
    for (const file of chosen) {
      const no = whyNotIn(as, file, photos);
      if (no) {
        why = no;
        continue;
      }
      if (fileKindOf(file) === "photo") photos++;
      // One video or sound at a time: the last of them it is.
      else taken = taken.filter((other) => fileKindOf(other) === "photo");
      taken.push(file);
    }
    setWrong(why);
    if (!taken.length) return;
    if (taken.some((file) => fileKindOf(file) !== "photo"))
      coming.filter((c) => c.kind !== "photo").forEach((c) => stopFile(id, c.id));
    before();
    addFiles(me, draft, taken);
  };
  const holdsFiles = (data: DataTransfer | null) => [...(data?.types ?? [])].includes("Files");

  return {
    coming,
    wrong,
    clearWrong: () => setWrong(""),
    choose: (kind) => {
      const el = picker.current;
      if (!el) return;
      el.accept = ACCEPT[kind];
      el.multiple = kind === "photo";
      el.click();
    },
    add,
    again: () => tryAgain(me, draft),
    stop: (one) => stopFile(id, one),
    over,
    drop: on
      ? {
          onDragOver: (e) => {
            if (!holdsFiles(e.dataTransfer)) return;
            e.preventDefault();
            setOver(true);
          },
          onDragLeave: (e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false);
          },
          onDrop: (e) => {
            if (!holdsFiles(e.dataTransfer)) return;
            e.preventDefault();
            setOver(false);
            add([...e.dataTransfer.files]);
          },
          onPaste: (e) => {
            // Words copied from a document can bring a picture of themselves.
            if (!e.clipboardData.files.length || [...e.clipboardData.types].includes("text/plain")) return;
            e.preventDefault();
            add([...e.clipboardData.files]);
          },
        }
      : {},
    input: on && (
      <input
        ref={picker}
        type="file"
        hidden
        multiple
        accept={FILE_KINDS.map((kind) => ACCEPT[kind]).join()}
        data-testid="create-files"
        onChange={(e) => {
          add([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
    ),
  };
}
