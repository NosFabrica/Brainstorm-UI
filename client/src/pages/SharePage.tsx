import { lazy, Suspense, useMemo, useState, useEffect, useRef } from "react";
import { CompromisedWatermark, WATERMARK_HOST } from "@/components/compromised/CompromisedWatermark";
import { useRoute, useLocation, Link, Redirect } from "wouter";
import { useRecentByKinds } from "@/hooks/useRecentByKinds";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import { useLiveProfiles } from "@/hooks/useLiveProfile";
import { useQuery } from "@tanstack/react-query";
import {
  MessageSquare,
  Image as ImageIcon,
  FileText,
  ArrowRight,
  Wifi,
  Headphones,
  Radio,
  AlertTriangle,
  ShieldAlert,
  CalendarDays,
  Copy,
  Check,
  SlidersHorizontal,
  UserPlus,
  FileQuestion,
  Hash,
  Newspaper,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { EmojiText } from "@/components/ui/custom-emoji";
import { decodeShareId, npubFromPubkey, eventPath, READER_KINDS } from "@/lib/shareId";
import { relativeTime } from "@/lib/relativeTime";
import { publicOrigin } from "@/lib/publicOrigin";
import { scopedSearchHref } from "@/lib/searchSyntax";
import { mergeArtistAudio } from "@/lib/wavlake";
import { profileLiveStreams, profileTracks } from "@/lib/profileShelves";
import { useArtistCatalogue } from "@/hooks/useArtistCatalogue";
import { wavlakeSongHref } from "@/lib/upNext";
import { WavlakeSongCard } from "@/components/search/cards";
import { useCopied } from "@/hooks/useCopied";
import { useActiveAccount } from "applesauce-react/hooks";
import {
  fetchLiveStreams,
  fetchEventsByIds,
  fetchOutboxRelayList,
  fetchProfilePrefs,
  PROFILE_PREFS_D_TAG,
  publishProfilePrefs,
} from "@/services/nostr";
import { useLiveProfile } from "@/hooks/useLiveProfile";
import { externalIdentitiesOf } from "@/lib/profileContent";
import { dedupeRelays, parseRelayList } from "@/lib/relayRouting";
import { parseIdentities } from "@/lib/externalIdentity";
import { ProfileDetails } from "@/components/share/ProfileDetails";
import { FollowedByRow } from "@/components/share/FollowedByRow";
import { TrustReviews } from "@/components/share/TrustReviews";
import { PanelIdentityChip } from "@/components/search/EndorsementLine";
import { usePersonEndorsements } from "@/hooks/usePersonEndorsements";
import { mentionPubkeysFromContent, type MinimalEvent } from "@/lib/noteRefs";
import { useNoteRefs } from "@/hooks/useNoteRefs";
import { ShareNoteCard } from "@/components/share/ShareNoteCard";
import { TopStories, TopicStories } from "@/components/share/NoteStories";
import { layoutNotes, planNoteTopics, topicSearchWords, NOTE_TOPICS_WINDOW, type NoteTopic } from "@/lib/noteTopics";
import { EmbeddedArticleCard } from "@/components/share/EmbeddedArticleCard";
import { EmbeddedTrackCard } from "@/components/share/EmbeddedTrackCard";
import { setPlaylist } from "@/lib/audioPlayer";
import { ShareNavProvider } from "@/components/share/ShareNavContext";
import { TopicChips } from "@/components/share/TopicChips";
import { ProfileTagChips } from "@/components/share/ProfileTagChips";
import { useEventTagsBatch } from "@/hooks/useTags";
import { LegacyRolePrompt } from "@/components/share/LegacyRolePrompt";
import { ProfileBio } from "@/components/share/ProfileBio";
import liveDefault from "@/assets/live-default.webp";
import { PinIcon } from "@/components/PinIcon";
import { parseCalendarEvent } from "@/lib/calendarEvent";
import { videoItemOf, type VideoItem } from "@/components/share/VideoGrid";
import { VideosBlock } from "@/components/share/VideosBlock";
import { EventRow } from "@/components/share/EventRow";
import { apiClient } from "@/services/api";
import { useAuthorScores } from "@/hooks/useAuthorScores";
import { influenceOptions, statsOptions, topFollowersOptions, type TopFollowers } from "@/services/queries/userReads";
import {
  parseProfilePrefs,
  loadProfilePrefsDraft,
  saveProfilePrefsDraft,
  clearProfilePrefsDraft,
} from "@/lib/personalization";
import {
  SECTION_KEYS,
  ROLE_LABELS,
  EMPTY_PROFILE_PREFS,
  type SectionKey,
  type ProfilePrefs,
} from "@/config/personalization";
import { useActiveAccountDisplay } from "@/hooks/useActiveAccountDisplay";
import { useStickyBarVisible } from "@/hooks/useStickyBarVisible";
import { cn } from "@/lib/utils";
import { DegreeChip } from "@/components/DegreeChip";
import { useRelationshipBadges } from "@/hooks/useRelationshipBadges";
import { FollowButton } from "@/components/share/FollowButton";
import { ProfileMenu } from "@/components/share/ProfileMenu";
import { ProfileActions } from "@/components/share/ProfileActions";
import { ShareButton } from "@/components/share/ShareButton";
import { isAdminPubkey } from "@/config/adminAccess";
import { Stat, StatLensToggle, type StatLens } from "@/components/share/StatToggle";
import { NegativeSignalStats } from "@/components/share/NegativeSignalStats";
import { useScorePov, TrustScoreModal } from "@/components/score/TrustScorePov";
import {
  VerificationCoin,
  useTierRing,
  TierWordChip,
  useCoinReplacedByRing,
} from "@/components/score/VerificationCoin";
import { extractImageUrls } from "@/lib/noteContent";
import { isFlaggedByReporters } from "@/lib/trustFlags";
import { CompromisedBanner } from "@/components/compromised/CompromisedBanner";
import { useCompromised, useCompromisedRing, useReplaces } from "@/hooks/useCompromised";
import { ReplacesBanner } from "@/components/compromised/ReplacesBanner";
import { RetiredBanner } from "@/components/retired/RetiredBanner";
import { RetiredMark } from "@/components/retired/RetiredMark";
import { useRetired } from "@/hooks/useRetired";
import { inviteThrough } from "@/services/retired";
import { CurrentAccountNote } from "@/components/retired/CurrentAccountNote";
import { SellingBlock } from "@/components/share/SellingBlock";
import { ContentTeaserBlock } from "@/components/share/ContentTeaserBlock";
import type { ShareProfileModal } from "@/components/ShareProfileModal";
import { MediaImg } from "@/components/ui/media-img";
import { profileShortLink, useMintShortLink, useShortLink } from "@/hooks/useShortLink";
import { useShareMeta } from "@/hooks/useShareMeta";
import { PublicPageHeader } from "@/components/PublicPageHeader";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { DEFAULT_BANNER_CLASS, DEFAULT_BANNER_SRC } from "@/lib/profileDefaults";
import { DefaultAvatarImg } from "@/components/share/DefaultAvatarImg";
import { useHasSession } from "@/hooks/useHasSession";
import { useHopsOrigin } from "@/hooks/useHopsOrigin";
import { HandleOwnerWarning, Nip05Handle } from "@/components/Nip05Check";
import { PersonMarks } from "@/components/PersonMarks";
import { useStoreReplaceable } from "@/hooks/useStoreReplaceable";
import { articleTitle, isBookIndex, PUBLICATION_INDEX_KIND } from "@/lib/publication";
import { hasOwnScores } from "@/lib/ownScores";
import { pageWidth } from "@/lib/pageWidth";
import { nameIn } from "@/lib/displayName";

const NO_RELAYS: string[] = [];

/**
 * The page's dialogs load when first wanted, not with the page: closed, they
 * are code every visitor downloads and parses for nothing, and the owner-only
 * customizer alone brought framer-motion's Reorder into the entry chunk. Each
 * `load*` starts its import early — on hover or focus of the control that
 * opens it — and the `lazy` that renders it reuses the same promise.
 */
const loadCustomizer = () => import("@/components/share/ProfileCustomizer");
const loadZap = () => import("@/components/ZapModal");
const loadShareSheet = () => import("@/components/ShareProfileModal");
const LazyProfileCustomizer = lazy(() => loadCustomizer().then((m) => ({ default: m.ProfileCustomizer })));
const LazyZapModal = lazy(() => loadZap().then((m) => ({ default: m.ZapModal })));
const LazyShareProfileModal = lazy(() => loadShareSheet().then((m) => ({ default: m.ShareProfileModal })));
const preload = (load: () => Promise<unknown>) => () => void load().catch(() => undefined);

/**
 * True from the first time `open` is, and from then on: a dialog mounts when
 * first opened and stays mounted, so its close animation still plays.
 */
function useOpenedOnce(open: boolean): boolean {
  const opened = useRef(false);
  if (open) opened.current = true;
  return opened.current;
}

/** Stable, so the "Followed by" row re-renders only when the list does. */
const followerItems = (top: TopFollowers) => top.items;

type ProfileContentLike = Record<string, string | undefined>;

export default function SharePage() {
  const tierRing = useTierRing();
  const coinReplaced = useCoinReplacedByRing();
  const [, params] = useRoute("/p/:id");
  const rawId = params?.id || "";
  const decoded = useMemo(() => decodeShareId(rawId), [rawId]);
  const pubkey = decoded?.pubkey || "";
  const relayHints = decoded?.relays || [];
  // How many things this person has for sale — the Selling block reports it
  // (it fetches even when hidden) so the page and the customizer can tell.
  const [sellingCount, setSellingCount] = useState(0);
  const npub = pubkey ? safeNpub(pubkey) : "";
  const loggedIn = useHasSession();
  // The in-page "Join free"; the sticky one steps aside while it is on screen.
  const { shown: stickyJoinShown, inlineRef: inlineJoinRef } = useStickyBarVisible();
  const [zapOpen, setZapOpen] = useState(false);
  // The pen beside Zap: each press asks the Trust reviews line to open its composer.
  const [composeRequest, setComposeRequest] = useState(0);
  const npubCopy = useCopied();
  const [scoreModalOpen, setScoreModalOpen] = useState(false);
  const zapOpened = useOpenedOnce(zapOpen);
  const scoreModalOpened = useOpenedOnce(scoreModalOpen);
  // One shared lens for the whole stats block: verified (trust-filtered) vs all
  // (raw). Defaults to verified — Brainstorm's bot-free view is the headline.
  const [statLens, setStatLens] = useState<StatLens>("verified");

  // The held copy at once, however old; the relays (the nprofile's hints
  // among them) are asked all the same, and a newer one replaces it.
  const liveProfile = useLiveProfile(pubkey, relayHints);
  // A Retired profile's "Join free" invites through its owner's Current account (services/retired).
  const invitePk = pubkey ? inviteThrough(pubkey) : "";
  const inviteLive = useLiveProfile(invitePk && invitePk !== pubkey ? invitePk : undefined);

  // NIP-39 external identity claims (GitHub, X, Telegram, …) from the kind-0 `i`
  // tags — shown as clickable links in the hero (not as "verified").
  const identities = useMemo(() => parseIdentities(externalIdentitiesOf(liveProfile.event)), [liveProfile.event]);

  // User-owned personalization (NIP-78): what the profile owner has chosen to
  // hide / reorder / emphasize. Opt-out — everything shows until they hide it.
  const prefsEvent = useStoreReplaceable(30078, pubkey, () => fetchProfilePrefs(pubkey), {
    identifier: PROFILE_PREFS_D_TAG,
  }).event;
  const publishedPrefs = useMemo(() => {
    try {
      return parseProfilePrefs(prefsEvent ? JSON.parse(prefsEvent.content || "{}") : {});
    } catch {
      return parseProfilePrefs({});
    }
  }, [prefsEvent]);

  // Owner-only inline editing — while editing, the page previews the DRAFT live.
  const currentUser = useActiveAccountDisplay();
  // Owner = the Account that signs IS this profile — which is also what makes
  // publishing prefs possible, so there is nothing else to check.
  const isOwner = useActiveAccount()?.pubkey === pubkey;
  // Tagging needs a SIGNER, which is a stricter thing than being signed in: a
  // session token is backend auth and can't sign an event, so gating on one
  // would show a "Tag this profile" button that throws the moment it is used. Anyone
  // with a signer can tag anyone, including themselves.
  //
  // Under the accounts model an Account *is* a Signer, so holding one is the
  // test. Upstream asked `hasLocalSecretKey() || window.nostr`, which quietly
  // excluded every remote signer; this includes them.
  const canTag = !!currentUser?.pubkey;
  // Read-only relationship state (follow/mute/report/follows-you) for a logged-in
  // viewer — drives the at-a-glance badges next to the actions (which now live
  // here on /p; /profile is the tucked-away advanced view).
  const rel = useRelationshipBadges(pubkey);
  const { pov: scorePov } = useScorePov();
  // A USABLE personal point of view — the same rule ConnectionListPage applies
  // to the follower lists, so a count and the list behind it can never come
  // from different perspectives. `hasOwnScores` is a per-Account localStorage
  // breadcrumb, not server truth; without it the personalized stats would be
  // an empty perspective pretending to be one.
  const calcDone = hasOwnScores(currentUser?.pubkey);
  const myPov = loggedIn && calcDone && scorePov === "personalized";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfilePrefs>(EMPTY_PROFILE_PREFS);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const prefs = editing ? draft : publishedPrefs;
  const customizerOpened = useOpenedOnce(editing);

  const startCustomize = () => {
    setPrefsError(null);
    setDraft(loadProfilePrefsDraft(pubkey) ?? publishedPrefs);
    setEditing(true);
  };
  // Live preview updates immediately (setDraft); the localStorage backup write is
  // debounced so rapid drags/toggles don't hit disk every tick (kills the jank).
  const draftSaveTimer = useRef<number>();
  const updateDraft = (next: ProfilePrefs) => {
    setDraft(next);
    window.clearTimeout(draftSaveTimer.current);
    draftSaveTimer.current = window.setTimeout(() => saveProfilePrefsDraft(pubkey, next), 300);
  };
  const cancelCustomize = () => {
    window.clearTimeout(draftSaveTimer.current);
    clearProfilePrefsDraft(pubkey);
    setEditing(false);
    setPrefsError(null);
  };
  const saveCustomize = async () => {
    setSavingPrefs(true);
    setPrefsError(null);
    const res = await publishProfilePrefs(draft);
    setSavingPrefs(false);
    if (res.cancelled) return;
    if (res.success) {
      clearProfilePrefsDraft(pubkey);
      setEditing(false);
    } else {
      setPrefsError(res.error || "Couldn't save");
    }
  };

  const hiddenSet = useMemo(() => new Set(prefs.hidden), [prefs.hidden]);
  const isHidden = (key: string) => hiddenSet.has(key);
  // Section display order: owner's order first, then any remaining defaults.
  const orderedSections = useMemo(() => {
    const valid = prefs.order.filter((k): k is SectionKey => (SECTION_KEYS as readonly string[]).includes(k));
    const rest = SECTION_KEYS.filter((k) => !valid.includes(k));
    return [...valid, ...rest] as SectionKey[];
  }, [prefs.order]);
  const orderClass = (key: SectionKey) => `order-${orderedSections.indexOf(key) + 1}`;

  // "Followed by" — the top WoT-ranked (most-trusted) accounts that follow this
  // profile, for the social-proof avatar row under the stats. House POV so it's
  // stable for every viewer.
  //
  // The same entry the endorsements line reads (with its total), so the page
  // asks for this list once (services/queries/userReads `topFollowersOptions`).
  const followedByQuery = useQuery({ ...topFollowersOptions(pubkey, "house"), select: followerItems });
  // Owner can hand-pick the "Followed by" faces; otherwise auto top-trusted.
  const effectiveFollowerPubkeys = useMemo(
    () =>
      prefs.pinnedFollowers.length > 0 ? prefs.pinnedFollowers : (followedByQuery.data ?? []).map((e) => e.pubkey),
    [prefs.pinnedFollowers, followedByQuery.data],
  );
  const followedByProfiles = useLiveProfiles(effectiveFollowerPubkeys);
  const followedByScores = useMemo(
    () => new Map((followedByQuery.data ?? []).map((e) => [e.pubkey, e.influence])),
    [followedByQuery.data],
  );
  const topFollowers = useMemo(() => {
    const profs = followedByProfiles;
    return effectiveFollowerPubkeys.map((pk) => ({
      pubkey: pk,
      score01: followedByScores.get(pk) ?? null,
      name: nameIn(profs?.get(pk)),
      picture: profs?.get(pk)?.picture,
    }));
  }, [effectiveFollowerPubkeys, followedByProfiles, followedByScores]);

  // A wider follower list (resolved) for the owner's "Followed by" picker — only
  // fetched while the Customize panel is open.
  const followerCandidatesQuery = useQuery({
    queryKey: ["share-follower-candidates", pubkey],
    queryFn: async () => {
      const res = await apiClient.getUserConnections(pubkey, "followed_by", {
        limit: 40,
        order: "desc",
        house: true,
      });
      const items = (res?.data?.items ?? []) as Array<string | { pubkey?: string }>;
      return items.map((e) => (typeof e === "string" ? e : e?.pubkey)).filter((p): p is string => !!p);
    },
    enabled: !!pubkey && editing,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const candidateProfiles = useLiveProfiles(followerCandidatesQuery.data ?? []);
  const followerCandidates = useMemo(() => {
    const profs = candidateProfiles;
    return (followerCandidatesQuery.data ?? []).map((pk) => ({
      pubkey: pk,
      name: nameIn(profs?.get(pk)),
      picture: profs?.get(pk)?.picture,
    }));
  }, [followerCandidatesQuery.data, candidateProfiles]);

  // The ring's scores come from Trust signals, never `/overview`: on production
  // `/overview` also counts followers and took ~30s for large accounts
  // (2026-11-17), while Trust signals answers the same influence in ~0.2s.
  //
  // House (network) score: the shared, batched memo the rings on every other
  // surface read — so a person reached from a feed or search already has it.
  // undefined = still asking, null = unrated. `now`: this ring is the page's
  // subject, so it doesn't wait in the batch window behind the rows below.
  const houseScoreOf = useAuthorScores(pubkey ? [pubkey] : [], { now: true });
  // The viewer's own score — only from a usable personal POV (the `myPov`
  // rule: without own scores it would be an empty perspective), and only once
  // something shows it: the personalized coin or the score modal.
  const hasPersonalPov = loggedIn && calcDone;
  // The same entry the mention dialog and the hover prefetch fill.
  const myTrustQuery = useQuery({
    ...influenceOptions(pubkey, "viewer"),
    enabled: !!pubkey && hasPersonalPov && (scorePov === "personalized" || scoreModalOpen),
  });

  // Per-section stats: total/verified counts per relationship — one query per
  // point of view, the same split the coin uses (myTrustQuery / house Trust signals).
  //
  // House is fetched ALWAYS: it serves logged-out viewers and it is the ledger
  // the flag verdict reads (a verdict must be the same for every viewer). The
  // personalized query runs only when the viewer has a usable personal PoV,
  // and the DISPLAYED counts select between the two at render time — this
  // used to be pinned `house: true` from the share-page era, which is why the
  // coin followed the toggle and these numbers didn't (David's report).
  const houseStatsQuery = useQuery(statsOptions(pubkey, "house"));
  const myStatsQuery = useQuery({ ...statsOptions(pubkey, "viewer"), enabled: !!pubkey && myPov });

  // Notes and reposts, enough of them to find what this person writes about
  // (see noteTopics): Latest notes, the topic blocks and the photo grid all
  // draw from this one ask.
  const notesQuery = useRecentByKinds(pubkey, [1, 6], NOTE_TOPICS_WINDOW, relayHints);

  const photosQuery = useRecentByKinds(pubkey, [20], 12, relayHints);

  const articlesQuery = useRecentByKinds(pubkey, [30023], 5, relayHints);
  // Books, asked apart: a book's parts are publications too (Alexandria's
  // "Article 1"), published together, and asked with the articles they could
  // fill every slot and push the essays out.
  const booksQuery = useRecentByKinds(pubkey, [PUBLICATION_INDEX_KIND], 20, relayHints);
  const articleEvents = useMemo(
    () =>
      [...(articlesQuery.events ?? []), ...(booksQuery.events ?? []).filter(isBookIndex)]
        .sort((x, y) => y.created_at - x.created_at)
        .slice(0, 5),
    [articlesQuery.events, booksQuery.events],
  );

  // NIP-71: normal (21) and short (22) videos, plus their addressable
  // twins (34235 / 34236) — Divine publishes shorts as 34236.
  const videosQuery = useRecentByKinds(pubkey, [21, 22, 34235, 34236], 4, relayHints);

  const musicQuery = useRecentByKinds(pubkey, [31337], 3, relayHints);

  // Authored by the streaming platform, not the person: no store filter names them, so the ask's answer is the list.
  const liveQuery = useStoreEvents(pubkey ? `share-live:${pubkey}` : null, null, () =>
    fetchLiveStreams(pubkey, { relayHints }),
  );

  // NIP-38 user status (kind 30315): a "general" line ("what I'm up to") and an
  // optional "music" now-playing line. Shown in the hero under the name.
  const statusQuery = useRecentByKinds(pubkey, [30315], 4, relayHints);

  // Featured = the first pin from the NIP-51 pin list (kind 10001), resolved.
  const pinsQuery = useRecentByKinds(pubkey, [10001], 1, relayHints);
  const pinnedId = pinsQuery.events?.[0]?.tags.find((t) => t[0] === "e")?.[1] as string | undefined;
  const pinnedQuery = useStoreEvents(
    pinnedId ? `share-pinned:${pinnedId}` : null,
    pinnedId ? [{ ids: [pinnedId] }] : null,
    () => fetchEventsByIds([pinnedId as string], relayHints),
  );

  // Calendar events (NIP-52, kind 31922 date / 31923 time).
  const eventsQuery = useRecentByKinds(pubkey, [31922, 31923], 8, relayHints);

  // NIP-65 (kind 10002) relay list → "Active on N relays" presence signal.
  // The relay URLs themselves, write relays first: the count feeds the
  // tenure line, the first four ride in the nprofile a power user copies.
  const relayList = useStoreReplaceable(10002, pubkey, () => fetchOutboxRelayList(pubkey), {
    window: { minMs: 10 * 60_000 },
  }).event;
  const relays = useMemo(() => {
    if (!relayList) return NO_RELAYS;
    const list = parseRelayList(relayList);
    return dedupeRelays([...list.write, ...list.read]);
  }, [relayList]);
  const relayCount = relays.length;
  const profileRelays = relays.length ? relays : relayHints;

  const profile = (liveProfile.profile ?? {}) as ProfileContentLike;
  const displayName = nameIn(profile) || (npub ? npub.slice(0, 12) + "…" : "Nostr profile");

  /**
   * "Last posted <when>" — the newest thing they actually wrote.
   *
   * ## What this replaced, and why
   *
   * This slot used to say "On Nostr since <year>", derived from the OLDEST
   * event in these same arrays. That looked like a tenure signal and was
   * something else entirely: the arrays are recent pages (5 notes, 12 photos,
   * 5 articles…), so the oldest of them measures how fast someone posts, not
   * how long they've been here. **The more you post, the newer you looked.**
   * Measured on ODELL 2026-08-07: the page printed 2025 while his oldest
   * reachable note is 2021-11-19. Four years out, and biased against exactly
   * the established accounts the line was meant to vouch for.
   *
   * Nostr has no join date. Paging back to a true first note is possible but
   * costs ~24 extra round trips and is still only a lower bound on what relays
   * kept, so the honest move was to stop claiming tenure at all and show the
   * thing we can actually observe.
   *
   * ## Why these arrays and not all of them
   *
   * Authored posts only. Two of the sets the old code pooled are not the
   * person posting:
   *  - `statusQuery` (NIP-38 kind 30315) carries the now-playing line clients
   *    publish automatically — it would report "posted 2 minutes ago" for an
   *    account nobody has touched in a year.
   *  - `liveQuery` events are authored by the streaming PLATFORM, not the
   *    streamer (see `fetchLiveStreams`).
   * Both fail in the direction that makes a dormant account look alive, which
   * is the same class of error this whole change exists to remove.
   */
  const lastPostedAt = useMemo(() => {
    const arrays = [
      notesQuery.events,
      photosQuery.events,
      articlesQuery.events,
      booksQuery.events,
      videosQuery.events,
      musicQuery.events,
      eventsQuery.events,
    ];
    let newest = 0;
    const nowSec = Math.floor(Date.now() / 1000);
    for (const arr of arrays)
      for (const ev of (arr ?? []) as { created_at?: number }[]) {
        const c = ev?.created_at;
        // Clamp to now: a relay clock running ahead would otherwise print a
        // future post date, which reads as a bug rather than a stale clock.
        if (typeof c === "number" && c > 0 && c <= nowSec && c > newest) newest = c;
      }
    return newest;
  }, [
    notesQuery.events,
    photosQuery.events,
    articlesQuery.events,
    booksQuery.events,
    videosQuery.events,
    musicQuery.events,
    eventsQuery.events,
  ]);
  // House influence (0–1), house POV; undefined while the lookup is out.
  const houseScoreRaw = pubkey ? houseScoreOf(pubkey) : null;
  const houseScoreLoading = houseScoreRaw === undefined;
  const clamp01 = (v: number | null | undefined) => (v == null ? null : Math.min(1, Math.max(0, v)));
  const houseScore01 = clamp01(houseScoreRaw);
  // The primary ring's score is viewer-relative: the viewer's own web-of-trust
  // POV when they have one, the house's otherwise (signed out, or no own scores
  // yet — the same fallback the counts take).
  const score01 = hasPersonalPov ? clamp01(myTrustQuery.data) : houseScore01;
  // Counts from the per-section stats endpoint. Followers/muters/reporters use
  // the VERIFIED (web-of-trust) count; "following" uses the raw total (per CEO:
  // total following is more meaningful than verified following).
  type ShareStats = {
    followed_by?: { verified?: number; total?: number };
    following?: { total?: number; verified?: number };
    muted_by?: { verified?: number; total?: number };
    reported_by?: { verified?: number; total?: number };
  };
  const houseStats = houseStatsQuery.data?.data as ShareStats | undefined;
  const myStats = myStatsQuery.data?.data as ShareStats | undefined;
  // The DISPLAYED counts follow the perspective toggle; house fills in while
  // the personalized query is in flight so the row never blanks.
  const stats = myPov ? (myStats ?? houseStats) : houseStats;
  const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
  // Each stat carries BOTH the web-of-trust-filtered (`verified`) and raw
  // (`total`, includes bots) count in one response — the StatToggle flips between
  // them client-side. No extra request.
  const verifiedFollowers = num(stats?.followed_by?.verified);
  const allFollowers = num(stats?.followed_by?.total);
  const followingTotal = num(stats?.following?.total);
  const verifiedFollowing = num(stats?.following?.verified);
  // The muter/reporter counts themselves render in <NegativeSignalStats>.
  // Flagged = reported by more than 5 verified accounts, +1 forgiven per 750
  // verified followers. The verdict reads the HOUSE ledger regardless of the
  // toggle — same verdict for every viewer — and so does the banner's evidence
  // count below, because a verdict and its evidence must come from one ledger.
  const houseVerifiedReporters = num(houseStats?.reported_by?.verified);
  const compromised = useCompromised(pubkey);
  const compromisedRing = useCompromisedRing(pubkey);
  const replaces = useReplaces(pubkey);
  const retired = useRetired(pubkey);
  const isFlagged = isFlaggedByReporters(houseVerifiedReporters ?? 0, num(houseStats?.followed_by?.verified) ?? 0);
  // We resolve kind-0 from relays; treat a profile the backend hasn't scored
  // (no house influence once that lookup settles) as "not yet indexed by
  // Brainstorm" so the UI can show the live-from-relays note.
  const foundViaRelays = !!liveProfile.profile && !houseScoreLoading && houseScore01 == null;

  // Photos = images from kind-20 picture events (every imeta URL is a photo) +
  // images embedded in recent notes (MIME/extension-detected). Broken URLs that
  // fail to load are dropped via `brokenPhotos`.
  const [brokenPhotos, setBrokenPhotos] = useState<Set<string>>(new Set());
  const photos = useMemo(() => {
    const out: { url: string; id: string; pubkey: string }[] = [];
    const seen = new Set<string>();
    const add = (ev: { id: string; pubkey: string; content: string; tags: string[][] }, urls: string[]) => {
      for (const u of urls) {
        if (seen.has(u) || brokenPhotos.has(u)) continue;
        seen.add(u);
        out.push({ url: u, id: ev.id, pubkey: ev.pubkey });
      }
    };
    for (const ev of photosQuery.events ?? []) add(ev, extractImageUrls(ev.content, ev.tags, { allImeta: true }));
    // The 40 newest notes are enough to fill 3/6/9 even when the latest few are text-only.
    for (const ev of (notesQuery.events ?? []).filter((e) => e.kind === 1).slice(0, 40))
      add(ev, extractImageUrls(ev.content, ev.tags));
    return out.slice(0, 9);
  }, [photosQuery.events, notesQuery.events, brokenPhotos]);

  // Align the photo grid to full rows of 3 (3/6/9) so it never looks ragged;
  // fall back to whatever exists when there are fewer than 3.
  const gridPhotos = useMemo(
    () => (photos.length >= 3 ? photos.slice(0, Math.floor(photos.length / 3) * 3) : photos),
    [photos],
  );

  const articles = useMemo(
    () =>
      articleEvents.map((ev) => {
        const tag = (k: string) => ev.tags.find((t) => t[0] === k)?.[1];
        return {
          id: ev.id,
          title: articleTitle(ev) || "Untitled",
          summary: tag("summary") || "",
          image: tag("image"),
          ts: ev.created_at,
        };
      }),
    [articleEvents],
  );

  const videos = useMemo(
    () => (videosQuery.events ?? []).map(videoItemOf).filter((v): v is VideoItem => v !== null),
    [videosQuery.events],
  );

  const tracks = useMemo(() => profileTracks(musicQuery.events ?? []), [musicQuery.events]);

  // The person's Wavlake catalogue beside their relay tracks: Joe Martin
  // publishes one track to relays and six to Wavlake (2026-09-05). The artist
  // is matched by their linked Nostr key, else their exact name — never loosely.
  const catalogue = useArtistCatalogue(pubkey || null, {
    name: nameIn(profile) ?? null,
    limit: 6,
  });
  const audio = useMemo(() => mergeArtistAudio(tracks, catalogue.songs, 3), [tracks, catalogue.songs]);

  // Register the ordered, playable tracks so the shared player auto-advances.
  useEffect(() => {
    setPlaylist([
      ...audio.native
        .filter((t) => t.audio)
        .map((t) => ({ id: t.id, src: t.audio as string, title: t.title, artist: t.artist, cover: t.cover })),
      ...audio.songs.map((s) => ({
        id: s.id,
        src: s.audio,
        title: s.title,
        artist: s.artist,
        cover: s.cover,
        href: wavlakeSongHref(s),
      })),
    ]);
  }, [audio]);

  // NIP-53 live streams (kind 30311) → live now + upcoming only (no replays).
  const liveStreams = useMemo(() => profileLiveStreams(liveQuery.events ?? []), [liveQuery.events]);

  // NIP-38 status: latest non-expired "general" line + optional "music" now-playing.
  const status = useMemo(() => {
    const evs = (statusQuery.events ?? []) as MinimalEvent[];
    const nowSec = Math.floor(Date.now() / 1000);
    const pick = (d: string) => {
      const matches = evs
        .filter((e) => (e.tags.find((t) => t[0] === "d")?.[1] || "general") === d)
        .filter((e) => {
          const exp = Number(e.tags.find((t) => t[0] === "expiration")?.[1]) || 0;
          return !exp || exp > nowSec;
        })
        .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
      const text = matches[0]?.content?.trim();
      return text ? { text, tags: matches[0].tags } : null;
    };
    return { general: pick("general"), music: pick("music") };
  }, [statusQuery.events]);

  // "Posts about" — top hashtags across the notes + articles we already fetched.
  const topics = useMemo(() => {
    // Drop URL fragments / junk that leak in as `t` tags ("www.", ".com", bare
    // TLDs) so the row reads as real interests. Keep word-ish tags only.
    const VALID = /^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u;
    const JUNK = new Set(["www", "com", "net", "org", "http", "https", "html", "co", "io"]);
    const counts = new Map<string, number>();
    const add = (evs: MinimalEvent[]) => {
      for (const ev of evs)
        for (const t of ev.tags) {
          if (t[0] === "t" && t[1]) {
            const tag = t[1].toLowerCase().replace(/^#/, "").trim();
            if (tag && tag.length >= 2 && tag.length <= 22 && VALID.test(tag) && !JUNK.has(tag)) {
              counts.set(tag, (counts.get(tag) || 0) + 1);
            }
          }
        }
    };
    // The newest five only: the hero's row is what they write about lately;
    // the topic blocks below cover the longer run.
    add((notesQuery.events ?? []).slice(0, 5) as MinimalEvent[]);
    add((articlesQuery.events ?? []) as MinimalEvent[]);
    // Top 6 by frequency — capped so the row stays a single line (TopicChips also
    // clips any overflow, so it never wraps to a second line on mobile).
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([t]) => t);
  }, [notesQuery.events, articlesQuery.events]);

  const featured = ((pinnedQuery.events ?? [])[0] ?? null) as MinimalEvent | null;

  // NIP-52 calendar events → upcoming (soonest-first) + a small past group.
  const calendarEvents = useMemo(() => {
    const evs = (eventsQuery.events ?? []) as MinimalEvent[];
    const nowSec = Math.floor(Date.now() / 1000);
    const parsed = evs
      .map((ev) => {
        const e = parseCalendarEvent(ev);
        return { id: ev.id, title: e.title, start: e.startSec, location: e.location, image: e.image };
      })
      .filter((e) => e.start > 0);
    const upcoming = parsed
      .filter((e) => e.start >= nowSec)
      .sort((a, b) => a.start - b.start)
      .slice(0, 3);
    const past = parsed
      .filter((e) => e.start < nowSec)
      .sort((a, b) => b.start - a.start)
      .slice(0, 2);
    return { upcoming, past };
  }, [eventsQuery.events]);

  // Rich-note references: collect the pubkeys + event ids the notes mention /
  // reply to / quote / repost, then resolve them in two batched relay queries so
  // the cards can show names, avatars, and embedded notes (Primal-style).
  // The featured post counts too: pinned months ago, it is rarely among the
  // latest notes, and without it here its @mentions read as "@nprofile1q…"
  // (Joe Martin's pinned music video, 2026-09-05).
  //
  // Which notes show, and where: a curated list on top when nothing is pinned,
  // Latest notes (no replies), then a block per topic the author keeps coming
  // back to — each note once. The pinned note is left out of the rest.
  const showsPin = !!featured && !isHidden("featured");
  const notesLayout = useMemo(() => {
    const stream = ((notesQuery.events ?? []) as MinimalEvent[]).filter((e) => e.id !== featured?.id);
    const plan = planNoteTopics(stream, { hasPin: showsPin });
    return { ...layoutNotes(stream, plan), more: plan.more };
  }, [notesQuery.events, featured?.id, showsPin]);
  const noteEvents = notesLayout.latest as MinimalEvent[];
  const shownNotes = useMemo(
    () =>
      [
        ...(notesLayout.top?.events ?? []),
        ...notesLayout.latest,
        ...notesLayout.blocks.flatMap((b) => b.events),
      ] as MinimalEvent[],
    [notesLayout],
  );
  // Everything these notes refer to — quoted events, articles, and a profile
  // for everyone mentioned, answered or quoted, plus the bio's own mentions —
  // through the hook the search page shares (one recipe, both pages).
  const refNotes = useMemo(() => (featured ? [featured, ...shownNotes] : shownNotes), [featured, shownNotes]);
  const bioMentions = useMemo(() => mentionPubkeysFromContent(profile.about || ""), [profile.about]);
  const {
    profiles: noteProfiles,
    eventsById,
    addrByCoord,
  } = useNoteRefs(refNotes, { relays: relayHints, extraPubkeys: bioMentions, ready: notesQuery.settled });

  /**
   * What the network says these notes are about (ACCEPTANCE Floor A's C2 clause:
   * "a tagged note shows its chips where SharePage renders that note").
   *
   * ONE batched query for every note on the page — the featured post and the
   * whole Notes section (its top list, Latest notes, every topic block)
   * together. Letting each card fetch its own would be the per-event REQ storm
   * core C2 explicitly forbids.
   */
  const taggableNoteIds = useMemo(
    () => [featured?.id, ...shownNotes.map((n) => n.id)].filter((id): id is string => !!id),
    [featured, shownNotes],
  );
  const { data: noteTags } = useEventTagsBatch(taggableNoteIds);

  // Roles this person set under the retired "What you do" editor. No longer
  // rendered — offered back to them in the tag picker so the signal isn't just
  // dropped. Read from the PUBLISHED prefs, not the live draft: what they
  // actually saved is what they meant.
  const legacyRoleLabels = useMemo(
    () => publishedPrefs.roles.map((key) => ROLE_LABELS.get(key)).filter((label): label is string => !!label),
    [publishedPrefs.roles],
  );

  const canonicalUrl = npub ? `${publicOrigin()}/p/${npub}` : "";
  const mintShortUrl = useMintShortLink(profileShortLink(npub, relayHints));

  // NOTE on the invite model: clicking a "Join" CTA below carries `?invite=<npub>`,
  // so a new account created from this profile auto-follows its owner (new user →
  // owner) — the new user starts connected with a trust anchor. We deliberately do
  // NOT notify the owner ("someone just joined — welcome them back?"): that prompt
  // was the scam lever (it pressured the owner to follow BACK a stranger, forming a
  // trust edge that carries the owner's weight). The auto-follow alone is inert — a
  // brand-new account following you carries ~zero weight and gains nothing unless
  // you follow back. The owner-facing notification stays off (WelcomeBackCard was
  // deleted) until a backend invite-record can gate a genuine reciprocal prompt.
  // We also don't blanket-store this profile as a "pending invite" on mere view —
  // the auto-follow is CTA-only, so it's an intentional act, not a drive-by tag.

  useShareMeta(
    pubkey
      ? {
          title: `${displayName} on Brainstorm`,
          description: profile.about
            ? profile.about.slice(0, 160)
            : `${displayName}'s profile and Verification Score on Brainstorm.`,
          image: profile.picture,
          url: canonicalUrl,
        }
      : null,
  );

  // "View all" on a block is a search scoped to this person on that vertical —
  // every article, note, photo, video, song or stream of theirs, and nobody
  // else's. It used to scroll to "Open in a Nostr client", which showed no
  // more of anything (Benjamin, 2026-09-05).
  const [, setLocation] = useLocation();
  const viewAllIn = (tab: string) => setLocation(scopedSearchHref(pubkey, tab));
  // Whose distance the DegreeChip measures — follows the perspective toggle,
  // falls back to House, works logged out. See useHopsOrigin.
  const hopsOrigin = useHopsOrigin();
  // Zap gives sats; the pen gives a vouch — signed-in viewers on someone else's
  // page only. Read here, above the guards, because it is a hook.
  const canReview = loggedIn && !isOwner && !!pubkey;
  const myEndorsements = usePersonEndorsements(canReview ? pubkey : null, myPov);

  // Guards start here. `decoded` is fixed for the life of the mount, but adding
  // a hook below any of these returns changes the hook count between renders
  // and React throws.

  if (!decoded) {
    // An event's id pasted after /p/ (a note, nevent or naddr) opens the event.
    if (/^(?:nostr:)?(?:note|nevent|naddr)1/i.test(rawId))
      return <Redirect to={`/e/${rawId.replace(/^nostr:/i, "")}`} replace />;
    return (
      <ShareShell>
        <NotFoundCard rawId={rawId} />
      </ShareShell>
    );
  }

  const profileLoading = liveProfile.loading;
  // A note as the rest of the page draws it: Latest notes, and a repost in a topic block.
  const noteHref = (ev: MinimalEvent) => eventPath(ev, relayHints);
  const noteCard = (ev: MinimalEvent) => (
    <ShareNoteCard
      event={ev}
      profiles={noteProfiles}
      eventsById={eventsById}
      addrByCoord={addrByCoord}
      href={noteHref(ev)}
      tags={noteTags?.get(ev.id)?.tags}
    />
  );
  const renderNoteList = (events: MinimalEvent[]) =>
    events.length === 0 ? null : (
      <div className="space-y-4">
        {events.map((ev) => (
          <div key={ev.id} className="border-b border-slate-100 pb-4 last:border-0 last:pb-0 dark:border-slate-800/60">
            {noteCard(ev)}
          </div>
        ))}
      </div>
    );
  const topicIcon = (topic: NoteTopic) =>
    topic.source === "hashtag" ? <Hash className="h-4 w-4" /> : <Newspaper className="h-4 w-4" />;
  const hasContent =
    shownNotes.length > 0 ||
    photos.length > 0 ||
    articles.length > 0 ||
    sellingCount > 0 ||
    videos.length > 0 ||
    audio.native.length + audio.songs.length > 0 ||
    liveStreams.has ||
    !!featured ||
    calendarEvents.upcoming.length > 0 ||
    calendarEvents.past.length > 0;

  // Keys (sections + hero details) the owner currently has NO content for — the
  // customizer greys these out so a toggle never misleadingly reads as "on".
  const emptyKeys = new Set<string>();
  if (!featured) emptyKeys.add("featured");
  if (!liveStreams.has) emptyKeys.add("live");
  if (calendarEvents.upcoming.length === 0 && calendarEvents.past.length === 0) emptyKeys.add("events");
  if (articles.length === 0) emptyKeys.add("articles");
  if (sellingCount === 0) emptyKeys.add("selling");
  if (audio.native.length + audio.songs.length === 0) emptyKeys.add("audio");
  if (videos.length === 0) emptyKeys.add("videos");
  if (gridPhotos.length === 0) emptyKeys.add("photos");
  if (shownNotes.length === 0) emptyKeys.add("notes");
  if (!profile.about) emptyKeys.add("bio");
  if (topics.length === 0) emptyKeys.add("topics");
  if (topFollowers.length === 0) emptyKeys.add("followedBy");
  if (!lastPostedAt && relayCount === 0) emptyKeys.add("tenure");
  if (identities.length === 0) emptyKeys.add("identities");
  if (!status.general && !status.music) emptyKeys.add("status");

  // The Web-of-Trust card — rendered twice (mobile inline / desktop sidebar).
  // Logged OUT: the network/house score leads (the same number every recipient
  // sees — the shareable artifact). Logged IN with a personal POV: LEAD with
  // "To you" (the meter + verdict reflect the score that's relevant to the
  // viewer, so an account they trust never shows an empty network bar), and
  // "Brainstorm" becomes the reference row. The secondary shows only if it
  // differs from the primary after rounding.
  // Which POV leads follows the sitewide score-POV toggle (personalized vs
  // global) — the personalized number only leads when the viewer chose it.
  // The Verification Score coin reflects the ACTIVE point of view (the sitewide
  // toggle): personalized → the viewer's own score; global → the network (house)
  // score. Logged-out visitors are always global. Null → unrated coin ("—").
  const coinScore01 = scorePov === "personalized" ? score01 : (houseScore01 ?? score01);
  // Loading ≠ unrated. Until the score that feeds the coin has settled, the coin
  // shows its mode-aware placeholder (or nothing, in modes that never draw a
  // coin) instead of the dashed "—", which is a verdict.
  const coinLoading = scorePov === "personalized" && hasPersonalPov ? myTrustQuery.isLoading : houseScoreLoading;
  // The facts a profile states — website, lightning address, linked accounts —
  // read as text rows under the bio (ProfileDetails). They used to be icon-only
  // glyphs up here; a power user could not find the bolt, and tapping it
  // opened a zap flow when they wanted the address (2026-09-05). Top-right
  // now holds ACTIONS only — and labelled ones: Message, Follow, ⋯. The
  // review pen and the post-search magnifier that sat here as bare icons
  // moved into the ⋯ menu as rows with words (Benjamin, 2026-10-09).
  const hasMyReview = !!currentUser?.pubkey && !!myEndorsements?.vouches?.some((v) => v.pubkey === currentUser.pubkey);
  // The action pieces, kept separate so we can place them differently per
  // breakpoint: the magnifier, the review pen, Follow (signed in, not the
  // owner) and the ⋯ menu — everyone's, since it holds the copies and the
  // open-in links (team, 2026-09-08). "Follows you" is not an action; it
  // sits on the identity line.
  const followsYouChip =
    loggedIn && rel.enabled && !isOwner && !rel.loading && rel.followsYou ? (
      <span
        className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
        data-testid="share-follows-you"
      >
        <UserPlus className="h-3 w-3" /> Follows you
      </span>
    ) : null;
  // Keyed so a late-arriving relationship resyncs the optimistic state. On a Retired profile it
  // steps back to an outline: the Follow the page leads with is the Current account's, in the notice.
  const followButton =
    loggedIn && !isOwner ? (
      <FollowButton
        key={String(rel.isFollowing)}
        targetPubkey={pubkey}
        initialFollowing={rel.isFollowing}
        displayName={displayName}
        quiet={!!retired}
      />
    ) : null;
  // Who "Join free" connects a newcomer to: this profile, or its owner's Current account.
  const invitesOther = invitePk !== pubkey;
  const inviteNpub = invitesOther ? safeNpub(invitePk) : npub;
  const inviteName = invitesOther ? (nameIn(inviteLive.profile) ?? displayName) : displayName;
  const invitePicture = invitesOther ? inviteLive.profile?.picture : profile.picture;
  const inviteEvent = invitesOther ? inviteLive.event : liveProfile.event;
  const profileMenu = (
    <ProfileMenu
      key={`${rel.isMuted}-${!!rel.report}`}
      pubkey={pubkey}
      npub={npub}
      relays={profileRelays}
      viewer={{ loggedIn, isOwner, isAdmin: isAdminPubkey(currentUser?.pubkey) }}
      initialMuted={rel.isMuted}
      alreadyReported={!!rel.report}
      searchHref={scopedSearchHref(pubkey, "top")}
      review={canReview ? (hasMyReview ? "edit" : "write") : null}
      onReview={() => setComposeRequest((n) => n + 1)}
      link={{ url: canonicalUrl, mint: mintShortUrl }}
    />
  );
  // Desktop: Message + Follow + ⋯ top-right with the avatar. Phone: Message
  // and ⋯ across from the avatar; Follow keeps its own full-width row below.
  const profileActions = (
    <ProfileActions
      viewer={{ loggedIn, isOwner }}
      npub={npub}
      displayName={displayName}
      follow={followButton}
      menu={profileMenu}
    />
  );
  const mobileFollowRow = followButton ? (
    <div className="mt-3 flex items-center gap-2 sm:hidden" data-testid="share-actions-mobile">
      {followButton}
    </div>
  ) : null;

  return (
    <ShareShell
      actions={
        // `contents`: no box of its own, so the header lays out as before, and
        // a hover or focus on the button inside starts the sheet's import.
        <span className="contents" onPointerOver={preload(loadShareSheet)} onFocusCapture={preload(loadShareSheet)}>
          <ShareButton
            url={canonicalUrl}
            title={`${displayName} on Brainstorm`}
            mint={mintShortUrl}
            modal={(ctl) => (
              <ProfileShareSheet
                {...ctl}
                relays={relayHints}
                npub={npub}
                displayName={displayName}
                picture={profile.picture}
                nip05={profile.nip05}
                score01={houseScore01}
                onOwnPage
              />
            )}
          />
        </span>
      }
    >
      <ShareNavProvider>
        {/* Compromised: the page leads with it, above the identity it is about. */}
        {compromised && <CompromisedBanner status={compromised} className="mb-4" />}
        {/* …or the other end of the same story: the owner's new account. */}
        {!compromised && replaces && <ReplacesBanner replaces={replaces} className="mb-4" />}
        {/* Retired: a calm note where the Compromised banner would be, with the owner's current account. */}
        {!compromised && <RetiredBanner pubkey={pubkey} className="mb-4" />}
        {/* …and on that current account, a line saying the older one is retired. */}
        <CurrentAccountNote pubkey={pubkey} className="mb-3" />
        {/* Identity hero */}
        <div
          className={`${WATERMARK_HOST} overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900`}
          data-testid="share-hero"
        >
          {/* Compromised: the stamp plays across the identity card as the page opens, then rests as a trace. */}
          <CompromisedWatermark pubkey={pubkey} when="view" />
          <div className="relative h-24 w-full sm:h-28">
            {profile.banner ? (
              // Likely the page's largest paint, and often a multi-megabyte original:
              // drawn at the width it is shown, and asked for first.
              <MediaImg
                src={profile.banner}
                preset="media_1280"
                alt=""
                fetchPriority="high"
                decoding="async"
                className="absolute inset-0 h-full w-full object-cover"
              />
            ) : (
              <div className={`absolute inset-0 ${DEFAULT_BANNER_CLASS}`}>
                <img
                  src={DEFAULT_BANNER_SRC}
                  alt=""
                  aria-hidden
                  className="absolute inset-0 h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-br from-brand-accent/30 via-brand-accent-hover/20 to-brand-deep/40 mix-blend-multiply" />
              </div>
            )}
          </div>
          <div className="relative -mt-10 px-5 pb-5 sm:-mt-11 sm:px-6">
            {/* key by pubkey so the Avatar remounts per profile — otherwise Radix
              keeps a stale "image loaded" status when navigating from a pictured
              profile to a pictureless one, hiding the fallback. */}
            <div className="flex items-end justify-between gap-3">
              <div className="relative inline-block">
                {/* Live now: a quiet red ring and a LIVE pill on the avatar —
                  Instagram / Twitch's convention — that opens the stream.
                  Benjamin: "make this noticeable subtly and allow users to
                  click to view the streams." */}
                {liveStreams.liveNow[0] && (
                  <span
                    className="pointer-events-none absolute -inset-1 animate-pulse rounded-full ring-2 ring-red-500/80"
                    aria-hidden="true"
                    data-testid="share-live-ring"
                  />
                )}
                <Avatar
                  key={pubkey}
                  className={`h-20 w-20 rounded-full border-4 border-white bg-white dark:bg-slate-900 sm:h-24 sm:w-24 ${compromisedRing ?? tierRing(coinScore01) ?? "shadow-lg"}`}
                >
                  {profile.picture ? (
                    <AvatarImage size="lg" src={profile.picture} alt={displayName} className="object-cover" />
                  ) : null}
                  <AvatarFallback className="overflow-hidden rounded-full">
                    <DefaultAvatarImg flagged={isFlagged} />
                  </AvatarFallback>
                </Avatar>
                {liveStreams.liveNow[0] && (
                  <Link
                    href={eventPath(
                      { id: liveStreams.liveNow[0].id, pubkey: liveStreams.liveNow[0].pubkey },
                      relayHints,
                    )}
                    className="absolute -bottom-1 left-1/2 inline-flex -translate-x-1/2 items-center gap-1 rounded-full border-2 border-white bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-sm transition-colors hover:bg-red-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 dark:border-slate-900"
                    title={`Watch live: ${liveStreams.liveNow[0].title}`}
                    data-testid="share-live-badge"
                  >
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" aria-hidden="true" /> Live
                  </Link>
                )}
                {/* Verification Score — the label-less coin, active-POV, bottom-right of
                  the avatar. Tap opens the shared explainer/compare modal. */}
                <VerificationCoin
                  score01={coinScore01}
                  loading={coinLoading}
                  flagged={isFlagged}
                  pov={scorePov}
                  size={32}
                  onClick={() => setScoreModalOpen(true)}
                  className={
                    compromised || (tierRing(coinScore01) && coinReplaced) ? "sr-only" : "absolute -bottom-1 -right-1"
                  }
                />
                {/* Compromised: the badge takes the score's corner. A score says how far to
                  trust the person; this says the person isn't the one posting. */}
                {compromised && (
                  <span
                    className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full bg-red-600 text-white shadow-md ring-2 ring-white dark:bg-red-500 dark:ring-slate-900"
                    title="Compromised: someone other than the owner controls this account"
                    data-testid="share-compromised-badge"
                  >
                    <ShieldAlert className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" />
                    <span className="sr-only">Compromised account</span>
                  </span>
                )}
              </div>
              {/* Desktop: magnifier + chip + pen + Follow/⋯ top-right. Phones:
                the icons here, Follow/⋯ in a row below the identity. */}
              {profileActions}
            </div>

            <div className="mt-2.5 md:flex md:items-start md:gap-6">
              <div className="min-w-0 md:flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1
                    className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-2xl"
                    style={{ fontFamily: "var(--font-display)" }}
                    data-testid="share-name"
                  >
                    <EmojiText text={displayName} tags={liveProfile.event} />
                  </h1>
                  <TierWordChip score01={coinScore01} flagged={isFlagged} />
                  {/* Retired: said beside the name too, where the page's identity is read. */}
                  <RetiredMark pubkey={pubkey} size="md" />
                  {/* "Identity confirmed" — trusted reviewers said this is really them.
                Google's verified-badge spot: beside the name, not in a section. */}
                  {pubkey && <PanelIdentityChip pubkey={pubkey} personal={myPov} testId="share-identity" />}
                  <Nip05Handle
                    nip05={profile.nip05}
                    pubkey={pubkey}
                    className="inline-flex items-center gap-1 text-sm font-medium text-brand-link"
                    iconClassName="h-4 w-4"
                  />
                  {/* Their own things the lists hold, beside the handle that proves them: a GitHub account. */}
                  {pubkey && <PersonMarks pubkey={pubkey} nip05={profile.nip05} website={profile.website} />}
                  {/* "Follows you" is a fact about the two of you, not an action — it
                sits with the identity, beside the handle, where X, Bluesky and
                Mastodon put it (Benjamin, 2026-09-08: in the button row it read
                as a button that did nothing). */}
                  {followsYouChip}
                </div>
                {/* Someone else's handle on this profile: often a copy of theirs. Said, with a link to whose it is. */}
                <HandleOwnerWarning nip05={profile.nip05} pubkey={pubkey} className="mt-1.5" />
                {/* npub — subtle + copyable so logged-out visitors can verify identity. */}
                {npub && (
                  <div className="mt-1 flex items-center gap-1.5" data-testid="share-npub">
                    <code className="max-w-[170px] truncate font-mono text-xs text-slate-400 dark:text-slate-500 sm:max-w-[300px]">
                      {npub}
                    </code>
                    <button
                      type="button"
                      onClick={() => void npubCopy.copy(npub)}
                      className="shrink-0 p-0.5 text-slate-400 transition-colors hover:text-brand-primary dark:text-slate-500"
                      title={npubCopy.copied ? "Copied" : npubCopy.failed ? "Couldn't copy" : "Copy npub"}
                      data-testid="share-copy-npub"
                    >
                      {npubCopy.copied ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    </button>
                  </div>
                )}

                {/* Mobile: the Follow/⋯ actions in their own row under the identity so
              the primary button can fill the width. Contact icons live top-right
              (above), not here. */}
                {mobileFollowRow}

                {/* The bio: three lines at rest, all of it on a tap. Right under the
              identity — where every network puts it (Benjamin, 2026-09-08: it
              sat below a status, the key and an empty tag row). */}
                {!isHidden("bio") && profile.about && (
                  <ProfileBio text={profile.about} profiles={noteProfiles} tags={liveProfile.event?.tags} />
                )}
                {/* NIP-38 status — a live "now" line, quiet, under the bio (general + now-playing). */}
                {!isHidden("status") && status.general && (
                  <p
                    className="mt-1 text-sm leading-snug text-slate-600 dark:text-slate-300"
                    data-testid="share-status"
                  >
                    <EmojiText text={status.general.text} tags={status.general.tags} />
                  </p>
                )}
                {!isHidden("status") && status.music && (
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400" data-testid="share-status-music">
                    ♪ <EmojiText text={status.music.text} tags={status.music.tags} />
                  </p>
                )}

                {/* The facts under it — website, lightning (tap copies; Zap pays),
              linked accounts — as readable rows, not glyphs. */}
                <div className="contents" onPointerOver={preload(loadZap)} onFocusCapture={preload(loadZap)}>
                  <ProfileDetails
                    website={profile.website}
                    lud16={profile.lud16}
                    lud06={profile.lud06}
                    identities={isHidden("identities") ? [] : identities}
                    onZap={() => setZapOpen(true)}
                  />
                </div>

                {/* "Tagged as": what the network says about this person, counted from
              the configured trust perspective, and the "Tag this profile" button
              for a viewer who can sign. Reads from relays only, so the tags
              render for logged-out visitors too.
              These replaced the self-declared "What you do" role chips that used
              to sit below (the placeholder this slot's old TODO referred to).
              The `roles` field stays in ProfilePrefs so nobody's stored data is
              erased — it just no longer renders. */}
                <ProfileTagChips pubkey={pubkey} canTag={canTag} isOwner={isOwner} legacyRoles={legacyRoleLabels} />

                {/* The prompt half of Q2's "one-time, owner-prompted conversion".
              Only the owner sees it, only when they have roles that aren't
              tags yet, and only until they answer it once. */}
                {isOwner && canTag && pubkey && legacyRoleLabels.length > 0 && (
                  <LegacyRolePrompt pubkey={pubkey} legacyRoles={legacyRoleLabels} />
                )}

                {/* "Posts about": their top hashtags, as plain hashtag text so they
              don't read as tags. */}
                <TopicChips topics={isHidden("topics") ? [] : topics} />

                {/* Prominent, factual flag — when reported beyond the follower-scaled
              threshold (house POV → same verdict for every viewer). */}
                {isFlagged && (
                  <div
                    className="mt-3 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5"
                    data-testid="share-flag-banner"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                    <div className="min-w-0 text-xs leading-relaxed">
                      <span className="font-bold text-red-700">Flagged by the network</span>
                      <span className="text-red-700/90">
                        {" "}
                        — reported by {houseVerifiedReporters} verified{" "}
                        {houseVerifiedReporters === 1 ? "account" : "accounts"} in the network.
                      </span>{" "}
                      <Link
                        href={`/p/${rawId}/reporters`}
                        className="font-semibold text-red-700 underline underline-offset-2 hover:text-red-800"
                        data-testid="share-flag-reporters"
                      >
                        See who
                      </Link>
                      <span className="text-red-700/60"> · </span>
                      {/* TODO(phase2): point at /what-are-degrees once the explainer exists */}
                      <Link
                        href="/what-is-wot"
                        className="font-medium text-red-700/80 underline underline-offset-2 hover:text-red-800"
                      >
                        Why am I seeing this?
                      </Link>
                    </div>
                  </div>
                )}

                {/* Stats — one shared Verified/All lens for the whole block (tap the
              toggle to reveal how many bots the network filters out). Each
              count links to its full list. */}
                <div className="mt-2.5 space-y-1.5" data-testid="share-stats">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                      {(followingTotal != null || verifiedFollowing != null) && (
                        <Stat
                          verified={verifiedFollowing}
                          all={followingTotal}
                          verifiedLabel="Verified Following"
                          allLabel="Following"
                          href={`/p/${rawId}/following`}
                          lens={statLens}
                          testId="share-stat-following"
                        />
                      )}
                      {(verifiedFollowers != null || allFollowers != null) && (
                        <Stat
                          verified={verifiedFollowers}
                          all={allFollowers}
                          verifiedLabel="Verified Followers"
                          allLabel="All Followers"
                          href={`/p/${rawId}/followers`}
                          lens={statLens}
                          testId="share-stat-followers"
                        />
                      )}
                      {/* Degree (LinkedIn-style 1st/2nd/3rd) — a "good" metric, so it sits
                    on line 1. Measured from the ACTIVE perspective: the viewer under
                    personalized (when usable), House otherwise — including logged
                    out. Own profile shows only under House ("how far is Brainstorm
                    from me?"), and hides under personalized where from === to. */}
                      {hopsOrigin.origin &&
                        pubkey &&
                        (hopsOrigin.origin !== pubkey || hopsOrigin.originPov === "global") && (
                          <DegreeChip
                            fromPubkey={hopsOrigin.origin}
                            toPubkey={pubkey}
                            rawId={rawId}
                            pov={hopsOrigin.originPov}
                          />
                        )}
                    </div>
                    <NegativeSignalStats stats={stats} rawId={rawId} lens={statLens} isFlagged={isFlagged} />
                  </div>
                  {(verifiedFollowers != null || allFollowers != null) && (
                    <StatLensToggle value={statLens} onChange={setStatLens} />
                  )}
                </div>
                {/* end stats */}

                {/* Social proof — most-trusted accounts who follow them (LinkedIn/FB style),
              inline under the stats so it reads as a "who vouches for them" line
              rather than floating in a side rail. */}
                {!isHidden("followedBy") && (
                  <div className="mt-3">
                    <FollowedByRow people={topFollowers} total={verifiedFollowers} href={`/p/${rawId}/followers`} />
                  </div>
                )}

                {/* Trust reviews — what people who know them said, as a one-line
              summary under Followed-by that unfolds on tap. Silent for a
              signed-out reader when nobody has vouched. */}
                {pubkey && <TrustReviews pubkey={pubkey} personal={myPov} composeRequest={composeRequest} />}

                {/* Tenure / presence — Google-knowledge-panel "at a glance" line. */}
                {!isHidden("tenure") && (lastPostedAt > 0 || relayCount > 0) && (
                  <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500" data-testid="share-tenure">
                    {lastPostedAt > 0 && <>Last posted {relativeTime(lastPostedAt)}</>}
                    {lastPostedAt > 0 && relayCount > 0 && " · "}
                    {relayCount > 0 && (
                      <>
                        Active on {relayCount} relay{relayCount === 1 ? "" : "s"}
                      </>
                    )}
                  </p>
                )}

                {/* Logged-out → the Join conversion panel (leads with the personal
              connection). Logged-in relationship actions live under the WoT card
              (loggedInActions), not here. */}
                {!loggedIn && (
                  <div
                    className="mt-4 w-full rounded-2xl border border-brand-accent/25 bg-gradient-to-br from-brand-deep/[0.05] to-brand-accent/[0.08] p-4 shadow-sm sm:p-5"
                    data-testid="share-invite-panel"
                  >
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                      {/* Personal connection + value */}
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        {invitePicture && (
                          <MediaImg
                            src={invitePicture}
                            preset="avatar_sm"
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className={`hidden h-12 w-12 shrink-0 rounded-full object-cover sm:block ${(invitesOther ? null : tierRing(houseScore01)) ?? "shadow ring-2 ring-white"}`}
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-mono text-[11px] font-bold uppercase tracking-[0.2em] text-brand-link dark:text-brand-link">
                            Join Brainstorm
                          </div>
                          <h3
                            className="mt-0.5 text-lg font-bold leading-tight tracking-tight text-slate-900 dark:text-slate-100"
                            style={{ fontFamily: "var(--font-display)" }}
                          >
                            Connect with <EmojiText text={inviteName} tags={inviteEvent} />
                          </h3>
                          <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                            Real humans, not bots — join a network you own and you're instantly connected to{" "}
                            <EmojiText text={inviteName} tags={inviteEvent} />.
                          </p>
                        </div>
                      </div>
                      {/* CTA — right on desktop, full-width below on mobile */}
                      <div className="shrink-0 sm:text-right">
                        <Link
                          ref={inlineJoinRef}
                          href={`/login?invite=${inviteNpub}&next=${encodeURIComponent(`/p/${inviteNpub}`)}`}
                          className="inline-flex h-11 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-primary px-5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-primary-hover sm:w-auto"
                          data-testid="share-wot-cta"
                        >
                          Join free <ArrowRight className="h-4 w-4" />
                        </Link>
                        <div className="mt-2 text-center text-xs text-slate-400 dark:text-slate-500 sm:text-right">
                          Free · no email · a minute
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {foundViaRelays && (
                  <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs text-slate-400 dark:text-slate-500">
                    <Wifi className="h-3.5 w-3.5" /> Fetched live from relays — not yet indexed by Brainstorm.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Content teasers */}
        <div className="mt-5 flex flex-col gap-5">
          {hasContent && (
            <p className="px-1 text-xs text-slate-400 dark:text-slate-500" data-testid="share-teaser-caption">
              A few highlights — open the full profile in an app to see everything.
            </p>
          )}
          {/* Featured — the person's pinned post/article, up top. */}
          {featured && !isHidden("featured") && (
            <ContentTeaserBlock
              icon={<PinIcon className="h-4 w-4" />}
              title="Featured"
              testId="share-block-featured"
              className={orderClass("featured")}
            >
              {READER_KINDS.has(featured.kind) ? (
                <EmbeddedArticleCard
                  event={featured}
                  author={{
                    name: profile.name,
                    display_name: profile.display_name,
                    picture: profile.picture,
                    nip05: profile.nip05,
                  }}
                />
              ) : (
                <ShareNoteCard
                  event={featured}
                  profiles={noteProfiles}
                  eventsById={eventsById}
                  addrByCoord={addrByCoord}
                  href={eventPath(featured, relayHints)}
                  forceExpanded
                  tags={noteTags?.get(featured.id)?.tags}
                />
              )}
            </ContentTeaserBlock>
          )}
          {/* Events — upcoming leads; a small, muted "Past events" group below. */}
          {(calendarEvents.upcoming.length > 0 || calendarEvents.past.length > 0) && !isHidden("events") && (
            <ContentTeaserBlock
              icon={<CalendarDays className="h-4 w-4" />}
              title={calendarEvents.upcoming.length > 0 ? "Upcoming events" : "Past events"}
              onViewAll={() => viewAllIn("events")}
              testId="share-block-events"
              className={orderClass("events")}
            >
              <div className="space-y-2">
                {calendarEvents.upcoming.map((ev) => (
                  <EventRow key={ev.id} event={ev} href={eventPath({ id: ev.id, pubkey }, relayHints)} />
                ))}
                {calendarEvents.upcoming.length > 0 && calendarEvents.past.length > 0 && (
                  <p
                    className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500"
                    data-testid="share-events-past-label"
                  >
                    Past events
                  </p>
                )}
                {calendarEvents.past.map((ev) => (
                  <EventRow key={ev.id} event={ev} past href={eventPath({ id: ev.id, pubkey }, relayHints)} />
                ))}
              </div>
            </ContentTeaserBlock>
          )}
          <SellingBlock
            pubkey={pubkey}
            relayHints={relayHints}
            hidden={isHidden("selling")}
            className={orderClass("selling")}
            onCount={setSellingCount}
          />

          {articles.length > 0 && !isHidden("articles") && (
            <ContentTeaserBlock
              icon={<FileText className="h-4 w-4" />}
              title="Articles"
              onViewAll={() => viewAllIn("articles")}
              testId="share-block-articles"
              className={orderClass("articles")}
            >
              <div className="space-y-3">
                {articleEvents.map((ev) => (
                  <EmbeddedArticleCard
                    key={ev.id}
                    event={ev as MinimalEvent}
                    author={{
                      name: profile.name,
                      display_name: profile.display_name,
                      picture: profile.picture,
                      nip05: profile.nip05,
                    }}
                  />
                ))}
              </div>
            </ContentTeaserBlock>
          )}

          {/* Notes — every block here shares the section's place and its switch:
              a curated list on top (when nothing is pinned), Latest notes, then
              a block per topic the author keeps coming back to. */}
          {notesLayout.top && !isHidden("notes") && (
            <ContentTeaserBlock
              icon={<Newspaper className="h-4 w-4" />}
              title={notesLayout.top.topic.label}
              viewAllHref={scopedSearchHref(pubkey, "notes", topicSearchWords(notesLayout.top.topic))}
              testId="share-block-top"
              className={orderClass("notes")}
            >
              <TopStories events={notesLayout.top.events as MinimalEvent[]} hrefOf={noteHref} fallback={noteCard} />
            </ContentTeaserBlock>
          )}
          {(noteEvents.length > 0 || notesLayout.more.length > 0) && !isHidden("notes") && (
            <ContentTeaserBlock
              icon={<MessageSquare className="h-4 w-4" />}
              title="Latest notes"
              onViewAll={() => viewAllIn("notes")}
              testId="share-block-notes"
              className={orderClass("notes")}
            >
              {notesLayout.more.length > 0 && (
                <div
                  className={cn(
                    "flex flex-wrap items-baseline gap-x-3 gap-y-1",
                    noteEvents.length > 0 && "mb-4 border-b border-slate-100 pb-4 dark:border-slate-800/60",
                  )}
                  data-testid="share-more-topics"
                >
                  <span className="text-xs text-slate-500 dark:text-slate-400">More topics</span>
                  {notesLayout.more.map((t) => (
                    <Link
                      key={t.key}
                      href={scopedSearchHref(pubkey, "notes", topicSearchWords(t))}
                      className="whitespace-nowrap text-xs font-semibold text-brand-link underline-offset-2 hover:underline"
                    >
                      {t.label}
                    </Link>
                  ))}
                </div>
              )}
              {renderNoteList(noteEvents)}
            </ContentTeaserBlock>
          )}
          {!isHidden("notes") &&
            notesLayout.blocks.map(({ topic, events }) => (
              <ContentTeaserBlock
                key={topic.key}
                icon={topicIcon(topic)}
                title={topic.label}
                viewAllHref={scopedSearchHref(pubkey, "notes", topicSearchWords(topic))}
                testId="share-block-topic"
                className={orderClass("notes")}
              >
                <TopicStories events={events as MinimalEvent[]} hrefOf={noteHref} fallback={noteCard} />
              </ContentTeaserBlock>
            ))}

          {gridPhotos.length > 0 && !isHidden("photos") && (
            <ContentTeaserBlock
              icon={<ImageIcon className="h-4 w-4" />}
              title="Photos"
              onViewAll={() => viewAllIn("media")}
              testId="share-block-photos"
              className={orderClass("photos")}
            >
              <div className="grid grid-cols-3 gap-2">
                {gridPhotos.map((photo) => (
                  <Link
                    key={photo.url}
                    href={eventPath({ id: photo.id, pubkey: photo.pubkey }, relayHints)}
                    className="group relative block aspect-square overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800"
                    data-testid="share-photo-tile"
                  >
                    <MediaImg
                      src={photo.url}
                      preset="media_320"
                      alt=""
                      loading="lazy"
                      decoding="async"
                      // A thumbnail that fails gets one try at the original (MediaImg);
                      // only the original failing makes the photo broken.
                      onError={(e) => {
                        if (e.currentTarget.src.includes("/media_320/")) return;
                        setBrokenPhotos((prev) => (prev.has(photo.url) ? prev : new Set(prev).add(photo.url)));
                      }}
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  </Link>
                ))}
              </div>
            </ContentTeaserBlock>
          )}

          <VideosBlock
            pubkey={pubkey}
            videos={videos}
            author={{ name: displayName, npub, picture: profile.picture ?? null }}
            relayHints={relayHints}
            hidden={isHidden("videos")}
            className={orderClass("videos")}
          />

          {audio.native.length + audio.songs.length > 0 && !isHidden("audio") && (
            <ContentTeaserBlock
              icon={<Headphones className="h-4 w-4" />}
              title="Audio"
              onViewAll={() => viewAllIn("music")}
              testId="share-block-music"
              className={orderClass("audio")}
            >
              <div className="space-y-2">
                {audio.native.map((t) => (
                  <EmbeddedTrackCard
                    key={t.id}
                    id={t.id}
                    title={t.title}
                    artist={t.artist}
                    cover={t.cover}
                    audio={t.audio}
                    genre={t.genre}
                    href={eventPath({ id: t.id, pubkey }, relayHints)}
                    onZap={profile.lud16 ? () => setZapOpen(true) : undefined}
                  />
                ))}
                {audio.songs.map((song) => (
                  <WavlakeSongCard key={song.id} song={song} />
                ))}
              </div>
            </ContentTeaserBlock>
          )}

          {/* Live — live now + upcoming streams (NIP-53). Click opens the viewer. */}
          {liveStreams.has && !isHidden("live") && (
            <ContentTeaserBlock
              icon={<Radio className="h-4 w-4" />}
              title={liveStreams.liveNow.length > 0 ? "Live now" : "Upcoming live"}
              onViewAll={() => viewAllIn("live")}
              testId="share-block-live"
              className={orderClass("live")}
            >
              <div className="space-y-2">
                {[...liveStreams.liveNow, ...liveStreams.upcoming].map((s) => {
                  const isLive = s.live;
                  const body = (
                    <>
                      <MediaImg
                        src={s.image || liveDefault}
                        preset="media_320"
                        alt=""
                        loading="lazy"
                        decoding="async"
                        // Out of tries (thumbnail, then the original): the default stands in.
                        fallback={
                          <img
                            src={liveDefault}
                            alt=""
                            className="h-14 w-14 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
                          />
                        }
                        className="h-14 w-14 shrink-0 rounded-lg bg-slate-100 object-cover dark:bg-slate-800"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          {isLive && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-red-600">
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" /> Live
                            </span>
                          )}
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{s.title}</p>
                        </div>
                        <p
                          className={`mt-0.5 truncate text-xs ${isLive ? "font-semibold text-red-600" : "text-slate-500 dark:text-slate-400"}`}
                        >
                          {isLive ? "Watch live →" : s.timing}
                        </p>
                      </div>
                    </>
                  );
                  return (
                    <Link
                      key={s.id}
                      href={eventPath({ id: s.id, pubkey: s.pubkey }, [
                        "wss://relay.zap.stream",
                        "wss://relay.nostr.band",
                      ])}
                      className={`flex items-center gap-3 rounded-xl border bg-white p-3 transition-colors hover:border-slate-300 dark:bg-slate-900 dark:hover:border-slate-700 ${isLive ? "border-red-200" : "border-slate-200 dark:border-slate-800"}`}
                      data-testid="share-live-row"
                    >
                      {body}
                    </Link>
                  );
                })}
              </div>
            </ContentTeaserBlock>
          )}

          {!profileLoading && !hasContent && (
            <EmptyState
              icon={FileQuestion}
              title="Nothing public yet"
              description="This profile hasn't shared any public posts, media, or details we can show here."
            />
          )}
        </div>

        {/* Footer */}
        <div className="mb-2 mt-6 text-center">
          <p className="text-xs text-slate-400 dark:text-slate-500">
            Shared via{" "}
            <Link href="/" className="font-semibold text-brand-deep hover:underline">
              Brainstorm
            </Link>{" "}
            — trust, made visible.
          </p>
        </div>

        {/* Sticky mobile Join bar — a persistent CTA as a logged-out visitor scrolls.
            It sits on the tab bar, which already clears the home indicator, so it adds
            no safe-area padding of its own (that was an empty band between the two).
            Out of the way while the reader scrolls down or the in-page one is in view:
            the pair took a quarter of the screen the whole way down. 
            Below the tab bar (z-30 under its z-40): sliding away, it passes behind it
            rather than over the tab labels. */}
        {!loggedIn && (
          <>
            <div className="h-16 sm:hidden" aria-hidden />
            <div
              className={cn(
                "fixed inset-x-0 bottom-[max(var(--bs-bottom-chrome,0px),env(safe-area-inset-bottom))] z-30 border-t border-slate-200 bg-white/95 px-4 py-2 shadow-[0_-2px_12px_rgba(0,0,0,0.06)] backdrop-blur transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none dark:border-slate-800 dark:bg-slate-900/95 sm:hidden",
                !stickyJoinShown && "pointer-events-none translate-y-full opacity-0",
              )}
              aria-hidden={!stickyJoinShown || undefined}
              data-testid="share-invite-sticky"
            >
              <Link
                href={`/login?invite=${inviteNpub}&next=${encodeURIComponent(`/p/${inviteNpub}`)}`}
                tabIndex={stickyJoinShown ? undefined : -1}
                className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-brand-primary text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-primary-hover"
                data-testid="share-wot-cta-sticky"
              >
                Join free — connect with <EmojiText text={inviteName.split(" ")[0] || inviteName} tags={inviteEvent} />{" "}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </>
        )}

        {/* Its module is the page's own (useScorePov), so there is nothing to
            split off — but a closed dialog still costs a render each time. */}
        {scoreModalOpened && (
          <TrustScoreModal
            open={scoreModalOpen}
            onOpenChange={setScoreModalOpen}
            scores={{ personalized: score01, global: houseScore01 }}
          />
        )}
        {profile.lud16 && zapOpened && (
          <Suspense fallback={null}>
            <LazyZapModal
              open={zapOpen}
              onOpenChange={setZapOpen}
              recipientPubkey={pubkey}
              lud16={profile.lud16}
              displayName={displayName}
              picture={profile.picture}
            />
          </Suspense>
        )}

        {/* Owner-only inline personalization (NIP-78). */}
        {isOwner && !editing && (
          <button
            type="button"
            onClick={startCustomize}
            onPointerEnter={preload(loadCustomizer)}
            onFocus={preload(loadCustomizer)}
            className="fixed bottom-[calc(1rem+var(--bs-bottom-chrome,0px)+var(--bs-corner-chrome,0px))] right-4 z-40 inline-flex items-center gap-1.5 rounded-full bg-brand-primary px-4 py-2.5 text-sm font-semibold text-white shadow-lg transition-colors hover:bg-brand-primary-hover"
            data-testid="customize-open"
          >
            <SlidersHorizontal className="h-4 w-4" /> Customize
          </button>
        )}
        {isOwner && customizerOpened && (
          <Suspense fallback={null}>
            <LazyProfileCustomizer
              open={editing}
              draft={draft}
              onChange={updateDraft}
              onSave={() => void saveCustomize()}
              onCancel={cancelCustomize}
              saving={savingPrefs}
              error={prefsError}
              followerCandidates={followerCandidates}
              emptyKeys={emptyKeys}
            />
          </Suspense>
        )}
      </ShareNavProvider>
    </ShareShell>
  );
}

/** The profile's share sheet, minting a short link only once it is open. */
function ProfileShareSheet({
  relays,
  ...props
}: Omit<React.ComponentProps<typeof ShareProfileModal>, "shareUrl"> & { relays: string[] }) {
  const shareUrl = useShortLink({ ...profileShortLink(props.npub, relays), enabled: props.open });
  const opened = useOpenedOnce(props.open);
  if (!opened) return null;
  return (
    <Suspense fallback={null}>
      <LazyShareProfileModal {...props} shareUrl={shareUrl} />
    </Suspense>
  );
}

function ShareShell({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="flex min-h-page flex-col bg-[#F8FAFC] font-sans text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <PublicPageHeader actions={actions} />
      <main className={cn(pageWidth("standard"), "flex-1 py-6")}>{children}</main>
    </div>
  );
}

function NotFoundCard({ rawId }: { rawId: string }) {
  return (
    <div
      className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900"
      data-testid="share-not-found"
    >
      <h1
        className="text-xl font-bold text-slate-900 dark:text-slate-100"
        style={{ fontFamily: "var(--font-display)" }}
      >
        Profile not found
      </h1>
      <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
        "{rawId.slice(0, 24)}
        {rawId.length > 24 ? "…" : ""}" isn't a valid profile link. Share links look like{" "}
        <span className="font-mono">/p/npub1…</span>.
      </p>
      <Link
        href="/"
        className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-link hover:underline"
      >
        Go to Brainstorm <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

function safeNpub(pubkey: string): string {
  try {
    return npubFromPubkey(pubkey);
  } catch {
    return "";
  }
}
