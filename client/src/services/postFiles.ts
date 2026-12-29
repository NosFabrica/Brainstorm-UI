/**
 * A photo, a video or a sound made ready on the device before it goes anywhere: a photo is drawn afresh
 * (services/photos), and the others lose everything but their picture and sound (lib/onlyMedia), which
 * takes out where they were made. Opened after that, not before: what is measured is what is sent.
 */
import { fitWithin, type Size } from "@/lib/articles/photos";
import { onlyMedia } from "@/lib/onlyMedia";
import type { FileKind } from "@/lib/postFiles";
import { makePhoto } from "@/services/photos";

export interface MadeFile {
  kind: FileKind;
  blob: Blob;
  type: string;
  size?: Size;
  secs?: number;
  /** A video's cover, until its writer picks another. */
  still?: Blob;
}

const STILL_MOST = 1280;
const OPEN_MS = 15_000;
/** Where in a video the stills to pick from are. The first is a moment in: the very start is often black. */
export const STILLS_AT = [0.08, 0.35, 0.6, 0.85];

export async function makeFile(file: File, kind: FileKind): Promise<MadeFile> {
  if (kind === "photo") {
    const { blob, size } = await makePhoto(file);
    return { kind, blob, type: blob.type, size };
  }
  const only = onlyMedia(new Uint8Array(await file.arrayBuffer()));
  if (!only || only.type.startsWith("video/") !== (kind === "video"))
    throw new Error(
      `Brainstorm can't check that ${kind} for a hidden location, so it wasn't added. Try it as an ${kind === "video" ? "MP4" : "MP3 or M4A"}.`,
    );
  const { type } = only;
  const blob = new Blob([only.bytes], { type });
  const url = URL.createObjectURL(blob);
  try {
    if (kind === "audio") return { kind, blob, type, secs: await lengthOf(await opened("audio", url)) };
    const video = await opened("video", url);
    const size = { w: video.videoWidth, h: video.videoHeight };
    const secs = await lengthOf(video);
    const still = await stillOf(video, (secs ?? 0) * STILLS_AT[0]).catch(() => undefined);
    return { kind, blob, type, size, secs, still };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Resolves with the first of `events`; rejects where it can't be played, or nothing comes. */
const heard = (el: HTMLMediaElement, ...events: string[]) =>
  new Promise<void>((done, failed) => {
    const stop = new AbortController();
    const end = (how: () => void) => () => {
      clearTimeout(timer);
      stop.abort();
      how();
    };
    const timer = setTimeout(
      end(() => failed(new Error("Nothing came."))),
      OPEN_MS,
    );
    events.forEach((event) => el.addEventListener(event, end(done), { signal: stop.signal }));
    el.addEventListener(
      "error",
      end(() => failed(new Error("It can't be played."))),
      { signal: stop.signal },
    );
  });

async function opened<K extends "audio" | "video">(kind: K, url: string): Promise<HTMLElementTagNameMap[K]> {
  const el = document.createElement(kind);
  el.muted = true;
  el.preload = "auto";
  if (el instanceof HTMLVideoElement) {
    el.playsInline = true;
    // One kept already is on another site: it can be drawn from only where that site allows it.
    if (/^https?:/.test(url)) el.crossOrigin = "anonymous";
  }
  const ready = heard(el, "loadedmetadata");
  el.src = url;
  el.load();
  try {
    await ready;
    if (el instanceof HTMLVideoElement && !el.videoWidth) throw new Error("There is no picture.");
  } catch {
    throw new Error(
      `This browser can't play that ${kind}, so others may not be able to either. Try it as an ${kind === "video" ? "MP4" : "MP3 or M4A"}.`,
    );
  }
  return el;
}

/** In seconds, to a tenth. One recorded in a browser doesn't say, until it is looked for at its end. */
async function lengthOf(el: HTMLMediaElement): Promise<number | undefined> {
  if (!Number.isFinite(el.duration)) {
    const known = heard(el, "durationchange", "seeked");
    el.currentTime = 1e7;
    await known.catch(() => {});
  }
  const { duration } = el;
  return Number.isFinite(duration) && duration > 0 ? Math.max(0.1, Math.round(duration * 10) / 10) : undefined;
}

async function stillOf(video: HTMLVideoElement, at: number): Promise<Blob> {
  if (video.currentTime !== at || video.readyState < 2) {
    const there = heard(video, "seeked");
    video.currentTime = at;
    await there;
  }
  // Safari says it is there a moment before it can be drawn.
  if (video.readyState < 2) await heard(video, "loadeddata", "canplay");
  const { w, h } = fitWithin({ w: video.videoWidth, h: video.videoHeight }, STILL_MOST);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(video, 0, 0, w, h);
  return new Promise((done, failed) =>
    canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error("It couldn't be drawn."))), "image/jpeg", 0.86),
  );
}

/** Stills to pick a cover from. Fewer, or none, where they can't be drawn. */
export async function stillsOf(url: string): Promise<Blob[]> {
  const stills: Blob[] = [];
  try {
    const video = await opened("video", url);
    const secs = (await lengthOf(video)) ?? 0;
    for (const at of secs ? STILLS_AT : [0]) stills.push(await stillOf(video, secs * at));
  } catch {
    // What there is to pick from is what could be drawn.
  }
  return stills;
}
