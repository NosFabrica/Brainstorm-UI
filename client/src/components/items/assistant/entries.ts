/**
 * The conversation as the drawer shows it and keeps it: what was said, and each capability's entries
 * (its folder's `entries.ts`). A turn's entries come from what it made (lib/assistant `TurnParts`),
 * in the order here; what is kept of them is each capability's to say.
 *
 * A proposal (an item's draft, a post's draft, a settings change) is held apart from its entry, by
 * key: the entry says where its card stands, and the drawer holds the proposal's state.
 */
import type { FeedRead, PostDraft, SearchShown } from "@/lib/assistant";
import type { PostWritten } from "@/lib/assistant/posts/onPage";
import type { FindRead } from "@/lib/assistant/find/find";
import type { HealthRead } from "@/lib/accountHealth";
import type { NoticesRead } from "@/lib/assistant/notices/notices";
import type { SettingChange } from "@/lib/assistant/settings/catalog";
import type { ScreenMade } from "@/lib/assistant/screens/screens";
import type { LabAction } from "@/services/assistant/relayLab";
import type { EventProposal } from "@/lib/assistant/events/propose";
import type { Act } from "@/lib/assistant/actions/act";
import { actEntries, type ActEntry } from "./actions/entries";
import type { ArticleMade, ArticlePlan } from "@/lib/assistant/articles/articles";
import { articleEntries, type ArticleEntry, type PlanEntry } from "./articles/entries";
import { eventEntries, type EventEntry } from "./events/entries";
import { feedEntries, keepFeeds, type FeedEntry } from "./feed/entries";
import { foundEntries, keepFound, type FoundEntry } from "./find/entries";
import { healthEntries, type HealthEntry } from "./health/entries";
import type { ResultsEntry } from "./lists/entries";
import { keepNotices, noticesEntries, type NoticesEntry } from "./notices/entries";
import { pageEntries, type PageEntry } from "./pages/entries";
import { postEntries, type PostEntry, type WrittenEntry } from "./posts/entries";
import { relayEntries, type RelaysEntry } from "./relays/entries";
import { keepSearches, searchEntries, type ChartEntry, type FeaturedEntry, type SearchEntry } from "./search/entries";
import { keepScreens, screenEntries, type ScreenEntry } from "./screens/entries";
import { settingEntries, type SettingEntry } from "./settings/entries";

export type Entry =
  /** `on`: what it was said about, where a post was attached: "Replying to Ana". */
  | {
      kind: "you";
      text: string;
      on?: string;
      /** What was on screen as it was said: "Ana's post". */
      about?: string;
      /** The skill it was said with. */
      skill?: { slash: string; title: string };
    }
  | { kind: "assistant"; text: string }
  | ResultsEntry
  | PostEntry
  | WrittenEntry
  | ActEntry
  | EventEntry
  | ArticleEntry
  | PlanEntry
  | FeedEntry
  | NoticesEntry
  | HealthEntry
  | FoundEntry
  | PageEntry
  | SettingEntry
  | RelaysEntry
  | SearchEntry
  | ChartEntry
  | FeaturedEntry
  | ScreenEntry;

/** What a turn made besides items, as the conversation shows it, in this order. */
export interface TurnMade {
  posts: PostDraft[];
  onPage: PostWritten | null;
  acts: Act[];
  proposals: EventProposal[];
  articles: ArticleMade[];
  plans: ArticlePlan[];
  feed: FeedRead | null;
  notices: NoticesRead | null;
  health: HealthRead | null;
  found: FindRead[];
  page: { path: string; name: string } | null;
  changes: SettingChange[];
  /** What the turn did on relays (services/assistant/relayLab `log`). */
  relays: LabAction[];
  shown: SearchShown[];
  screens: ScreenMade[];
}

export const turnEntries = ({
  posts,
  onPage,
  acts,
  proposals,
  articles,
  plans,
  feed,
  notices,
  health,
  found,
  page,
  changes,
  relays,
  shown,
  screens,
}: TurnMade): Entry[] => [
  ...relayEntries(relays),
  ...feedEntries(feed),
  ...noticesEntries(notices),
  ...healthEntries(health),
  ...foundEntries(found),
  ...searchEntries(shown),
  ...screenEntries(screens),
  ...postEntries(posts, onPage),
  ...actEntries(acts),
  ...eventEntries(proposals),
  ...articleEntries(articles, plans),
  ...settingEntries(changes),
  ...pageEntries(page),
];

/** The entries as they are kept: what each capability keeps of its own. */
export const keptEntries = (entries: Entry[]): Entry[] =>
  keepScreens(keepSearches(keepFound(keepNotices(keepFeeds(entries)))));
