import { useCallback, useMemo } from "react";
import type { TagTarget } from "@/lib/tagTarget";
import { queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { keptCatalogue } from "@/lib/keptCatalogue";
import {
  fetchProfileTags,
  fetchTagDetail,
  fetchTagIndex,
  fetchPickerTags,
  isWholeCatalogue,
  fetchTagComments,
  fetchEventTags,
  fetchEventTagsBatch,
  fetchTagNotes,
  fetchMyAssertions,
  fetchPinnedTags,
  pinTag,
  unpinTag,
  publishTagComment,
  applyTagToProfile,
  applyTagToEvent,
  fetchTaggingHeaderFor,
  editTagDescription,
  predictedTagKey,
  type ApplyTagArgs,
  type ProfileTag,
  type ProfileTagsResult,
  type TagDetail,
  type TagSummary,
  type PickerTag,
  type TagComment,
  type NoteTagsResult,
  type TaggedNote,
  type MyAssertion,
  type PinnedTag,
} from "@/services/tags";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useActivePerspective } from "@/hooks/useActivePerspective";
import type { TrustObserver } from "@/services/tags";
import { taggingExtrasOf, type TaggingExtras } from "@/lib/taggingExtras";

/**
 * React Query bindings for decentralized tagging. Thin on purpose — the relay
 * work, trust resolution and classification all live in `services/tags.ts`.
 *
 * Query keys follow the existing profile convention (`["share-prefs", pubkey]`).
 */

/**
 * Whose trust graph decides which taggings count.
 *
 * Until #41 B1-proper this didn't exist: tags read one hardcoded relay + author
 * pair, so every viewer saw the same answer and the Brainstorm / My-perspective
 * toggle had no effect on them — while claiming, on `/how-tags-work`, that tags
 * are worked out from your point of view.
 *
 * Mirrors `useScorePov`'s rule (personalized only when signed in AND the store
 * says "mywot") without importing it, since that module pulls in dialog UI. The
 * store itself is the shared source of truth either way.
 *
 * MUST be part of every tag query key — otherwise flipping the toggle leaves the
 * previous perspective's answer cached on screen.
 */
export function useTagObserver(): TrustObserver {
  const [activePov] = useActivePerspective();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  return activePov === "mywot" && viewerPubkey ? viewerPubkey : "house";
}

export const profileTagsKey = (pubkey: string, viewerPubkey?: string, observer?: TrustObserver) =>
  ["profile-tags", pubkey, viewerPubkey ?? "anon", observer ?? "house"] as const;

/**
 * Every tag applied to one pubkey.
 *
 * Anon-safe by construction: this reads relays directly and never touches the
 * API client, so a logged-out visitor on `/p/:id` gets the same chips. The
 * viewer is part of the key because their own stances ride along in the result
 * and must not leak between accounts via a shared cache entry.
 */
export function useProfileTags(pubkey: string | undefined) {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  return useQuery<ProfileTagsResult>({
    queryKey: profileTagsKey(pubkey ?? "", viewerPubkey, observer),
    queryFn: () => fetchProfileTags(pubkey!, viewerPubkey, observer),
    enabled: !!pubkey,
    // Tags move slowly and every miss costs a relay round-trip on a page that
    // already opens ~25 queries.
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}

export const tagIndexKey = ["tag-index"] as const;

const CATALOGUE_STALE_MS = 30 * 60_000;

/**
 * A catalogue, read afresh, with the copy this device kept shown until it lands
 * (lib/keptCatalogue). The copy enters the query as old as it is, so nothing
 * takes it for a fresh answer. It stays if the fresh read came back short of
 * whole (a relay out, a page lost) with fewer tags than it has; only a whole
 * one replaces it on the device.
 */
async function readCatalogue<T extends TagSummary>(
  queryClient: QueryClient,
  key: readonly unknown[],
  read: () => Promise<T[]>,
): Promise<T[]> {
  const kept = keptCatalogue<T[]>(key);
  let landed = false;
  const shown = kept.held().then((copy) => {
    if (copy && !landed && !queryClient.getQueryData(key))
      queryClient.setQueryData<T[]>(key, copy.data, { updatedAt: copy.savedAt });
  });
  const fresh = await read();
  landed = true;
  if (isWholeCatalogue(fresh)) {
    void kept.keep(fresh);
    return fresh;
  }
  await shown;
  const before = queryClient.getQueryData<T[]>(key);
  return before && before.length > fresh.length ? before : fresh;
}

/** The viewer is in the key because their OWN tags are never hidden: two accounts can see different catalogues. */
function tagIndexQuery(queryClient: QueryClient, viewerPubkey: string | undefined, observer: TrustObserver) {
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- queryClient is the provider's cache, not an input
  return queryOptions<TagSummary[]>({
    queryKey: [...tagIndexKey, viewerPubkey ?? "anon", observer],
    queryFn: ({ queryKey }) => readCatalogue(queryClient, queryKey, () => fetchTagIndex(viewerPubkey, observer)),
    staleTime: CATALOGUE_STALE_MS,
    gcTime: 60 * 60_000,
    retry: 1,
  });
}

/**
 * The whole tag catalogue, most-used first. Backs the `/tags` browse page and
 * the tag matches in search.
 *
 * Cached hard on purpose: it pages through the entire assertion history, so it
 * is the most expensive read here by far — and the answer barely moves. Search
 * filters this in memory rather than hitting relays per keystroke.
 */
export function useTagIndex(enabled = true) {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  return useQuery({ ...tagIndexQuery(queryClient, viewerPubkey, observer), enabled });
}

/**
 * Everything the "tag a person" picker can offer, banded by applicability:
 * tags that describe people lead, tags the split says are for notes follow.
 * Banded from the same catalogue `useTagIndex` reads, so the two walk once.
 *
 * `isFetching` over a list already shown means it may be missing a tag made
 * since: offer nothing as new until it is done.
 */
export function usePickerTags(enabled = true) {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  // eslint-disable-next-line @tanstack/query/exhaustive-deps -- queryClient is the provider's cache, not an input
  return useQuery<PickerTag[]>({
    queryKey: ["tag-picker-options", viewerPubkey ?? "anon", observer],
    queryFn: ({ queryKey }) =>
      readCatalogue(queryClient, queryKey, () =>
        fetchPickerTags(viewerPubkey, observer, () =>
          queryClient.fetchQuery(tagIndexQuery(queryClient, viewerPubkey, observer)),
        ),
      ),
    enabled,
    staleTime: CATALOGUE_STALE_MS,
    gcTime: 60 * 60_000,
    retry: 1,
  });
}

export const tagCommentsKey = (authorPubkey: string, slug: string) => ["tag-comments", authorPubkey, slug] as const;

/** Comments on a tag. Anon-readable like everything else here. */
export function useTagComments(authorPubkey: string | undefined, slug: string | undefined) {
  return useQuery<TagComment[]>({
    queryKey: tagCommentsKey(authorPubkey ?? "", slug ?? ""),
    queryFn: () => fetchTagComments(authorPubkey!, slug!),
    enabled: !!authorPubkey && !!slug,
    staleTime: 2 * 60_000,
    retry: 1,
  });
}

/**
 * Post a comment. Optimistic, because a comment you typed vanishing for two
 * seconds while relays settle reads as a failure.
 */
export function usePostTagComment(authorPubkey: string | undefined, slug: string | undefined) {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const key = tagCommentsKey(authorPubkey ?? "", slug ?? "");

  return useMutation({
    mutationFn: (content: string) => publishTagComment(authorPubkey!, slug!, content),
    onMutate: async (content) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<TagComment[]>(key);
      if (viewerPubkey) {
        queryClient.setQueryData<TagComment[]>(key, [
          {
            id: `pending-${Date.now()}`,
            author: viewerPubkey,
            content: content.trim(),
            createdAt: Math.floor(Date.now() / 1000),
            tags: [],
          },
          ...(previous ?? []),
        ]);
      }
      return { previous };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous !== undefined) queryClient.setQueryData(key, ctx.previous);
    },
    onSuccess: () => {
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: key }), 2500);
    },
  });
}

export const tagDetailKey = (authorPubkey: string, slug: string, viewerPubkey?: string, observer?: TrustObserver) =>
  ["tag-detail", authorPubkey, slug, viewerPubkey ?? "anon", observer ?? "house"] as const;

/**
 * Everyone carrying one tag — the read behind `/tags/:author/:slug`.
 *
 * Anon-safe for the same reason as `useProfileTags`: relays only. The viewer
 * isn't in the key because this view has no per-viewer component; what it shows
 * is the same for everyone under the configured POV.
 */
export function useTagDetail(authorPubkey: string | undefined, slug: string | undefined) {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  return useQuery<TagDetail>({
    queryKey: tagDetailKey(authorPubkey ?? "", slug ?? "", viewerPubkey, observer),
    queryFn: () => fetchTagDetail(authorPubkey!, slug!, viewerPubkey, observer),
    enabled: !!authorPubkey && !!slug,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}

/**
 * Change a tag's description, as its creator (services/tags `editTagDescription`).
 *
 * The page it is saved from shows the new words at once: every cached reading
 * of this tag, whoever's lens it was read through, takes them. The lists that
 * print a tag's meaning (the pickers, chips' tooltips) read again.
 */
export function useEditTagDescription(authorPubkey: string | undefined, slug: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (description: string) => editTagDescription(slug!, description),
    onSuccess: ({ description }) => {
      queryClient.setQueriesData<TagDetail>({ queryKey: ["tag-detail", authorPubkey, slug] }, (old) =>
        old ? { ...old, tag: { ...old.tag, description } } : old,
      );
      for (const key of ["tag-picker-options", "tag-index", "profile-tags", "event-tags"]) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
    },
  });
}

export const eventTagsKey = (eventId: string, viewerPubkey?: string, observer?: TrustObserver) =>
  ["event-tags", eventId, viewerPubkey ?? "anon", observer ?? "house"] as const;
// The coordinate, when there is one, rides after these so the key's prefix — what
// `useApplyEventTag` invalidates — is unchanged.

/**
 * Every tag applied to one note (rung C2).
 *
 * Anon-safe like the profile read. The viewer is part of the key because their
 * own stances ride along and must not leak between accounts via a shared entry.
 */
export function useEventTags(eventId: string | undefined, address?: string) {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  return useQuery<NoteTagsResult>({
    // An addressable event's coordinate: read its taggings by it too (#334).
    queryKey: [...eventTagsKey(eventId ?? "", viewerPubkey, observer), address ?? null],
    queryFn: () => fetchEventTags(eventId!, viewerPubkey, observer, address),
    enabled: !!eventId,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}

/**
 * Tags for a whole page of notes in one relay round-trip.
 *
 * The batched form is what ACCEPTANCE C2 actually requires — "reads over a list
 * of N events issue batched queries … no per-event REQ storm" — so any surface
 * rendering more than one note must use this rather than `useEventTags` per
 * card. Returns a map keyed by event id; ids with no tags are absent.
 *
 * The key joins the ids so a page whose note list grows (load-more) refetches
 * once for the new set rather than per note.
 */
export function useEventTagsBatch(eventIds: string[]) {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const ids = useMemo(() => Array.from(new Set(eventIds.filter(Boolean))).sort(), [eventIds]);
  const observer = useTagObserver();
  return useQuery<Map<string, NoteTagsResult>>({
    queryKey: ["event-tags-batch", ids.join(","), viewerPubkey ?? "anon", observer],
    queryFn: () => fetchEventTagsBatch(ids, viewerPubkey, observer),
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}

/**
 * Everything the viewer has claimed, about people and notes alike.
 *
 * Signed-in only — there is no "mine" without a viewer. Cached loosely: this
 * pages the viewer's whole assertion history, and the answer barely moves.
 */
export function useMyAssertions() {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  return useQuery<MyAssertion[]>({
    queryKey: ["my-assertions", viewerPubkey ?? "anon"],
    queryFn: () => fetchMyAssertions(viewerPubkey!),
    enabled: !!viewerPubkey,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}

/** The viewer's pinned tags. Off unless `TAG_PINS_ENABLED` — see the config. */
export function usePinnedTags(enabled = true) {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  return useQuery<PinnedTag[]>({
    queryKey: ["pinned-tags", viewerPubkey ?? "anon"],
    queryFn: () => fetchPinnedTags(viewerPubkey!),
    enabled: enabled && !!viewerPubkey,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/**
 * Pin or unpin. Not optimistic: pinning is a publish and unpinning is a
 * deletion, and showing either as done before the relay accepted it would be
 * claiming something we don't know.
 */
export function useTogglePin() {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;

  return useMutation({
    mutationFn: (args: { authorPubkey: string; slug: string; tagEventId: string } | { pinEventId: string }) =>
      "pinEventId" in args ? unpinTag(args.pinEventId) : pinTag(args),
    onSuccess: () => {
      const key = ["pinned-tags", viewerPubkey ?? "anon"];
      void queryClient.invalidateQueries({ queryKey: key });
      // Relays settle a beat after the publish resolves — and a deletion needs
      // longer to propagate than a write does.
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: key }), 2500);
    },
  });
}

export const tagNotesKey = (authorPubkey: string, slug: string, viewerPubkey?: string, observer?: TrustObserver) =>
  ["tag-notes", authorPubkey, slug, viewerPubkey ?? "anon", observer ?? "house"] as const;

/**
 * Every note carrying one tag — the other half of what Floor D wants on a tag
 * page. Most tags have none, and that's the normal case rather than an error:
 * a tag only becomes note-taggable once somebody mints its tagging header.
 */
export function useTagNotes(authorPubkey: string | undefined, slug: string | undefined) {
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  return useQuery<TaggedNote[]>({
    queryKey: tagNotesKey(authorPubkey ?? "", slug ?? "", viewerPubkey, observer),
    queryFn: () => fetchTagNotes(authorPubkey!, slug!, viewerPubkey, observer),
    enabled: !!authorPubkey && !!slug,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    retry: 1,
  });
}

/**
 * Apply, dispute or mint a tag on a note.
 *
 * Deliberately NOT optimistic, unlike the profile equivalent. Applying a tag to
 * a note can be three publishes (tag-element → tagging header → assertion) and
 * the SDK reports partial failure in `failedAt`; painting a chip before we know
 * the assertion landed would be claiming something we don't know. The refetch
 * below is the honest version, and the caller shows pending state meanwhile.
 */
export function useApplyEventTag(eventId: string | undefined, relayHint?: string, target?: TagTarget) {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();

  return useMutation({
    mutationFn: (args: {
      tag: { authorPubkey: string; slug: string } | { name: string; description?: string };
      polarity?: 1 | -1;
      /** What the tag's tagging header lets a tagging say besides, filled (`useTaggingExtras`). */
      extraTags?: string[][];
    }) =>
      applyTagToEvent({
        tag: args.tag,
        // An addressable event by its coordinate, a note by its id (#334).
        target: target ?? { id: eventId! },
        relayHint,
        polarity: args.polarity ?? 1,
        extraTags: args.extraTags,
      }),
    onSuccess: () => {
      // Same key the read uses, observer included — invalidating the default
      // "house" entry while the viewer is in personalized mode would leave the
      // tag they just applied missing until the next reload.
      const key = eventTagsKey(eventId ?? "", viewerPubkey, observer);
      void queryClient.invalidateQueries({ queryKey: key });
      // Relays settle a beat after the publish resolves; one delayed re-read
      // stops a just-applied tag from appearing to not have worked.
      setTimeout(() => void queryClient.invalidateQueries({ queryKey: key }), 2500);
      // The tag's own page now lists this note.
      void queryClient.invalidateQueries({ queryKey: ["tag-notes"] });
    },
  });
}

/** The query `useTaggingExtras` runs, for a caller that has to wait for it (`queryClient.fetchQuery`). */
export const taggingExtrasQuery = ({ authorPubkey, slug }: { authorPubkey: string; slug: string }) => ({
  queryKey: ["tagging-extras", authorPubkey, slug] as const,
  queryFn: async () => taggingExtrasOf(await fetchTaggingHeaderFor({ authorPubkey, slug })),
  staleTime: 10 * 60_000,
  gcTime: 30 * 60_000,
});

/**
 * What a tagging of `tag` may say besides (lib/taggingExtras), from the
 * tagging header it will be filed under: News's areas. Off while `tag` is
 * null, so a picker asks only for the tag in hand.
 */
/** `useTaggingExtras` for a caller that has to wait for the answer: the picker, after a tag is confirmed. */
export function useLoadTaggingExtras() {
  const queryClient = useQueryClient();
  return useCallback(
    (tag: { authorPubkey: string; slug: string }) => queryClient.fetchQuery(taggingExtrasQuery(tag)),
    [queryClient],
  );
}

export function useTaggingExtras(tag: { authorPubkey: string; slug: string } | null | undefined) {
  return useQuery<TaggingExtras>({
    ...taggingExtrasQuery(tag ?? { authorPubkey: "", slug: "" }),
    enabled: !!tag?.authorPubkey && !!tag?.slug,
  });
}

/**
 * Vote on someone carrying a tag, or add yourself to it, from the tag page.
 *
 * The tag page is where people arrive — from search, from a chip, from a shared
 * link — so making them navigate to a profile to act was the main thing
 * standing between "I see this list" and "I'm on this list". Web-of-trust only
 * does its job if people actually assert; this removes the detour.
 *
 * Optimistic on the tag-detail query rather than the profile one, since that's
 * what's on screen. The profile chips get invalidated too, because the same
 * assertion changes both views.
 */
export function useTagVote(authorPubkey: string | undefined, slug: string | undefined) {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  const key = tagDetailKey(authorPubkey ?? "", slug ?? "", viewerPubkey, observer);

  return useMutation({
    mutationFn: ({ targetPubkey, polarity }: { targetPubkey: string; polarity: 1 | -1 }) =>
      applyTagToProfile({
        tag: { authorPubkey: authorPubkey!, slug: slug! },
        targetPubkey,
        polarity,
      }),

    onMutate: async ({ targetPubkey, polarity }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<TagDetail>(key);
      if (!viewerPubkey || !previous) return { previous };

      const stance = polarity === 1 ? ("apply" as const) : ("dispute" as const);
      const isSelf = targetPubkey === viewerPubkey;
      const existing = previous.carriers.find((c) => c.pubkey === targetPubkey);

      const carriers = existing
        ? previous.carriers.map((c) => {
            if (c.pubkey !== targetPubkey) return c;
            if (c.myStance === stance) return c;
            // Move our single vote between the buckets rather than adding a
            // fresh one — we may already be among this person's vouchers.
            const wasApply = c.myStance === "apply";
            const wasDispute = c.myStance === "dispute";
            const selfShift = isSelf
              ? { selfDeclared: stance === "apply", subjectDisagreed: stance === "dispute" }
              : {};
            return {
              ...c,
              ...selfShift,
              applications: isSelf
                ? c.applications
                : Math.max(0, c.applications + (stance === "apply" ? 1 : wasApply ? -1 : 0)),
              disputes: isSelf
                ? c.disputes
                : Math.max(0, c.disputes + (stance === "dispute" ? 1 : wasDispute ? -1 : 0)),
              asserters: isSelf
                ? c.asserters
                : stance === "apply"
                  ? Array.from(new Set([...c.asserters, viewerPubkey]))
                  : c.asserters.filter((a) => a !== viewerPubkey),
              myStance: stance,
            };
          })
        : [
            ...previous.carriers,
            {
              pubkey: targetPubkey,
              applications: isSelf || stance === "dispute" ? 0 : 1,
              disputes: 0,
              asserters: isSelf || stance === "dispute" ? [] : [viewerPubkey],
              selfDeclared: isSelf && stance === "apply",
              subjectDisagreed: isSelf && stance === "dispute",
              myStance: stance,
              // Just now, by definition — this is the newest assertion there is.
              addedAt: Math.floor(Date.now() / 1000),
            },
          ];

      queryClient.setQueryData<TagDetail>(key, {
        ...previous,
        // Mirror the read's rule so a withdrawn vote doesn't leave a ghost row.
        carriers: carriers.filter((c) => c.applications - c.disputes > 0 || c.selfDeclared || !!c.myStance),
      });
      return { previous };
    },

    onError: (_e, _v, ctx) => {
      if (ctx?.previous !== undefined) queryClient.setQueryData(key, ctx.previous);
    },

    onSuccess: (_r, { targetPubkey }) => {
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: key });
        void queryClient.invalidateQueries({ queryKey: ["profile-tags", targetPubkey] });
        void queryClient.invalidateQueries({ queryKey: tagIndexKey });
      }, 2500);
    },
  });
}

export interface ApplyTagVariables extends Omit<ApplyTagArgs, "targetPubkey"> {
  /**
   * The label the user actually clicked, for the optimistic chip only.
   *
   * Without it, reusing an existing tag renders its slug ("author") for the
   * couple of seconds before the refetch resolves the real display name
   * ("Author") — a visible case-flip on the chip the user just added.
   */
  displayName?: string;
}

/**
 * Offer a tag the viewer just applied in the picker and search right away.
 *
 * Inserts only when the catalogue lacks it — counts on tags already listed wait
 * for the next refetch. No refetch here: the catalogue walks the whole hub, and
 * our own events already reach the next one via the event store.
 */
function addToCatalogues(
  queryClient: ReturnType<typeof useQueryClient>,
  viewerPubkey: string,
  args: ApplyTagVariables,
): void {
  const minted = "name" in args.tag ? args.tag : null;
  const ref = minted ? null : (args.tag as { authorPubkey: string; slug: string });
  const authorPubkey = minted ? viewerPubkey : ref!.authorPubkey;
  const tagKey = minted ? predictedTagKey(minted.name, viewerPubkey) : `${ref!.authorPubkey}|${ref!.slug}`;
  const entry: TagSummary = {
    key: tagKey,
    authorPubkey,
    slug: tagKey.slice(tagKey.indexOf("|") + 1),
    name: args.displayName || (minted ? minted.name : ref!.slug),
    description: minted?.description,
    people: 1,
    vouches: 1,
    sharesName: 1,
    // Unknown for someone else's tag until the refetch checks its creator.
    unverified: authorPubkey !== viewerPubkey,
  };

  queryClient.setQueriesData<TagSummary[]>({ queryKey: [...tagIndexKey, viewerPubkey] }, (old) =>
    old && !old.some((t) => t.key === tagKey) ? [...old, entry] : old,
  );
  queryClient.setQueriesData<PickerTag[]>({ queryKey: ["tag-picker-options", viewerPubkey] }, (old) =>
    old && !old.some((t) => t.key === tagKey) ? [...old, { ...entry, band: "profile" }] : old,
  );
}

/**
 * Apply a tag, showing it immediately.
 *
 * The optimistic chip is keyed exactly as the refetched one will be
 * (`<tagAuthor>|<slug>`), so when the real data lands it replaces the placeholder
 * instead of appearing beside it. On failure we roll back to the exact snapshot
 * rather than refetching — a relay that just rejected a write is unlikely to
 * answer a read any better, and the user should see their old state restored,
 * not a spinner.
 */
export function useApplyTag(targetPubkey: string | undefined) {
  const queryClient = useQueryClient();
  const viewerPubkey = useActiveAccountDisplay()?.pubkey;
  const observer = useTagObserver();
  const key = profileTagsKey(targetPubkey ?? "", viewerPubkey, observer);

  return useMutation({
    mutationFn: ({ displayName: _ignored, ...args }: ApplyTagVariables) =>
      applyTagToProfile({ ...args, targetPubkey: targetPubkey! }),

    onMutate: async (args) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<ProfileTagsResult>(key);
      if (!viewerPubkey) return { previous };

      // Narrow inline: which arm of the union we're on decides both the key and
      // the display name, and a boolean flag wouldn't carry the narrowing.
      const minted = "name" in args.tag ? args.tag : null;
      const existingRef = minted ? null : (args.tag as { authorPubkey: string; slug: string });
      const optimisticKey = minted
        ? predictedTagKey(minted.name, viewerPubkey)
        : `${existingRef!.authorPubkey}|${existingRef!.slug}`;
      const stance = (args.polarity ?? 1) === 1 ? "apply" : "dispute";

      queryClient.setQueryData<ProfileTagsResult>(key, (old) => {
        const base: ProfileTagsResult = old ?? {
          tags: [],
          mine: [],
          trustUnverified: false,
          viewerUnscored: false,
        };
        const existing = base.tags.find((t) => t.key === optimisticKey);

        // Move OUR one vote between the buckets. The counts are distinct
        // asserters and we are exactly one of them, so a stance flip is -1 here
        // and +1 there — not a fresh +1, which would double-count us.
        //
        // If the POV doesn't count this viewer, the refetch corrects the number
        // a couple of seconds later. Since #41 B1 that is the COMMON case, not a
        // rare one — most accounts have no published score. We still show the
        // optimistic +1 rather than nothing: the act did happen, it is on the
        // relay, and `viewerUnscored` is what explains its reach.
        const tags: ProfileTag[] = existing
          ? base.tags.map((t) => {
              if (t.key !== optimisticKey) return t;
              if (t.myStance === stance) return t; // re-stating the same thing
              const wasApply = t.myStance === "apply";
              const wasDispute = t.myStance === "dispute";
              return {
                ...t,
                applications: Math.max(0, t.applications + (stance === "apply" ? 1 : wasApply ? -1 : 0)),
                disputes: Math.max(0, t.disputes + (stance === "dispute" ? 1 : wasDispute ? -1 : 0)),
                myStance: stance,
              };
            })
          : [
              ...base.tags,
              {
                key: optimisticKey,
                authorPubkey: minted ? viewerPubkey : existingRef!.authorPubkey,
                slug: optimisticKey.split("|")[1],
                name: args.displayName || (minted ? minted.name : existingRef!.slug),
                applications: stance === "apply" ? 1 : 0,
                disputes: stance === "dispute" ? 1 : 0,
                // No name collision until the refetch says otherwise; another
                // author's same-named tag can only be found on the relays.
                sharesName: 1,
                // Optimistically we know only our own act. Who else vouched
                // comes back with the refetch — guessing would flash a wrong
                // label. Our own assertion counts like anyone else's, including
                // when we're tagging ourselves.
                asserters: stance === "apply" ? [viewerPubkey] : [],
                selfDeclared: viewerPubkey === targetPubkey && stance === "apply",
                subjectDisagreed: viewerPubkey === targetPubkey && stance === "dispute",
                counted: stance === "apply",
                // You just did this, so it's as new as it gets — and it's your
                // own act, which the "someone tagged you" module filters out.
                addedAt: Math.floor(Date.now() / 1000),
                myStance: stance,
                // Still on its way to the relays; the chip says so until they answer.
                pending: true,
              },
            ];

        return {
          // Mirror the read's own rule (`fetchProfileTags` drops tags with no
          // applications). Disagreeing with a tag only you had vouched for makes
          // the chip go away now and stay away, instead of lingering at zero
          // until the refetch removes it.
          tags: tags.filter((t) => t.applications > 0),
          mine: [...base.mine.filter((m) => m.key !== optimisticKey), { key: optimisticKey, stance }],
          trustUnverified: base.trustUnverified,
          viewerUnscored: base.viewerUnscored,
        };
      });

      return { previous };
    },

    onError: (_err, _args, context) => {
      if (context?.previous !== undefined) queryClient.setQueryData(key, context.previous);
    },

    // Relays need a moment to serve back what we just published; refetching
    // instantly tends to return the pre-publish state and clobber the
    // optimistic chip. Settle first, then reconcile — but the chip stops
    // saying "publishing" the moment a relay has it.
    onSuccess: (_result, args) => {
      queryClient.setQueryData<ProfileTagsResult>(key, (old) =>
        old ? { ...old, tags: old.tags.map((t) => (t.pending ? { ...t, pending: false } : t)) } : old,
      );
      if (viewerPubkey && (args.polarity ?? 1) === 1) {
        addToCatalogues(queryClient, viewerPubkey, args);
      }
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: key });
      }, 2500);
    },
  });
}
