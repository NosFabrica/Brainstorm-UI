/**
 * How the tag lists (hooks/useTags: the catalogue, the picker's) are read: from the copy this
 * device kept while that is recent (lib/keptCatalogue), from a walk of the hub otherwise.
 *
 * A list is as old as the walk it came from, however it got here: that is what it is kept under,
 * and when it goes stale. One that wasn't whole has no such date, and nor has a list made from it.
 */
import type { QueryClient } from "@tanstack/react-query";
import { keptCatalogue } from "@/lib/keptCatalogue";
import type { PickerTag, TagSummary } from "@/services/tags";

export const TAG_INDEX = "tag-index";
export const TAG_PICKER = "tag-picker-options";
type List = typeof TAG_INDEX | typeof TAG_PICKER;

export const CATALOGUE_STALE_MS = 30 * 60_000;
/** How long the device's copy is waited for before the walk starts without it. */
const DEVICE_WAIT_MS = 300;

/** When the walk behind a list ended, by the list itself: its queries share no structure, which would copy it. */
const walkedAt = new WeakMap<object, number>();
export const walkOf = (tags: readonly TagSummary[]): number | undefined => walkedAt.get(tags);

/** What the reader published this visit: a walk begun before it may land without it. */
const ownWrites: Array<{ viewer: string; at: number; tag?: PickerTag }> = [];

/** The options both lists' queries share. */
export const catalogueOptions = {
  // Counted from the walk. A list older than that already when it was set stands in for a walk that failed.
  staleTime: ({ state }: { state: { data?: unknown; dataUpdatedAt: number } }): number => {
    const walked = walkedAt.get((state.data as object | undefined) ?? {});
    const age = walked === undefined ? 0 : state.dataUpdatedAt - walked;
    return age < CATALOGUE_STALE_MS ? CATALOGUE_STALE_MS - age : CATALOGUE_STALE_MS;
  },
  gcTime: 60 * 60_000,
  retry: 1,
  structuralSharing: false,
} as const;

function withTag<T extends TagSummary>(list: T[], tag: PickerTag): T[] {
  const next = list.some((t) => t.key === tag.key) ? list : [...list, tag as unknown as T];
  const walked = walkedAt.get(list);
  if (walked !== undefined) walkedAt.set(next, walked);
  return next;
}

/** The catalogue counts what people carry, so a tag made for posts is the picker's alone. */
const belongsIn = (list: unknown, tag: PickerTag): boolean => list === TAG_PICKER || tag.band === "profile";

/**
 * The list under `key`. The kept copy answers while its walk is recent, unless the query was
 * told to read again; an older one is shown until `read` lands, and stays if that came back
 * short of whole (`walked` undefined) with fewer tags. Only a whole list replaces it on the device.
 */
export async function readCatalogue<T extends TagSummary>(
  queryClient: QueryClient,
  key: readonly unknown[],
  read: () => Promise<{ tags: T[]; walked: number | undefined }>,
): Promise<T[]> {
  const startedAt = Date.now();
  const toldTo = queryClient.getQueryState(key)?.isInvalidated;
  const kept = keptCatalogue<T[]>(key);
  let landed = false;
  const shown = kept.held().then((copy) => {
    if (!copy) return undefined;
    walkedAt.set(copy.data, copy.savedAt);
    if (!landed && !queryClient.getQueryData(key))
      queryClient.setQueryData<T[]>(key, copy.data, { updatedAt: copy.savedAt });
    return copy;
  });
  const copy = await Promise.race([shown, new Promise<undefined>((r) => setTimeout(r, DEVICE_WAIT_MS))]);
  if (copy && !toldTo && startedAt - copy.savedAt < CATALOGUE_STALE_MS) return copy.data;

  const { tags, walked } = await read();
  landed = true;
  if (walked !== undefined) walkedAt.set(tags, walked);
  const since = ownWrites.filter((w) => w.viewer === key[1] && w.at >= startedAt);
  const fresh = since.reduce((list, { tag }) => (tag && belongsIn(key[0], tag) ? withTag(list, tag) : list), tags);
  if (walked !== undefined) {
    void kept.keep(fresh, since.length ? Math.min(walked, Date.now() - CATALOGUE_STALE_MS) : walked);
    return fresh;
  }
  await shown;
  const before = queryClient.getQueryData<T[]>(key);
  return before && before.length > fresh.length ? before : fresh;
}

/**
 * The reader published a tagging: `tag` is in their lists at once, on screen and on the device.
 * What it did to the counts waits for the next walk, so no kept copy is recent any more.
 */
export function noteOwnTagging(queryClient: QueryClient, viewer: string, tag?: PickerTag): void {
  ownWrites.push({ viewer, at: Date.now(), tag });
  for (const list of [TAG_INDEX, TAG_PICKER] satisfies List[]) {
    const add = <T extends TagSummary>(old: T[]) => (tag && belongsIn(list, tag) ? withTag(old, tag) : old);
    queryClient.setQueriesData<TagSummary[]>({ queryKey: [list, viewer] }, (old) => old && add(old));
    for (const observer of ["house", viewer])
      void keptCatalogue<TagSummary[]>([list, viewer, observer]).change(add, Date.now() - CATALOGUE_STALE_MS);
  }
}
