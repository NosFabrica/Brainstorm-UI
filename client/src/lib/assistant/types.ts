/**
 * The shapes every part of the Assistant's chat shares: what a model is asked and answers, and what
 * a capability is to the turn that offers it (docs/adr/0015).
 *
 * A capability is the tools of one thing the chat can do (add to lists, draft posts, read the feed,
 * open pages, read and change settings, search, find things to play or buy, work with relays) and the code that runs them: what
 * must hold is held there, never only in what the model is told. The turn (lib/assistant/turn) is
 * the same for all of them: it offers each one's tools, sends a call to the capability its tool
 * belongs to, and gathers what each made of the turn.
 */
import type { Act } from "@/lib/assistant/actions/act";
import type { Acting } from "@/lib/assistant/actions/actions";
import type { Claim } from "@/lib/assistant/claims";
import type { NostrEvent } from "nostr-tools";
import type { AddList, AddOutcome } from "@/lib/assistant/lists/lists";
import type { SettingChange, SettingValue } from "@/lib/assistant/settings/catalog";
import type { ScreenBench } from "@/lib/assistant/screen/screen";
import type { Find, FindRead, FindWhat, Going, Saves } from "@/lib/assistant/find/find";
import type { HealthRead } from "@/lib/accountHealth";
import type { NoticesRead, ReadNotices } from "@/lib/assistant/notices/notices";
import type { EventBench } from "@/lib/assistant/events/events";
import type { EventProposal } from "@/lib/assistant/events/propose";
import type { RelayBench } from "@/lib/assistant/relays/tools";
import type { SearchBench, SearchChart, SearchFeature, SearchRead } from "@/lib/assistant/search/search";
import type { ScreensBench, ScreenMade } from "@/lib/assistant/screens/screens";
import type { Instruction } from "@/lib/assistant/instructions/format";
import type { ArticleBench, ArticleMade, ArticlePlan } from "@/lib/assistant/articles/articles";
import type { Answering } from "@/lib/assistant/posts/posts";
import type { MakingBench } from "@/lib/assistant/making/making";
import type { PostOnPage, PostWritten } from "@/lib/assistant/posts/onPage";
import type { ToAsk } from "@/lib/assistant/writing/ask";
import type { Desk } from "@/lib/assistant/writing/writing";
import type { MadeWords } from "@/lib/making";
import type { PostWords } from "@/lib/postTemplate";

export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

export type AgentMessage =
  /** `photo`: one to look at, as a data: address. */
  | { role: "user"; text: string; photo?: string }
  | { role: "assistant"; text: string | null; toolCalls: ToolCall[] }
  | { role: "tool"; callId: string; name: string; output: unknown };

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema of the tool's input. */
  inputSchema: Record<string, unknown>;
}

export interface ModelRequest {
  system: string;
  messages: AgentMessage[];
  tools: ToolSpec[];
}

export interface ModelReply {
  text: string | null;
  toolCalls: ToolCall[];
}

/** What goes on while a model is asked: how to stop it, and who hears of it meanwhile. All optional to heed. */
export interface ModelLive {
  /** Aborted when the person stops the turn. */
  signal?: AbortSignal;
  /** Told the reply's words so far, as they come. Without it, nothing is streamed. */
  saying?: (text: string) => void;
  /** Told the seconds it will wait for a model that is busy; null once it asks again. */
  waiting?: (seconds: number | null) => void;
}

export type Model = (request: ModelRequest, live?: ModelLive) => Promise<ModelReply>;

/**
 * What a turn is doing, said as it starts each thing: waiting on the model, reading a list's
 * definition from the house dictionary, looking for a thing on its list, or asking whether it
 * exists. `list` is which list, and `names` which thing, where the draft says.
 */
export type TurnStep =
  | { at: "model" }
  | { at: "busy"; seconds: number }
  | { at: "feed" }
  | { at: "notices" }
  | { at: "health" }
  | { at: "find"; what: FindWhat | "saved"; words: string }
  | { at: "post" }
  | { at: "article" }
  | { at: "screen" }
  | { at: "people"; name: string }
  | { at: "settings" }
  | { at: "relays" }
  | { at: "search"; query: string }
  | { at: "searches" }
  | { at: "building"; title: string }
  | { at: "nip"; nip: string }
  | { at: "instructions" }
  | { at: "dictionary"; list: string }
  | { at: "list"; list: string; names: string | null }
  | { at: "exists"; list: string; names: string | null };

/**
 * A post drafted for the person to read over and publish: its words, and what it answers or quotes
 * (lib/postTemplate). `key` is which draft: one put right keeps its key.
 */
export interface PostDraft extends PostWords {
  key: string;
  /** Whether the model had posts of the person's own to write it by: said on its card. */
  voiced?: boolean;
}

/** An event or a poll drafted for the person to read over and publish (lib/making). `key` is which draft. */
export interface MadeDraft extends MadeWords {
  key: string;
  /** As a post's. */
  voiced?: boolean;
}

/** One post of the person's feed, and who wrote it as they'd name them. */
export interface FeedNote {
  event: NostrEvent;
  author: string;
}

/** The feed as it was read: its posts, newest first, and how many people it was read for. */
export interface FeedRead {
  notes: FeedNote[];
  follows: number;
}

/** One thing a turn showed of a search. */
export type SearchShown =
  | { kind: "search"; read: SearchRead }
  | { kind: "chart"; chart: SearchChart }
  | { kind: "feature"; feature: SearchFeature };

/** What the person published before, as a model is shown it for how they write. */
export interface OwnWords {
  posts: readonly string[];
  articles: readonly string[];
}

/**
 * What the caller hands a turn: the model, and each capability's port, where it offers that
 * capability. A capability whose port is left out isn't offered: its tools aren't there, and
 * nothing is said of it.
 */
export interface TurnDeps<T extends { tags: string[][] }> {
  model: Model;
  /** Whether it may draft posts for the person (`draft_post`). Drafting publishes nothing. */
  posting?: boolean;
  /**
   * Whether a post it drafts may answer or quote another, and how that one, and the people a post
   * names, are found (lib/assistant/posts). Without it, only posts of their own are drafted.
   */
  answering?: Answering;
  /** The post they are writing on the Create page, where that is on screen (lib/assistant/posts/onPage). */
  onPage?: PostOnPage;
  /**
   * Whether it may propose something done as the person, to people or posts, and how those are found
   * (lib/assistant/actions). Nothing is done in the turn: a proposal is handed back in its `acts`.
   */
  acting?: Acting;
  /**
   * The person's own words, to write as they do (lib/assistant/writing/voice): their posts, and where it
   * may draft articles, theirs. Each is read as the turn begins, and gone on without where it is slow.
   * None where they would rather it didn't.
   */
  voice?: { posts: () => Promise<string[]>; articles?: () => Promise<string[]> };
  /** Whether it may draft calendar events and polls (`draft_event`, `draft_poll`), and the person's clock. */
  making?: MakingBench;
  /** The articles the person is writing, where it may draft one and suggest changes to it (lib/assistant/articles). */
  articles?: ArticleBench;
  /** Reads the person's feed, where it may (`read_feed`): the latest posts of the people they follow. */
  feed?: (ask: { limit: number }) => Promise<FeedRead>;
  /** Reads what reached the person about their own posts, where it may (`read_notifications`). */
  notices?: ReadNotices;
  /** Checks the person's own account, where it may (`check_account`). Reads only: it sends nothing. */
  health?: () => Promise<HealthRead>;
  /** Finds things to play, watch, read, buy, install, cook, go to, join, work on or give to, where it may (`find_things`). */
  find?: Find;
  /** Reads the events they said they're going to, where they may answer one from its card (`my_events`). */
  going?: Going;
  /** Looks through what they saved for later, where they can save things (`my_saves`). */
  saves?: Saves;
  /** Whether it may name a page of Brainstorm to take the person to (`open_page`). */
  pages?: boolean;
  /**
   * Reads the person's settings, where it may read and change them (`read_setting`, `change_setting`).
   * A change is not made here: it is handed back in the turn's `changes`.
   */
  settings?: (key: string) => Promise<SettingValue>;
  /**
   * The relay bench, where it may work with relays itself (lib/assistant/relays): read NIPs, ask
   * relays, and send them events signed by test keys. It never signs as the person but to authenticate.
   */
  relays?: RelayBench;
  /**
   * Reads any event from relays, and proposes one of any kind for the person to sign (lib/assistant/events).
   * Nothing is signed in the turn: a proposal is handed back in its `proposals`.
   */
  events?: EventBench;
  /**
   * Searches Brainstorm's relay, where it may (`search_relay`, and the charts and picks made of
   * what it finds). Reads only.
   */
  search?: SearchBench;
  /**
   * Runs the programs it writes for the person's screens, where it may (`run_screen`): in a sandbox,
   * with reads only (lib/assistant/screens).
   */
  screens?: ScreensBench;
  /** What the person is looking at, where a page says (lib/assistant/screen), and how the rest of it is read. */
  screen?: ScreenBench;
  /** The lists the turn can add to. One whose community list can't be found is left out. */
  lists: AddList<T>[];
  /**
   * The list on the person's screen, where there is one of these (its coordinate): a thing that
   * doesn't say where it goes is likelier meant for there.
   */
  here?: string | null;
  /**
   * The skill the person picked for what they say, by its name in the / menu: the model is told it
   * whole, whether or not their words would have found it.
   */
  skill?: string;
  /** The random tail of a drafted item's `d` (listItem `randomTail`), and of every id a turn makes. */
  tail: () => string;
  /** Stops the turn: what it has done by then is its result, and nothing more is asked or run. */
  signal?: AbortSignal;
  /** Told the words of the reply being written, as they come; "" as each call to the model starts. */
  saying?: (text: string) => void;
  /** Told each thing the turn starts on, for whoever is showing the wait. */
  doing?: (step: TurnStep) => void;
  /**
   * Told how things have ended so far, each time one more has: a draft can be shown while the
   * model is still to say its last word. In the order asked, as the turn's `outcomes` will be.
   */
  came?: (outcomes: AddOutcome<T>[]) => void;
}

/** What each capability made of a turn, by capability: the turn's result is these, and its words. */
export interface TurnParts<T> {
  /**
   * How each thing asked for ended, in the order asked; empty when the model asked something or
   * only talked. A thing drafted twice in a turn is here once, as it last was.
   */
  outcomes: AddOutcome<T>[];
  /** The posts drafted in the turn, in the order drafted: one drafted again is here once, as it last was. */
  posts: PostDraft[];
  /** What it did to the post on the Create page's screen. */
  onPage: PostWritten | null;
  /** What the turn proposed doing to people and posts, for the person to press, in the order proposed. */
  acts: Act[];
  /** The Nostr events the turn proposed, of any kind, for the person to sign, in the order proposed. */
  proposals: EventProposal[];
  /** The events and polls drafted in the turn, the same way. */
  made: MadeDraft[];
  /** The articles the turn drafted or suggested changes to: each once, as it last was. */
  articles: ArticleMade[];
  /** What it proposed an article be, for the person to choose from. */
  plans: ArticlePlan[];
  /** The feed, where the turn read it: as it was last read. */
  feed: FeedRead | null;
  /** The person's notifications, where the turn read them: as they were last read. */
  notices: NoticesRead | null;
  /** What was found of the person's account, where the turn checked it. */
  health: HealthRead | null;
  /** What the turn found for the person, a kind at a time, in the order found. */
  found: FindRead[];
  /** The page the turn named to take the person to, where it named one: the last it named. */
  page: { path: string; name: string } | null;
  /** The settings changes the turn asked for, one a setting: the last asked for each. */
  changes: SettingChange[];
  /** The searches the turn ran, in the order run: for a later turn's chart or pick (`SearchBench` `recall`). */
  searches: SearchRead[];
  /** What the turn showed of its searches, in the order shown: each search, and the charts and picks made of them. */
  shown: SearchShown[];
  /** The screens the turn built or ran again, each once, as it last ran. */
  screens: ScreenMade[];
}

export interface AssistantTurn<T> extends TurnParts<T> {
  /** The conversation so far, to hand to the next turn. */
  messages: AgentMessage[];
  reply: string;
  /** The person stopped it: what is here is what it had come to. */
  stopped?: boolean;
}

/** What the turn hands a capability as it opens it, for that turn. */
export interface TurnContext {
  /** The conversation before this turn, as the person and the model left it. */
  history: AgentMessage[];
  /** What the person said, that the turn answers. */
  said: string;
  /** A random tail for an id: of a draft, a post, a change, a search. */
  tail: () => string;
  /** Says what the turn is doing, for whoever shows the wait. Says nothing once the turn has ended. */
  doing: (step: TurnStep) => void;
  /** The person's own words, as this turn's model is shown them for how they write (`TurnDeps` `voice`). Empty where it is shown none. */
  readonly mine: OwnWords;
  /**
   * Where what is drafted for the person to publish is looked over (lib/assistant/writing): a tool
   * that drafts hands its draft to `desk.look`, and adds what comes back to its answer.
   */
  desk: Desk;
  /**
   * Whether to ask the person what they have to say, in place of a new draft (lib/assistant/writing/ask):
   * a tool that drafts something new answers with what comes back, where that isn't null.
   */
  toAsk: ToAsk;
  /** Whether the turn has ended on a failure: a capability's work still under way says nothing more. */
  readonly ended: boolean;
}

/** One capability as one turn holds it: opened for the turn, with what it has done so far. */
export interface Capability<T> {
  /** Which capability, as the registry names it (lib/assistant/capabilities). */
  id: string;
  /**
   * The tools it offers, as they stand: read again before each call to the model, so a capability
   * can offer more once it has started (the relays, once asked for). One with none says only its
   * `rules`.
   */
  readonly tools: ToolSpec[];
  /** Tools it runs though they aren't offered just now: called by a model that knows them, they still work. */
  accepts?: string[];
  /**
   * Of those, the ones that follow from its others and are offered once there is something to use
   * them on (a chart, of a search). Instructions that name them are told and found meanwhile: the
   * model is to know what comes next. So too a tool that opened the others and went (the screens'
   * gate): what is said of it holds for as long as they are open.
   */
  readonly later?: string[];
  /** The words that say its work was done, and the tools that do it (./claims): a reply is held to them. */
  claims?: readonly Claim[];
  /**
   * Instructions of its own, read when asked about (instructions/format `asked`): made from what
   * it holds, as the pages are from their catalog. Found and read as the files' are.
   */
  instructions?: Instruction[];
  /** What it adds to the system prompt, as instructions' bodies. */
  rules: string[];
  /** What it adds after the shared rules: what is of this person or this screen, said last. Read before each call. */
  readonly context?: string[];
  /** The model calls a turn may take for it, more than the turn's own. */
  steps?: number;
  /**
   * Work that runs long once started (a check of relays): the calls a turn may take for it, from
   * its first call on, and what the model and then the person are told at the last of them.
   */
  long?: { steps: number; lastStep: string; stopped: string };
  /** Calls under one key run one after another, in the order asked. A call under none runs at once. */
  queue?: (call: ToolCall) => string | null;
  /** Told of each reply of the model's before its calls run: what the model had seen when it wrote them. */
  reply?: (calls: ToolCall[]) => void;
  /**
   * Runs one call, `at` its place in the reply, and says what the model is told of it. A call that
   * throws ends the turn: a capability catches what is one call's failure and tells the model.
   */
  run: (call: ToolCall, at: number) => unknown;
  /** Told once all of a reply's calls have run. */
  settled?: () => void;
  /**
   * What only the person can say, asked in these words once a reply's calls have run: the turn ends
   * on it, with no more asked of the model. For what a model told to ask doesn't.
   */
  asks?: () => string | null;
  /** What the person reads of this capability's work when the model ends the turn without a word. */
  ending?: () => string | null;
  /** Its part of the turn's result. */
  parts?: () => Partial<TurnParts<T>>;
}

/** A capability as the registry holds it: whether a turn offers it, and how its old answers are kept. */
export interface CapabilityModule {
  id: string;
  /**
   * A tool's answer from an earlier turn, as later turns carry it, by the tool's name: cut down to
   * what the model still needs. Applied whether or not this turn offers the tool.
   */
  short?: Record<string, (output: unknown) => unknown>;
  /** The conversation as later turns carry it, with what is no longer needed of its own calls taken out. */
  shorten?: (history: AgentMessage[]) => AgentMessage[];
  /** Opened for one turn, where the caller offers it; null where it doesn't. */
  open: <T extends { tags: string[][] }>(deps: TurnDeps<T>, turn: TurnContext) => Capability<T> | null;
}
