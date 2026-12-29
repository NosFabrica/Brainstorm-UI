/**
 * The pages of Brainstorm the Assistant's chat can take the person to
 * (./pages `open_page`), each with what is done there, so "how do I change
 * my DM settings?" is answered and lands on Settings › Messages.
 *
 * Only these: the model names one by its key and is never given a path to make
 * up, so it can't send anyone off the site or to a page that isn't there. A
 * page that needs someone or something (a person's profile, a hashtag, a
 * search) takes it as `about`, checked here. Admins' pages are left out, as are
 * the Settings tabs and views that are admins' only (lib/settingsTab).
 *
 * Every route in App.tsx is here or in `LEFT_OUT`, with why
 * (./catalog.test.ts fails otherwise): a page added to the app is
 * added here, or said not to be one to send anyone to.
 */
import { nip19 } from "nostr-tools";
import { FEATURES } from "@/config/featureFlags";
import { profilePath } from "@/lib/shareId";
import { SEARCH_TABS, searchHref } from "@/lib/assistant/search/search";

export interface AssistantPage {
  /** How the model names it. */
  key: string;
  /** Where it is, as the person reads it in the chat. */
  name: string;
  /** What is there, and what is done there: what the model goes by. */
  holds: string;
  /** Its path, or how to make it from `about` (null: `about` won't do). */
  path: string | ((about: string, tab?: string) => string | null);
  /** What `about` is, for a page that needs one. */
  about?: string;
}

/** A person, by their npub, nprofile or hex key: their profile's path. */
function personPath(about: string): string | null {
  const said = about.trim().replace(/^nostr:/i, "");
  if (/^[0-9a-f]{64}$/i.test(said)) return profilePath(said.toLowerCase());
  try {
    const decoded = nip19.decode(said);
    if (decoded.type === "npub") return profilePath(decoded.data);
    // Its key alone: relays named by the model, which may have read them in someone's post, are not
    // where the reader's browser is sent.
    if (decoded.type === "nprofile") return profilePath(decoded.data.pubkey);
  } catch {
    // Not a key: no profile to open.
  }
  return null;
}

function hashtagPath(about: string): string | null {
  const tag = about.trim().replace(/^#/, "");
  return /^[\p{L}\p{N}_-]{1,64}$/u.test(tag) ? `/t/${encodeURIComponent(tag.toLowerCase())}` : null;
}

/** The search, on one of its tabs where one is named (lib/assistant/search): Top otherwise. */
function searchPath(about: string, tab?: string): string | null {
  const q = about.trim().slice(0, 200);
  if (!q) return null;
  return tab && tab in SEARCH_TABS ? searchHref(q, tab) : `/?q=${encodeURIComponent(q)}`;
}

export const ASSISTANT_PAGES: readonly AssistantPage[] = [
  // Settings, tab by tab.
  {
    key: "settings-profile",
    name: "Settings › Profile",
    holds: "Their profile (name, picture, bio, website), their account and key backup, and signing out.",
    path: "/settings",
  },
  {
    key: "settings-backup",
    name: "Settings › Profile › Back up your key",
    holds: "Backing up or exporting their private key, so they can sign in on another device.",
    path: "/settings?focus=backup",
  },
  {
    key: "settings-connected-apps",
    name: "Settings › Profile › Connected apps",
    holds: "The apps and AI agents they've let into their account (the Brainstorm MCP), and taking that access back.",
    path: "/settings?focus=connected-apps",
  },
  {
    key: "settings-trust",
    name: "Settings › Trust & Search",
    holds:
      "How their web of trust is worked out: the trust preset, recalculating their scores (GrapeRank), network alerts, what search shows them, and personalization.",
    path: "/settings?tab=trust",
  },
  {
    key: "settings-tag-relays",
    name: "Settings › Trust & Search › Where tags come from",
    holds: "Which relays tags are read from and written to.",
    path: "/settings?tab=trust&focus=tag-relays",
  },
  {
    key: "settings-messages",
    name: "Settings › Messages",
    holds:
      "Private messages (DMs): where people send them messages, who goes straight to their chats and who waits as a request, and the default disappearing-message timer.",
    path: "/settings?tab=messages",
  },
  {
    key: "settings-file-servers",
    name: "Settings › Messages › File servers",
    holds: "The servers (Blossom) their pictures and files are uploaded to.",
    path: "/settings?tab=messages&focus=file-servers",
  },
  {
    key: "settings-assistant",
    name: "Settings › Assistants › Yours",
    holds: "Their Brainstorm Assistant: its profile, turning it on, and whether it matches their voice and style.",
    path: "/settings?tab=assistants&view=yours",
  },
  {
    key: "settings-treasure-map",
    name: "Settings › Assistants › Treasure Map",
    holds: "Their Treasure Map: which Assistant does which duty for them.",
    path: "/settings?tab=assistants&view=map",
  },
  {
    key: "settings-ai-model",
    name: "Settings › Assistants › AI model",
    holds: "The AI model this chat and their paper think with: their own provider keys, or Brainstorm AI.",
    path: "/settings?tab=assistants&view=ai",
  },
  {
    key: "settings-billing",
    name: "Settings › Billing",
    holds: "Their plan and subscription: changing, paying for, or cancelling it.",
    path: "/settings?tab=billing",
  },
  // The places they use.
  {
    key: "dashboard",
    name: "Dashboard",
    holds: `Their home: their network's latest posts and their trust at a glance${FEATURES.savedSearches ? ", and the searches they keep an eye on" : ""}.`,
    path: "/dashboard",
  },
  {
    key: "messages",
    name: "Messages",
    holds: "Their private conversations (DMs): reading and writing them.",
    path: "/messages",
  },
  ...(FEATURES.notices
    ? [
        {
          key: "notifications",
          name: "Notifications",
          holds: "Who replied to, commented on, quoted, mentioned or reposted them.",
          path: "/notifications",
        },
      ]
    : []),
  ...(FEATURES.saves
    ? [
        {
          key: "saved",
          name: "Saved",
          holds: "What they saved for later: posts, articles, events, places and the rest. Only they can see it.",
          path: "/saved",
        },
      ]
    : []),
  ...(FEATURES.articles
    ? [
        {
          key: "create",
          name: "Create",
          holds:
            "Writing a post, a thread or an article (long-form) themselves, to publish. It opens on an empty post.",
          path: "/create",
        },
        {
          key: "drafts",
          name: "Your drafts",
          holds:
            "Everything they've begun and not published: posts, threads and articles, what you drafted for them in any chat, and replies begun under posts.",
          path: "/create/drafts",
        },
        {
          key: "published",
          name: "Published",
          holds: "The posts and articles they've published, the newest first, each to open, and articles to edit.",
          path: "/create/published",
        },
      ]
    : []),
  {
    key: "alerts",
    name: "Alerts",
    holds: "Accounts in their network that others have flagged or reported.",
    path: "/alerts",
  },
  {
    key: "network",
    name: "Your network",
    holds: "The people they follow, mute and trust, and who trusts them.",
    path: "/network",
  },
  {
    key: "insights",
    name: "Insights",
    holds: "Their trust scores and how they've changed, and their usage.",
    path: "/insights",
  },
  { key: "reading", name: "Reading", holds: "What they've saved to read.", path: "/reading" },
  {
    key: "front-page",
    name: "The Observer",
    holds: "Today's paper, written from their web of trust, and its schedule.",
    path: "/front-page",
  },
  { key: "my-tags", name: "Your tags", holds: "The tags they've made and applied.", path: "/tags/mine" },
  { key: "tags", name: "Tags", holds: "Every tag on Brainstorm.", path: "/tags" },
  { key: "support", name: "Support", holds: "Asking Brainstorm's team for help.", path: "/support" },
  { key: "assistant", name: "Assistant", holds: "This chat, full size, with every conversation.", path: "/assistant" },
  // Setting up their account.
  {
    key: "setup",
    name: "Finish setup",
    holds: "The checklist of what is left to set up their account and their Assistant.",
    path: "/setup",
  },
  {
    key: "setup-activate",
    name: "Finish setup › Activate Brainstorm",
    holds: "Activating their Brainstorm account, so their trust scores are worked out and published.",
    path: "/setup/activate",
  },
  {
    key: "setup-duty-menu",
    name: "Finish setup › Duty Menu",
    holds: "Publishing their Assistant's Duty Menu: what it tells other apps it can do.",
    path: "/setup/duty-menu",
  },
  {
    key: "setup-treasure-map",
    name: "Finish setup › Treasure Map",
    holds: "Publishing their Assistant's Treasure Map, step by step.",
    path: "/setup/treasure-map",
  },
  // About Brainstorm.
  { key: "pricing", name: "Pricing", holds: "Brainstorm's plans and what each costs.", path: "/pricing" },
  { key: "faq", name: "FAQ", holds: "Common questions about Brainstorm.", path: "/faq" },
  {
    key: "what-is-wot",
    name: "What is a web of trust?",
    holds: "How a web of trust works, explained.",
    path: "/what-is-wot",
  },
  {
    key: "how-search-works",
    name: "How search works",
    holds: "How Brainstorm ranks search results through their trust.",
    path: "/how-search-works",
  },
  {
    key: "developers",
    name: "Developers",
    holds: "Building on Brainstorm: its APIs and its MCP for AI agents.",
    path: "/developers",
  },
  { key: "privacy", name: "Privacy", holds: "Brainstorm's privacy policy.", path: "/privacy" },
  { key: "terms", name: "Terms", holds: "Brainstorm's terms of service.", path: "/terms" },
  { key: "about", name: "About", holds: "What Brainstorm is and who makes it.", path: "/about" },
  { key: "roadmap", name: "Roadmap", holds: "What Brainstorm is building next.", path: "/roadmap" },
  {
    key: "how-tags-work",
    name: "How tags work",
    holds: "What tags are and how they're trusted, explained.",
    path: "/how-tags-work",
  },
  {
    key: "personalization",
    name: "How personalization works",
    holds: "Whose opinions shape what they see, signed out and signed in.",
    path: "/personalization",
  },
  {
    key: "nostr",
    name: "What is Nostr?",
    holds: "Nostr, the network Brainstorm is built on: one key, many apps.",
    path: "/nostr",
  },
  {
    key: "developers-mcp",
    name: "Developers › MCP",
    holds: "Connecting an AI agent (Claude, Cursor and others) to Brainstorm through its MCP servers.",
    path: "/developers/mcp",
  },
  // Pages of something.
  {
    key: "person",
    name: "A profile",
    holds: "A person's profile: their posts, who trusts them, and following or muting them.",
    path: personPath,
    about: "the person's npub or hex key",
  },
  { key: "hashtag", name: "A hashtag", holds: "Posts with a hashtag.", path: hashtagPath, about: "the hashtag" },
  {
    key: "search",
    name: "Search",
    holds: "A search of people and posts, ranked by their trust.",
    path: searchPath,
    about: "what to search for",
  },
];

/**
 * The routes of App.tsx that no one is sent to from the chat, by why. A route is here or it is a page
 * above (lib/assistant/pages/catalog.test.ts).
 */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  "/login": "they're signed in to be chatting",
  "/onboarding": "a step of signing up, which it leads to itself",
  "/welcome": "a step of signing up",
  "/start": "the first run, offered once",
  "/activate": "the first run for an existing Nostr account, offered once",
  "/search": "a redirect to the search, which is `search`",
  "/open": "a redirect for links from other apps",
  "/profile/:npub": "admins only",
  "/s/:code": "a short link, made by sharing",
  "/p/:id/hops": "part of a profile, reached from it",
  "/p/:id/selling": "part of a profile, reached from it",
  "/p/:id/:type": "part of a profile, reached from it",
  "/a/:id": "an event's address, reached from where it's shown",
  "/e/:id": "a post's page, reached from its card",
  "/messages/:slug": "one conversation, reached from Messages",
  "/tags/:author/:slug": "one tag, reached from Tags",
  "/hero-lab": "a design lab, in development builds",
  "/settings/openrouter": "where OpenRouter sends them back after connecting",
  "/billing/return": "where payment sends them back",
  "/billing": "a redirect to `settings-billing`",
  "/connect": "the consent page an AI app sends them to",
  "/developers/nip-50": "for developers, reached from Developers",
  "/developers/open-ranking": "for developers, reached from Developers",
  "/developers/trusted-assertions": "for developers, reached from Developers",
  "/screens": "behind a feature flag",
  "/screens/:id": "one screen they kept, reached from Your screens",
  "/agentsuite": "behind a feature flag",
  "/admin": "admins only",
  "/dev/renderers": "a development tool",
  "/dev/messages": "a development tool",
  ...(FEATURES.articles
    ? {}
    : {
        "/create": "on staging only, for now",
        "/create/drafts": "on staging only, for now",
        "/create/published": "on staging only, for now",
      }),
  "/create/:id": "one draft, reached from Your drafts",
  "/write": "a redirect to `create`",
  "/write/:id": "a redirect to one draft",
  ...(FEATURES.saves ? {} : { "/saved": "on staging only, for now" }),
  ...(FEATURES.notices ? {} : { "/notifications": "on staging only, for now" }),
  "/dev/who-runs": "a development tool",
  "/dev/links": "a development tool",
  "/:entity": "a redirect for a bare npub, note or naddr",
};

/** Where a page is, for what the model asked: its path and name, or why there is none. */
export function pageFor(
  key: string,
  about?: string,
  /** For the search: which of its tabs. */
  tab?: string,
): { path: string; name: string } | { problem: string } {
  const page = ASSISTANT_PAGES.find((p) => p.key === key);
  if (!page) return { problem: `There is no page "${key}".` };
  if (typeof page.path === "string") return { path: page.path, name: page.name };
  const path = about ? page.path(about, tab) : null;
  return path ? { path, name: page.name } : { problem: `This page needs about: ${page.about}.` };
}
