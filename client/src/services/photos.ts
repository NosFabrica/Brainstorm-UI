/**
 * A photo for an article, on its way from the person's files to where readers load it: opened, turned
 * upright, made to fit, and drawn afresh, which leaves behind everything the camera wrote in the file
 * (where it was taken, on what, by whom). Then it goes to the server that checks it, PHOTO_SERVER, and
 * nowhere else: with none there are no photos, and one it turns down isn't tried elsewhere.
 */
import { signingFailure } from "@/accounts/signing";
import { PHOTO_SERVER } from "@/config/featureFlags";
import { cutTo, fitWithin, photoTag, type Shape, type Size } from "@/lib/articles/photos";
import { sha256Hex, uploadAuth } from "@/services/blossom";

/** The longest side of a photo in a story: sharp across the page on a good screen. */
const STORY_MOST = 2048;
const COVER_MOST = 1600;
/** What an AI model needs to say what it shows. */
const LOOK_MOST = 768;
const QUALITY = 0.86;
const LARGEST = 50_000_000;
/** A drawing or a screenshot stays exact while it is no larger than this. */
const EXACT_MOST = 1_000_000;

export interface MadePhoto {
  blob: Blob;
  size: Size;
}

export interface SentPhoto {
  url: string;
  /** Its `imeta` tag. */
  tag: string[];
}

/** Why a file can't be one, before it is opened; null where it may be. */
export function wontOpen({ type, size }: Pick<File, "type" | "size">): string | null {
  if (type === "image/gif") return "Moving pictures can't be added yet.";
  // A phone's file may come with no type at all.
  if (type && (!type.startsWith("image/") || type === "image/svg+xml")) return "That isn't a photo.";
  return size > LARGEST ? "That photo is over 50 MB." : null;
}

/** Opens a photo. `url` shows it, until `close`. */
export async function openPhoto(
  file: File | Blob,
): Promise<{ picture: HTMLImageElement; size: Size; url: string; close: () => void }> {
  const wrong = wontOpen(file);
  if (wrong) throw new Error(wrong);
  const url = URL.createObjectURL(file);
  const picture = new Image();
  picture.src = url;
  try {
    await picture.decode();
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("This browser can't open that photo. Try it as a JPEG.");
  }
  // The browser has turned it upright already: these are its sides as it is seen.
  const size = { w: picture.naturalWidth, h: picture.naturalHeight };
  return { picture, size, url, close: () => URL.revokeObjectURL(url) };
}

function draw(picture: HTMLImageElement, cut: Size & { x: number; y: number }, { w, h }: Size): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("This browser can't prepare photos.");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, cut.x, cut.y, cut.w, cut.h, 0, 0, w, h);
  return canvas;
}

const saved = (canvas: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((done, failed) =>
    canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error("That photo is too large."))), type, QUALITY),
  );

/** Whether any of it can be seen through: a JPEG would fill that with black. */
function seeThrough(picture: HTMLImageElement, cut: Size & { x: number; y: number }): boolean {
  const { data } = draw(picture, cut, { w: 64, h: 64 }).getContext("2d")!.getImageData(0, 0, 64, 64);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return true;
  return false;
}

/** Ready to send. A `cover` is cut to its shape. */
export async function makePhoto(file: File | Blob, cover?: { shape: Shape; at: number }): Promise<MadePhoto> {
  const { picture, size: whole, close } = await openPhoto(file);
  try {
    const cut = cover ? cutTo(whole, cover.shape, cover.at) : { x: 0, y: 0, ...whole };
    const size = fitWithin(cut, cover ? COVER_MOST : STORY_MOST);
    const canvas = draw(picture, cut, size);
    if (file.type !== "image/jpeg") {
      const clear = seeThrough(picture, cut);
      const exact = clear || file.type === "image/png" ? await saved(canvas, "image/png") : null;
      if (exact && (clear || exact.size <= EXACT_MOST)) return { blob: exact, size };
    }
    return { blob: await saved(canvas, "image/jpeg"), size };
  } finally {
    close();
  }
}

/** A small copy, as a data: address, for an AI model to look at. Of one already sent, from its address. */
export async function toLookAt(url: string): Promise<string> {
  let blob: Blob;
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error();
    blob = await response.blob();
  } catch {
    throw new Error("Couldn't open the photo to look at it. Try again.");
  }
  const { picture, size, close } = await openPhoto(blob);
  try {
    return draw(picture, { x: 0, y: 0, ...size }, fitWithin(size, LOOK_MOST)).toDataURL("image/jpeg", 0.8);
  } finally {
    close();
  }
}

const NOT_WORKING = "The photo server isn't working right now. Try again shortly.";

export async function sendPhoto({ blob, size }: MadePhoto): Promise<SentPhoto> {
  const server = PHOTO_SERVER;
  if (!server) throw new Error("You can't add photos yet.");
  const hash = await sha256Hex(blob);
  let auth: string;
  try {
    auth = await uploadAuth(hash, "Upload a photo", [server]);
  } catch (e) {
    throw new Error(signingFailure(e).error || "The photo wasn't added.");
  }
  let response: Response;
  try {
    response = await fetch(`${server}/upload`, {
      method: "PUT",
      headers: { Authorization: auth, "Content-Type": blob.type },
      body: blob,
    });
  } catch {
    throw new Error("Couldn't reach the photo server. Try again.");
  }
  if (response.status === 413) throw new Error("That photo is too large for the photo server.");
  if (response.status >= 500) throw new Error(NOT_WORKING);
  if (!response.ok) {
    // Blossom says why in a header (BUD-01).
    const why = response.headers.get("X-Reason")?.trim().slice(0, 200);
    throw new Error(`This photo wasn't accepted${why ? `: ${why}` : "."}`);
  }
  const { url } = ((await response.json().catch(() => null)) ?? {}) as { url?: unknown };
  if (typeof url !== "string" || !/^https:\/\/\S+$/.test(url)) throw new Error(NOT_WORKING);
  return { url, tag: photoTag({ url, type: blob.type, size, hash }) };
}
