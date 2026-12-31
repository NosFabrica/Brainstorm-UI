/**
 * The files on their way into a post on the Create page: made ready on the device (services/postFiles),
 * signed for once, sent to the server that checks them, and kept with the draft. Leaving the page
 * doesn't stop them, so they are held here and not in it.
 */
import { useSyncExternalStore } from "react";
import { activeAccount } from "@/accounts/signing";
import { accountKey } from "@/lib/accountStorage";
import { keepPostDraft, postDraft, postDrafts } from "@/lib/postDrafts";
import { fileKindOf, takenIn, type FileKind, type PostAs, type PostFile } from "@/lib/postFiles";
import { deleteFiles, leaveToSend, sendFile } from "@/services/fileServer";
import { makeFile, type MadeFile } from "@/services/postFiles";

export interface Coming {
  id: string;
  kind: FileKind;
  name: string;
  /** Where the device shows it from. */
  preview: string;
  stage: "making" | "sending" | "failed";
  /** How much of it has gone, from 0 to 1. */
  far: number;
  /** Why it wasn't added, for the writer. */
  why?: string;
}

interface Held extends Coming {
  file: File;
  stop: AbortController;
}
/** `as`: what it is being made as by the time the first of its files is kept. */
type Draft = { id: string; as?: () => PostAs };

const NONE: Held[] = [];
const all = new Map<string, Held[]>();
const listeners = new Set<() => void>();
/** What was sent from this device, by where it went: shown from here, with nothing to load again. */
const here = new Map<string, string>();
let count = 0;

export const comingOf = (draft: string): Coming[] => all.get(draft) ?? NONE;
export const shownAt = (url: string): string => here.get(url) ?? url;

const isBusy = () => [...all.values()].flat().some((c) => c.stage !== "failed");
const warn = (e: BeforeUnloadEvent) => e.preventDefault();

function put(draft: string, items: Held[]): void {
  if (items.length) all.set(draft, items);
  else all.delete(draft);
  // Closing the tab would lose them; leaving the page doesn't.
  window[isBusy() ? "addEventListener" : "removeEventListener"]("beforeunload", warn as EventListener);
  listeners.forEach((changed) => changed());
}
const set = (draft: string, id: string, part: Partial<Coming>) =>
  put(
    draft,
    (all.get(draft) ?? NONE).map((c) => (c.id === id ? { ...c, ...part } : c)),
  );
const take = (draft: string, id: string) =>
  put(
    draft,
    (all.get(draft) ?? NONE).filter((c) => c.id !== id),
  );

export function useComing(draft: string): Coming[] {
  return useSyncExternalStore(
    (changed) => {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    () => comingOf(draft),
  );
}

/** Adds them to the draft, begun with them where there is none yet. They have been found to fit (`whyNotIn`). */
export function addFiles(me: string, draft: Draft, files: File[]): void {
  const items = files.map((file): Held => ({
    id: `file${++count}`,
    kind: fileKindOf(file) ?? "photo",
    name: file.name,
    preview: URL.createObjectURL(file),
    stage: "making",
    far: 0,
    file,
    stop: new AbortController(),
  }));
  put(draft.id, [...(all.get(draft.id) ?? NONE), ...items]);
  void bring(me, draft, items);
}

/** Those that weren't added. */
export function tryAgain(me: string, draft: Draft): void {
  const items = (all.get(draft.id) ?? NONE).filter((c) => c.stage === "failed");
  items.forEach((c) => set(draft.id, c.id, { stage: "making", far: 0, why: undefined }));
  void bring(me, draft, items);
}

export function stopFile(draft: string, id: string): void {
  const item = all.get(draft)?.find((c) => c.id === id);
  if (!item) return;
  item.stop.abort();
  URL.revokeObjectURL(item.preview);
  take(draft, id);
}

export const stopFiles = (draft: string): void => [...comingOf(draft)].forEach((c) => stopFile(draft, c.id));

const NAMES: Record<FileKind, [one: string, more: string]> = {
  photo: ["a photo", "photos"],
  video: ["a video", "videos"],
  audio: ["audio", "audio files"],
};
const saysOf = (items: Held[]) => {
  const [one, more] = items.every((c) => c.kind === items[0].kind) ? NAMES[items[0].kind] : ["a file", "files"];
  return `Upload ${items.length > 1 ? `${items.length} ${more}` : one}`;
};
const whyOf = (e: unknown) => (e instanceof Error && e.message ? e.message : "It wasn't added. Try again.");

async function bring(me: string, draft: Draft, items: Held[]): Promise<void> {
  const fail = (item: Held, e: unknown) => {
    if (!item.stop.signal.aborted) set(draft.id, item.id, { stage: "failed", why: whyOf(e) });
  };
  const ready: { item: Held; made: MadeFile }[] = [];
  // One at a time: a phone has room for one large photo opened up, not ten.
  for (const item of items) {
    try {
      if (!item.stop.signal.aborted) ready.push({ item, made: await makeFile(item.file, item.kind) });
    } catch (e) {
      fail(item, e);
    }
  }
  const going = ready.filter(({ item }) => !item.stop.signal.aborted);
  if (!going.length) return;
  let leave: string;
  let hashes: string[];
  try {
    if (activeAccount()?.pubkey !== me) throw new Error("You're using another account now. Switch back to add it.");
    ({ leave, hashes } = await leaveToSend(
      going.flatMap(({ made }) => (made.still ? [made.blob, made.still] : [made.blob])),
      saysOf(going.map(({ item }) => item)),
    ));
  } catch (e) {
    return going.forEach(({ item }) => fail(item, e));
  }
  let nth = 0;
  for (const { item, made } of going) {
    const hash = hashes[nth++];
    const stillHash = made.still && hashes[nth++];
    const { signal } = item.stop;
    if (signal.aborted) continue;
    try {
      set(draft.id, item.id, { stage: "sending" });
      const cover = made.still &&
        stillHash && { url: await sendFile(made.still, { leave, what: "photo", signal }), hash: stillHash };
      const url = await sendFile(made.blob, {
        leave,
        what: item.kind,
        signal,
        onFar: (far) => set(draft.id, item.id, { far }),
      });
      const { size, secs, type } = made;
      const file: PostFile = {
        kind: item.kind,
        url,
        type,
        hash,
        alt: "",
        ...(size && { size }),
        ...(secs && { secs }),
        ...(cover && { cover }),
      };
      // Stopped as it arrived.
      if (signal.aborted) letGoOf(me, [file]);
      else {
        keepWith(me, draft, file);
        here.set(url, item.preview);
        take(draft.id, item.id);
      }
    } catch (e) {
      fail(item, e);
    }
  }
}

function keepWith(me: string, { id, as }: Draft, file: PostFile): void {
  const was = postDraft(me, id);
  const files = takenIn(was?.files ?? [], file);
  const made = as?.() ?? "post";
  const begun = { text: "", people: [], ...(made !== "post" && { as: made }) };
  if (!keepPostDraft(me, { ...begun, ...was, id, files }))
    throw new Error("This browser's storage is full, so it wasn't added.");
  letGoOf(
    me,
    (was?.files ?? []).filter((f) => !files.includes(f)),
  );
}

const hashesOf = (files: PostFile[]) => files.flatMap((f) => (f.cover ? [f.hash, f.cover.hash] : [f.hash]));

/** Another of a video's stills for its cover. Throws, in words for the writer. */
export async function setCover(me: string, id: string, video: PostFile, still: Blob): Promise<void> {
  if (activeAccount()?.pubkey !== me) throw new Error("You're using another account now. Switch back to change it.");
  const { leave, hashes } = await leaveToSend([still], "Upload a video's cover");
  const [hash] = hashes;
  if (hash === video.cover?.hash) return;
  const url = await sendFile(still, { leave, what: "photo" });
  const was = postDraft(me, id);
  // Taken out, or discarded, meanwhile.
  if (!was?.files?.some((f) => f.hash === video.hash)) return askToDelete(me, [hash]);
  const files = was.files.map((f) => (f.hash === video.hash ? { ...f, cover: { url, hash } } : f));
  if (!keepPostDraft(me, { ...was, files })) throw new Error("This browser's storage is full, so it wasn't changed.");
  if (video.cover) askToDelete(me, [video.cover.hash]);
}

/** Lets go of files taken out of a draft, or discarded with it. Whether the server deletes them is its own to say. */
export function letGoOf(me: string, files: PostFile[]): void {
  askToDelete(me, hashesOf(files));
}

/** Not what another draft still has, nor what is in something published. */
function askToDelete(me: string, hashes: string[]): void {
  const needed = new Set([...postDrafts(me).flatMap((d) => hashesOf(d.files ?? [])), ...outOf(me)]);
  const gone = hashes.filter((hash) => !needed.has(hash));
  if (gone.length) void deleteFiles(gone);
}

const outRowOf = (me: string) => accountKey("brainstorm_files_out", me);
const OUT_MOST = 1000;

function outOf(me: string): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(outRowOf(me)) ?? "[]") as unknown;
    return Array.isArray(kept) ? kept : [];
  } catch {
    return [];
  }
}

/**
 * They are going out, so they are never deleted from here again, whatever other draft has them. Said
 * before they are published: a post may be out with no relay having said so. False takes it back.
 */
export function goingOut(me: string, files: PostFile[], going = true): void {
  if (!files.length) return;
  const these = new Set(hashesOf(files));
  const others = outOf(me).filter((hash) => !these.has(hash));
  try {
    localStorage.setItem(outRowOf(me), JSON.stringify([...(going ? these : []), ...others].slice(0, OUT_MOST)));
  } catch {
    // Out of room.
  }
}
