/**
 * Every localStorage row that belongs to one Account, declared in one place.
 *
 * v1 kept a hand-written list of keys inside `logout()`, so every new
 * per-account row needed a logout edit and the list drifted from what the app
 * actually wrote. Here a namespace is declared once and both clears read the
 * same registry.
 *
 * A row belongs to a pubkey when it is `<namespace>:<pubkey>` or sits under
 * `<namespace>:<pubkey>:…` — the two shapes the app writes.
 */

/** How far a row outlives the Session it was written in. */
type Lifetime =
  /** Session-driven view state: signing out is what ends it. */
  | "session"
  /** The Account's own state: it lives as long as the Account is on this device. */
  | "device";

const NAMESPACES = {
  // scoring run markers — they describe a Session's progress, not the identity
  brainstorm_calc_triggered_at: "session",
  brainstorm_calc_pill_dismissed: "session",
  brainstorm_calc_completed: "session",
  brainstorm_calc_active: "session",
  brainstorm_scores_ready_nudge: "session",

  // Nothing writes it now: the app no longer starts a calculation on its own
  // (the server's scheduler takes any account that follows somebody). Older
  // versions left the marker, and an Account leaving the device takes it along.
  brainstorm_auto_score_kicked: "device",
  brainstorm_known_follows: "device",
  brainstorm_known_followers: "device",
  brainstorm_invite_card_seen: "device",
  // Nothing writes it since #270, but older versions left a score history here,
  // and an Account leaving the device takes that with it too.
  brainstorm_score_journal: "device",
  brainstorm_network_alerts_ignored: "device",
  brainstorm_network_alerts_seen: "device",
  brainstorm_network_alerts_acted: "device",
  brainstorm_alert_prefs_dirty: "device",
  brainstorm_alerts_collapsed: "device",
  brainstorm_alerts_clear_dismissed: "device",
  brainstorm_personalization: "device",
  // The hashes of files in posts published from here (services/postUploads): never asked to be deleted.
  brainstorm_files_out: "device",
  brainstorm_profile_prefs_draft: "device",
  // Both are keyed by pubkey by hand rather than through `accountKey`, which is
  // how they went unregistered — and unregistered means "let this account go for
  // good" left its search history and its filter preset on the device.
  brainstorm_recent_searches: "device",
  brainstorm_trust_preset: "device",
  brainstorm_postsignup_dismissed: "device",
  // The first run (/start) was finished or skipped: never sent there again.
  brainstorm_first_run: "device",
  brainstorm_activate_nudge_dismissed: "device",
  brainstorm_invite_cta_dismissed: "device",
  brainstorm_activate_seen: "device",
  brainstorm_nip85_dismissed_at: "device",
  // Follows are published and their scores not started yet (services/scoringDue): the next visit starts them.
  brainstorm_scoring_due: "device",
  brainstorm_nip85_consent: "device",
  brainstorm_assistant: "device",
  // What was said to the Brainstorm Assistant, and the drafts it holds (components/items/assistant).
  brainstorm_assistant_chat: "session",
  // Answers and quotes begun where a post is read, not published yet (lib/answerDrafts).
  brainstorm_answer_drafts: "session",
  // Articles being written (lib/articles/drafts): days of work, so signing out doesn't end them.
  brainstorm_article_drafts: "device",
  // And posts (lib/postDrafts): they say they are saved.
  brainstorm_post_drafts: "device",
  // What this device last met of their shared copies, and whether an outside signer may sync them
  // (lib/articles/drafts `SyncRow`).
  brainstorm_article_sync: "device",
  brainstorm_post_sync: "device",
  // Which of the account's saved AI model keys it last used there, and the model picked for each
  // provider (components/items/assistant/modelSource). Never a key.
  brainstorm_assistant_model: "device",
  // Whether the account named Brainstorm AI as its model, over any key it saved (lib/houseChoice):
  // the chat, the paper and the AI model settings read the same answer.
  brainstorm_house_chosen: "device",
  // Marks of what the account saved (lib/saves `markOf`), to show it as saved without asking their signer.
  // They say nothing by themselves, but go at sign-out all the same: what was saved is private.
  brainstorm_saved: "session",
  // The searches on the account's dashboard and when each was last looked at here (services/savedSearches):
  // what someone looks for is private, so it goes at sign-out, and comes back from their own locked copy.
  brainstorm_saved_searches: "session",
  // The screens the account kept from the chat: their programs (lib/assistant/screens/kept).
  brainstorm_screens: "device",
  // When they last looked at their notifications here, and whether this device shows them (lib/noticePrefs).
  brainstorm_notices: "device",
  brainstorm_relay_auth: "device",
  // Who the articles on the dashboard come from: the reader's follows' follows, tallied (hooks/useNetworkArticles).
  brainstorm_article_authors: "session",
  // What the reader read, accepted, pinned and hid in Messages, and their timers.
  // Keyed by the people they talk to, so it goes at sign-out with the sealed
  // message cache (lib/dm/cache): a shared device keeps no trace of who. Pinned,
  // muted and accepted come back at the next sign-in from the account's own
  // encrypted copy (lib/dm/prefsSync).
  brainstorm_dm_prefs: "session",
  // Today's front page: whether this account publishes to its Observer, and whether it
  // has seen (and accepted) the notice that the Observer is public.
  "frontPage:publish": "device",
  "frontPage:observerNotice": "device",
  // The look their schedule last named for the paper, for while the schedule is locked.
  "frontPage:look": "device",
  // Whether this account has been through, or left, the Observer's first-run questions.
  "frontPage:firstRun": "device",
  // The runner (their Brainstorm Assistant) the account's own schedule last named: whose
  // Observer site for them the device keeps (lib/eventCache).
  brainstorm_observer_runner: "device",
  // The model this account last printed with per endpoint (`frontPage:model:<pubkey>:<url>`):
  // what the schedule's first edit migrates as its `model`.
  "frontPage:model": "device",
  // The papers this account printed in this browser (day, lead headline, the Kitchen's
  // recipe): the next edition's number, recent headlines and recipes not to run again.
  "frontPage:prints": "device",
  // How this browser's own prints were made (tokens, time, people), for "About this edition".
  "frontPage:facts": "device",
  // The papers this account printed here whose published copy leaves out what the reader
  // keeps private (services/printJob `readWhole`), whole. Signing out ends them: a shared
  // device keeps no copy of what was kept off the public site.
  "frontPage:whole": "session",
  // A Routstr purchase in flight (lib/routstrPurchase): the bolt11 and invoice id, and a
  // bought key only until it is saved to kind 12000. The one payment record the app keeps
  // here; it outlives a sign-out, since money in flight must, and goes with the Account.
  "routstr:pending": "device",
} as const satisfies Record<string, Lifetime>;

/**
 * sessionStorage rows (this tab only) that belong to one Account: they go at sign-out
 * too, so the next person to sign in on this tab doesn't find the last one's paper.
 */
const TAB_NAMESPACES = ["frontPage:last"] as const;

export type TabNamespace = (typeof TAB_NAMESPACES)[number];

/** The sessionStorage row this namespace keeps for one Account. */
export function tabKey(namespace: TabNamespace, pubkey: string): string {
  return `${namespace}:${pubkey}`;
}

function clearTab(pubkey: string): void {
  try {
    for (const ns of TAB_NAMESPACES) sessionStorage.removeItem(tabKey(ns, pubkey));
  } catch {
    /* private browsing, or storage already gone */
  }
}

export type AccountNamespace = keyof typeof NAMESPACES;

/** The row this namespace keeps for one Account. */
export function accountKey(namespace: AccountNamespace, pubkey: string): string {
  return `${namespace}:${pubkey}`;
}

function keysFor(pubkey: string, lifetimes: readonly Lifetime[]): string[] {
  const prefixes = (Object.keys(NAMESPACES) as AccountNamespace[])
    .filter((ns) => lifetimes.includes(NAMESPACES[ns]))
    .map((ns) => accountKey(ns, pubkey));
  const found: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (prefixes.some((p) => key === p || key.startsWith(`${p}:`))) found.push(key);
  }
  return found;
}

function clear(pubkey: string, lifetimes: readonly Lifetime[]): void {
  if (!pubkey) return;
  try {
    // collected first: removing mid-iteration reindexes what `key(i)` returns
    for (const key of keysFor(pubkey, lifetimes)) localStorage.removeItem(key);
  } catch {
    /* private browsing, or storage already gone */
  }
}

/**
 * Sign-out: the Account keeps its place on this device, so only the state its
 * Session drove goes. Signing back in starts the scoring markers clean rather
 * than resuming a run that ended with the Session.
 */
export function clearSessionScopedStorage(pubkey: string): void {
  clear(pubkey, ["session"]);
  clearTab(pubkey);
}

/** The Account is leaving this device — everything it kept here goes with it. */
export function clearAccountStorage(pubkey: string): void {
  clear(pubkey, ["session", "device"]);
  clearTab(pubkey);
}
