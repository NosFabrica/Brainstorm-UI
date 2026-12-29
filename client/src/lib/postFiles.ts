/**
 * The photos, video or sound a post on the Create page is made with, and what kind of post they make.
 * On a post they go with its words and it stays an ordinary post, as audio does; Photos and Video make
 * the kinds photo and video apps show (NIP-68, NIP-71), which have a title. Pure: services/postFiles
 * makes them ready and sends them.
 */
import type { Size } from "@/lib/articles/photos";

export const FILE_KINDS = ["photo", "video", "audio"] as const;
export type FileKind = (typeof FILE_KINDS)[number];
/** What is being made, of what a post can be. */
export type PostAs = "post" | "photos" | "video" | "audio";

/** One that has been sent: anyone with its address can open it. */
export interface PostFile {
  kind: FileKind;
  url: string;
  /** Its media type. */
  type: string;
  /** Its SHA-256, which is its name on its server. No two of a post's are the same. */
  hash: string;
  /** What it shows, for whoever can't see it. */
  alt: string;
  size?: Size;
  /** How long it runs. */
  secs?: number;
  /** A video's still, a file of its own. */
  cover?: { url: string; hash: string };
}

export const PHOTOS_MOST = 10;
export const MOST_MB = 100;
/** The longest a video is called short, in seconds. */
const SHORT_MOST = 180;

const FITS: Record<PostAs, FileKind[]> = {
  post: ["photo", "video", "audio"],
  photos: ["photo"],
  video: ["video"],
  audio: ["audio"],
};
const CALLED: Record<FileKind, { a: string; name: string; tab: string }> = {
  photo: { a: "a photo", name: "photo", tab: "Photos" },
  video: { a: "a video", name: "video", tab: "Video" },
  audio: { a: "audio", name: "audio", tab: "Audio" },
};

/** Those that go out with it. The others wait, for its writer to turn it back. */
export const filesIn = (as: PostAs, files: PostFile[] = []): PostFile[] =>
  files.filter((file) => FITS[as].includes(file.kind));

/** With one more: a video or a sound takes the place of the last, as there is only ever one. */
export function takenIn(files: PostFile[], file: PostFile): PostFile[] {
  if (files.some((there) => there.hash === file.hash)) return files;
  return [...(file.kind === "photo" ? files : files.filter((there) => there.kind === "photo")), file];
}

type Named = Pick<File, "type" | "name" | "size">;
const BY_NAME: [RegExp, FileKind][] = [
  [/\.(?:jpe?g|png|webp|heic|heif|avif)$/i, "photo"],
  [/\.(?:mp4|m4v|mov|webm)$/i, "video"],
  [/\.(?:mp3|m4a|wav)$/i, "audio"],
];

export function fileKindOf({ type, name }: Named): FileKind | null {
  const [family] = type.split("/");
  if (family === "image") return "photo";
  if (family === "video" || family === "audio") return family;
  return type ? null : (BY_NAME.find(([ends]) => ends.test(name))?.[1] ?? null);
}

/** Why a file can't be added, for its writer; null where it can. `photos`: how many there are. */
export function whyNotIn(as: PostAs, file: Named, photos: number): string | null {
  const kind = fileKindOf(file);
  if (!kind) return "That isn't a photo, a video or audio.";
  const { a, name, tab } = CALLED[kind];
  if (!FITS[as].includes(kind)) return `That's ${a}. Pick ${tab} at the top to add it.`;
  if (kind === "photo") return photos < PHOTOS_MOST ? null : `That's the most a post can have: ${PHOTOS_MOST} photos.`;
  if (file.size <= MOST_MB * 1_000_000) return null;
  return `That ${name} is ${Math.ceil(file.size / 1_000_000)} MB. The most is ${MOST_MB} MB, so try a shorter one.`;
}

/** What it can't be published without. */
export function missing(
  as: PostAs,
  { text, title = "", files }: { text: string; title?: string; files?: PostFile[] },
): "words" | "file" | "title" | null {
  const has = filesIn(as, files).length > 0;
  if (as === "post") return has || text.trim() ? null : "words";
  if (!has) return "file";
  return as !== "audio" && !title.trim() ? "title" : null;
}

/** NIP-71 leaves it to the app: upright and brief is what video apps show as a short. */
export const isShort = ({ size, secs }: PostFile): boolean => !!size && size.h > size.w && !!secs && secs <= SHORT_MOST;

/** What is published about one (NIP-92). */
export const imetaOf = ({ url, type, size, secs, hash, alt, cover }: PostFile): string[] => [
  "imeta",
  `url ${url}`,
  `m ${type}`,
  ...(size ? [`dim ${size.w}x${size.h}`] : []),
  ...(secs ? [`duration ${secs}`] : []),
  `x ${hash}`,
  ...(cover ? [`image ${cover.url}`] : []),
  ...(alt.trim() ? [`alt ${alt.replace(/\s+/g, " ").trim()}`] : []),
];
