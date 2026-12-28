/**
 * Every capability of the Assistant's chat, in the order the model is told them: their tools in
 * this order, and their instructions. A new capability is a folder of lib/assistant and a line here
 * (docs/agents/assistant-capabilities.md).
 */
import type { CapabilityModule } from "@/lib/assistant/types";
import { lists } from "@/lib/assistant/lists/lists";
import { actions } from "@/lib/assistant/actions/actions";
import { posts } from "@/lib/assistant/posts/posts";
import { making } from "@/lib/assistant/making/making";
import { articles } from "@/lib/assistant/articles/articles";
import { events } from "@/lib/assistant/events/events";
import { feed } from "@/lib/assistant/feed/feed";
import { find } from "@/lib/assistant/find/find";
import { health } from "@/lib/assistant/health/health";
import { notices } from "@/lib/assistant/notices/notices";
import { pages } from "@/lib/assistant/pages/pages";
import { settings } from "@/lib/assistant/settings/settings";
import { search } from "@/lib/assistant/search/search";
import { screens } from "@/lib/assistant/screens/screens";
import { screen } from "@/lib/assistant/screen/screen";
import { relays } from "@/lib/assistant/relays/relays";
import { voice } from "@/lib/assistant/writing/voice";
import { writing } from "@/lib/assistant/writing/writing";

export const CAPABILITIES: readonly CapabilityModule[] = [
  lists,
  posts,
  actions,
  making,
  articles,
  writing,
  feed,
  notices,
  health,
  pages,
  settings,
  find,
  search,
  screens,
  events,
  relays,
  screen,
  // Last: what is said last in the prompt weighs most on how a draft is written.
  voice,
];

/**
 * Whose words close a turn the model ends without any of its own, first to last: of what was done,
 * the most particular. A draft says more than a page opened beside it.
 */
export const ENDINGS_FIRST: readonly string[] = [
  "lists",
  "posts",
  "actions",
  "events",
  "screens",
  "making",
  "articles",
  "notices",
  "health",
  "feed",
  "settings",
  "find",
  "search",
  "pages",
];
