/**
 * An article's photos. In the story one is Markdown, `![what it shows](address "the line under it")`;
 * its size and type are kept beside the story as its `imeta` tag (NIP-92), so a reader's page can hold
 * its place before it loads. Pure: services/photos cuts, sizes and uploads them.
 */

export interface Size {
  w: number;
  h: number;
}

export interface Cover {
  url: string;
  /** What it shows, for whoever can't see it. */
  alt: string;
}

export interface StoryPhoto extends Cover {
  caption: string;
}

const PHOTO = /!\[((?:\\.|[^\]\\])*)\]\(\s*<?((?:\\.|[^\s()<>\\])+)>?(?:\s+"((?:\\.|[^"\\])*)")?\s*\)/g;
const plain = (escaped = "") => escaped.replace(/\\([^\p{L}\p{N}\s])/gu, "$1");

export const photosIn = (markdown: string): StoryPhoto[] =>
  [...markdown.matchAll(PHOTO)].map(([, alt, url, caption]) => ({
    url: plain(url),
    alt: plain(alt),
    caption: plain(caption),
  }));

export const withoutPhotos = (markdown: string): string => markdown.replace(PHOTO, "");

/** Words for the story from someone else, without any photo that isn't in it already. */
export function withoutNewPhotos(said: string, story: string): string {
  const there = new Set(photosIn(story).map((photo) => photo.url));
  let left = false;
  const kept = said.replace(PHOTO, (photo, _alt, url: string) => {
    if (there.has(plain(url))) return photo;
    left = true;
    return "";
  });
  return left ? kept.replace(/\n{3,}/g, "\n\n").trim() : said;
}

const part = (tag: string[], name: string) =>
  tag
    .slice(1)
    .find((p) => p.startsWith(`${name} `))
    ?.slice(name.length + 1)
    .trim() ?? "";

export const photoTag = ({ url, type, size, hash }: { url: string; type: string; size: Size; hash: string }) => [
  "imeta",
  `url ${url}`,
  `m ${type}`,
  `dim ${size.w}x${size.h}`,
  `x ${hash}`,
];

/** The size of each photo whose `imeta` says it. */
export function sizesOf(tags: string[][] = []): Map<string, Size> {
  const sizes = new Map<string, Size>();
  for (const tag of tags) {
    if (tag[0] !== "imeta") continue;
    const dim = /^([1-9]\d*)x([1-9]\d*)$/.exec(part(tag, "dim"));
    if (dim) sizes.set(part(tag, "url"), { w: Number(dim[1]), h: Number(dim[2]) });
  }
  return sizes;
}

/** What holds a photo's place before it loads: as wide as it is, the page is, or the screen is tall enough for. */
export const holdPlace = ({ w, h }: Size): { width: string; height: string } => ({
  width: `min(100%, ${w}px, ${Math.round((80 * w) / h)}vh)`,
  height: "auto",
});

/** The cover an article was published with. */
export const coverOf = (tags: string[][]): Cover | undefined => photosOf(tags, "").cover;

interface Photographed {
  body: string;
  cover?: Cover;
  photos?: string[][];
}

/** What is published of the photos: the cover, and an `imeta` for each file still in the article, saying what it shows. */
export function photoTags({ body, cover, photos = [] }: Photographed): string[][] {
  const shows = new Map(photosIn(body).map((photo) => [photo.url, photo.alt]));
  if (cover) shows.set(cover.url, cover.alt || shows.get(cover.url) || "");
  const files = photos
    .filter((tag) => shows.has(part(tag, "url")) || body.includes(part(tag, "url")))
    .map((tag) => {
      const alt = shows.get(part(tag, "url"));
      return alt ? [...tag.filter((p) => !p.startsWith("alt ")), `alt ${alt}`] : tag;
    });
  return [...(cover ? [["image", cover.url]] : []), ...files];
}

/** The same, read back out of an article's tags. */
export function photosOf(tags: string[][], body: string): Pick<Photographed, "cover" | "photos"> {
  const files = tags.filter((tag) => tag[0] === "imeta" && part(tag, "url"));
  const url = tags.find((tag) => tag[0] === "image")?.[1];
  const shows = new Map(photosIn(body).map((photo) => [photo.url, photo.alt]));
  const file = files.find((tag) => part(tag, "url") === url);
  if (url) shows.set(url, file ? part(file, "alt") : "");
  // What the story says one shows is the story's to change: said twice, the old words would come back.
  const photos = files.map((tag) =>
    tag.filter((p) => !p.startsWith("alt ") || part(tag, "alt") !== shows.get(part(tag, "url"))),
  );
  return {
    ...(url && { cover: { url, alt: shows.get(url) ?? "" } }),
    ...(photos.length && { photos }),
  };
}

/** The shapes a cover may have, across by down. */
export const SHAPES = { normal: 16 / 9, wide: 5 / 2 };
export type Shape = keyof typeof SHAPES;

export function fitWithin({ w, h }: Size, most: number): Size {
  const by = Math.min(1, most / Math.max(w, h));
  return { w: Math.round(w * by), h: Math.round(h * by) };
}

/** The largest part of a photo in a shape. `at` is which part, from its start (0) to its end (1), across or down. */
export function cutTo({ w, h }: Size, shape: Shape, at: number): Size & { x: number; y: number } {
  const across = SHAPES[shape];
  if (w / h > across) {
    const cut = Math.round(h * across);
    return { x: Math.round((w - cut) * at), y: 0, w: cut, h };
  }
  const cut = Math.round(w / across);
  return { x: 0, y: Math.round((h - cut) * at), w, h: cut };
}
