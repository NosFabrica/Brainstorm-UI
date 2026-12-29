import { normalizeServer } from "@/lib/serverAddress";
import { env } from "@/lib/runtimeEnv";

/**
 * An EMPTY value means UNSET, not `false`.
 *
 * `runtimeEnv` coerces every missing key to `""`, never `undefined`, so
 * treating `""` as an explicit `false` made the `fallback` argument
 * unreachable for every VITE_* flag in this app — a flag that needed to
 * default ON silently stayed off. Only an explicit falsey word turns a flag
 * off; anything else falls through to the fallback.
 */
export const boolEnv = (value: string | undefined, fallback: boolean): boolean => {
  if (value === undefined) return fallback;
  const v = value.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes" || v === "on") return true;
  if (v === "false" || v === "0" || v === "no" || v === "off") return false;
  return fallback;
};

/** Staging's two hosts (SECURITY.md). Production is every host not named here, so an unlisted one stays off. */
const STAGING_HOSTS = ["brainstorm-staging.nosfabrica.com", "brainstorm-staging.relay.tools"];

/**
 * Whether this page is staging or a local copy: for work staging shows and
 * production doesn't yet. Decided by the page's own host, so it ships with the
 * UI image and needs no deployment setting.
 */
export function onStagingHost(host = typeof window !== "undefined" ? window.location.hostname : ""): boolean {
  return STAGING_HOSTS.includes(host) || host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
}

/**
 * Where the photos, videos and audio people add go: a Blossom server that checks each one for
 * illegal images before anyone can see it. Null until a deployment names one (VITE_PHOTO_SERVER),
 * and then there are none: an address is the only switch, so they can't be on with nowhere that checks them.
 */
export function photoServerOf(said: string | undefined): string | null {
  const server = normalizeServer(said ?? "");
  return server?.startsWith("https://") ? server : null;
}
export const PHOTO_SERVER = photoServerOf(env.VITE_PHOTO_SERVER);

export const FEATURES = {
  agentSuite: boolEnv(env.VITE_FEATURE_AGENT_SUITE, false),
  assistantsAdmin: boolEnv(env.VITE_FEATURE_ASSISTANTS_ADMIN, false),
  /**
   * observer-service runs with Brainstorm's fallback writer (its FALLBACK_URL): a morning
   * paper the Assistant has no key for is written by Brainstorm's model instead, run by
   * GetSoundAI, so the schedule says so rather than asking for a key. Off where the service
   * has no fallback, or the notice would promise a paper that never prints.
   */
  observerFallback: boolEnv(env.VITE_FEATURE_OBSERVER_FALLBACK, false),
  /**
   * The Assistant's chat for every signed-in reader, not only admins (AssistantProvider). On
   * where Brainstorm AI answers readers (the server's AI_GATEWAY_READERS_ENABLED), so a reader
   * with no key of their own can talk to it at once; off, it stays an admin's.
   */
  assistantForAll: boolEnv(env.VITE_FEATURE_ASSISTANT_FOR_ALL, false),
  /**
   * All's tag filters and the tabs of the tags the words name. Staging only: the
   * filters are found among the results loaded so far, not every result, and
   * that can't ship to production (2026-11-18). Delete the host check to ship.
   * A Dictionary list's tab offers its tags everywhere: those come from the
   * house's lists of its items, every one of them (components/search/SearchResults).
   */
  searchTagFilters: onStagingHost(),
  /**
   * What the Assistant's chat drafts besides posts, each switched on by itself: staging first
   * (2026-12-22). The public site waits for the content policy. Off, its button, its line in the
   * / menu and its drafts are all gone.
   */
  chatReplies: onStagingHost(),
  chatComments: onStagingHost(),
  chatQuotes: onStagingHost(),
  /** The screens the chat builds by writing a program (docs/adr/0016), and the page of those kept. */
  chatScreens: onStagingHost(),
  /**
   * The chat proposing a follow, unfollow, mute, report, repost or reaction for the reader to confirm, and the same
   * from a screen it built (docs/adr/0017). Reposts also need `reposts`.
   */
  chatActions: onStagingHost(),
  /** The chat proposing a Nostr event of any kind for the reader to sign (docs/adr/0018). Reading them needs no switch. */
  chatSigning: onStagingHost(),
  /**
   * "Think longer" in the chat: Brainstorm AI's reasoning model in place of its one for tools, where the server lists
   * it. Staging only until that model is seen to use the chat's tools (docs/adr/0014).
   */
  chatReasoning: onStagingHost(),
  /** Threads: several posts drafted and published as one. */
  chatThreads: onStagingHost(),
  /** Drafting calendar events and polls in the chat: each waits for the same policy. */
  chatEvents: onStagingHost(),
  chatPolls: onStagingHost(),
  /** "Is my account healthy?": the chat's account check, and its card's test of sending to the reader's own relays. */
  chatHealth: onStagingHost(),
  /** Maybe beside "I'm going", and answering events from the chat's cards. */
  rsvps: onStagingHost(),
  /** Saving things for later, privately: the bookmark on cards and pages, and the Saved page. */
  saves: onStagingHost(),
  /** Searches kept on the dashboard, each showing the newest it finds. */
  savedSearches: onStagingHost(),
  /** Reposting, from under a post and from its menus: waits for the same policy. */
  reposts: onStagingHost(),
  /** Creating things to publish: the page at /create, for posts and articles, and the chat's drafts of articles. Waits for the same policy. */
  articles: onStagingHost(),
  /** Photos in an article, and photos, video and audio on the Create page (PHOTO_SERVER). */
  photos: onStagingHost() && !!PHOTO_SERVER,
  /** The bell and the Notifications page: who replied to, commented on, quoted, named or reposted the reader. */
  notices: onStagingHost(),
} as const;

export type FeatureFlag = keyof typeof FEATURES;
