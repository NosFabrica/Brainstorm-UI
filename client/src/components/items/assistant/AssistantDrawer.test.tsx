/**
 * Talking to the Brainstorm Assistant: an admin opens it from any page, says
 * what to add, a model drafts it, each draft shows as a card in the
 * conversation, and nothing is signed until the admin presses Publish.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { NostrEvent } from "nostr-tools";
import { neventEncode } from "nostr-tools/nip19";
import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import { conceptOfView } from "@/config/dictionary";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { stubControllableIntersectionObserver } from "@/test/controllableIntersectionObserver";
import { stubVisibleIntersectionObserver } from "@/test/visibleIntersectionObserver";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";
import type { ModelReply } from "@/lib/assistant";
import { AI_MODEL_SETTINGS_PATH } from "@/lib/openRouterOAuth";
import { eventStore } from "@/lib/eventStore";

const accountHealth = vi.hoisted(() => ({ checkAccount: vi.fn(), testSending: vi.fn() }));
vi.mock("@/services/assistant/health", () => accountHealth);

const {
  CURATOR,
  HOUSE,
  ME,
  state,
  publish,
  endorse,
  toast,
  postNote,
  postThread,
  postMade,
  unpost,
  people,
  feedRead,
  thingsFound,
  screenRead,
  waitingRead,
  postsFound,
  settingNow,
  settingApply,
  actRun,
  eventSign,
  actUndo,
} = vi.hoisted(() => ({
  CURATOR: "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450",
  HOUSE: "be7bf5de068c1d842ed34a7c270507ec940f5ea51671cfd062a95e9d09420d0a",
  ME: "1".repeat(64),
  state: {
    admin: true,
    signedIn: true,
    me: "1".repeat(64),
    defs: null as unknown,
    header: null as unknown,
    replies: [] as unknown[],
    items: [] as unknown[],
    exists: true as boolean | null,
    facts: null as { name: string | null } | null,
    keys: [] as unknown[],
    asked: [] as unknown[],
    // What a provider was asked for its models with, and what it answers: nothing to pick from, unless a test says.
    listed: [] as { url: string; key: string }[],
    models: ((): unknown => ({ status: "unreachable" })) as (at: { url: string; key: string }) => unknown,
    // What the map has for a search, and for a lookup by its id; null is the map not answering.
    onTheMap: [] as unknown[] | null,
    // The list's items at the address asked for, and those a word search finds.
    itemsAt: [] as unknown[],
    itemsNamed: [] as unknown[],
    soughtAt: [] as unknown[],
    // Where the map puts a street address (services/osm `locateAddress`), and what it was asked.
    spot: [] as unknown[] | null,
    located: [] as string[],
    // The websites asked for their own picture.
    siteAsked: [] as string[],
    // What Open Library's search has for a book; null is Open Library not answering.
    inTheLibrary: [] as unknown[] | null,
    // Lists by their `d`, for a test with more than one.
    lists: {} as Record<string, { header: unknown; defs: unknown }>,
    // Who has vouched for an item that's on a list already (kind 7), as the relays have it.
    vouched: [] as { pubkey: string; at: number }[] | Promise<{ pubkey: string; at: number }[]>,
    // How often the relays were asked who has.
    vouchReads: 0,
    // The concepts the house dictionary holds, where a test says; whether it has been read yet.
    dictionary: null as string[] | null,
    dictionaryKnown: true,
    // A model that says only what the test scripted: it opens no list unless the script does.
    rude: false,
    // Whether Brainstorm AI is offered (hooks/useHouseModel): it is, and thinks, unless a test says.
    house: { status: "ready", model: "brainstorm-observer" } as
      | { status: "off" | "checking" }
      | { status: "ready"; model: string; agent?: string; quick?: string; reasoning?: string }
      | { status: "unreachable"; retry?: () => void },
    // The person's saved AI model keys as hooks/useAgentKeys has them, and how often they were read.
    saved: { status: "none" } as {
      status: string;
      keys?: { key: string; url: string }[];
      error?: string;
      opening?: boolean;
    },
    savedReads: 0,
    unlock: (() => {}) as () => void,
  },
  publish: vi.fn(),
  endorse: vi.fn(),
  toast: vi.fn(),
  // A post signed and sent (services/notes), and the feed read from the relays (services/assistant/feed).
  postNote: vi.fn(),
  postThread: vi.fn(),
  postMade: vi.fn(),
  // One deleted again (services/notes), and who goes by a name (services/assistant/posts).
  unpost: vi.fn(),
  people: vi.fn(),
  feedRead: vi.fn(),
  thingsFound: vi.fn(),
  // What is on screen, read (services/assistant/screen).
  screenRead: vi.fn(),
  waitingRead: vi.fn(async (..._: unknown[]): Promise<unknown> => []),
  postsFound: vi.fn(async (..._: unknown[]): Promise<unknown> => []),
  // A setting read and a change applied, in the browser (services/assistant/settings).
  settingNow: vi.fn(),
  settingApply: vi.fn(),
  actRun: vi.fn(),
  eventSign: vi.fn(),
  actUndo: vi.fn(),
}));

vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  // Nobody signed in is no account at all, as the hook has it.
  useActiveAccountDisplay: () => (state.signedIn ? { pubkey: state.me, isAdmin: state.admin } : null),
}));
// A list's header and its definitions, by which list is asked for; else the one the test set.
vi.mock("@/hooks/useListDefinitions", () => ({
  useListDefinitions: (header: { tags: string[][] }) =>
    state.lists[header.tags.find((t) => t[0] === "d")?.[1] ?? ""]?.defs ?? state.defs,
}));
vi.mock("@/hooks/useListHeader", () => ({
  useListHeader: (c: string | null) => (c ? (state.lists[c.split(":")[2]]?.header ?? state.header) : null),
}));
// No list here pins a URL template; the same answer each time, as the hook gives.
vi.mock("@/hooks/useLinkTemplates", () => {
  const data = new Map();
  return { useLinkTemplates: () => ({ data }) };
});
vi.mock("@/services/lists", () => ({ publishListEvent: (t: unknown) => publish(t) }));
vi.mock("@/services/notes", () => ({
  publishNote: (post: unknown) => postNote(post),
  publishThread: (...args: unknown[]) => postThread(...args),
  publishMade: (draft: unknown) => postMade(draft),
  deletePost: (...events: unknown[]) => unpost(...events),
}));
vi.mock("@/services/assistant/posts", async (original) => ({
  ...(await original<typeof import("@/services/assistant/posts")>()),
  findPeople: (name: string) => people(name),
}));
vi.mock("@/services/assistant/find", () => ({ findThings: (...args: unknown[]) => thingsFound(...args) }));
vi.mock("@/services/assistant/feed", () => ({ readFeed: (...args: unknown[]) => feedRead(...args) }));
// What waits for the person, and the posts a search for one finds (services/assistant).
vi.mock("@/services/assistant/waiting", () => ({ readWaiting: (...args: unknown[]) => waitingRead(...args) }));
const ownPostsRead = vi.hoisted(() => vi.fn(async (_me: string): Promise<string[]> => []));
const ownArticlesRead = vi.hoisted(() => vi.fn(async (_me: string): Promise<string[]> => []));
vi.mock("@/services/assistant/answering", async (original) => ({
  ...(await original<typeof import("@/services/assistant/answering")>()),
  readOwnPosts: ownPostsRead,
  readOwnArticles: ownArticlesRead,
}));
vi.mock("@/services/assistant/pickPost", async (original) => ({
  ...(await original<typeof import("@/services/assistant/pickPost")>()),
  postsFor: (...args: unknown[]) => postsFound(...args),
}));
vi.mock("@/services/assistant/screen", () => ({ readScreen: (...args: unknown[]) => screenRead(...args) }));
vi.mock("@/services/assistant/actions", () => ({
  findWho: async (ref: string) => [{ pubkey: (ref === "Ana" ? "a" : "b").repeat(64), name: ref }],
  seePeople: async (people: object[]) => people.map((p) => ({ ...p, follows: false, muted: false })),
  threadPeople: async () => [],
  standingOf: async () => ({ already: new Set() }),
  runAct: (...args: unknown[]) => actRun(...args),
  undoAct: (...args: unknown[]) => actUndo(...args),
}));
vi.mock("@/services/assistant/events", () => ({
  eventsOn: (me: string) => ({
    me,
    read: { request: async () => Promise.reject(new Error("not here")), from: async () => [] },
    write: { newest: async () => null, relay: (url: string) => url, held: () => undefined },
  }),
  signEvent: (...args: unknown[]) => eventSign(...args),
  deleteEvent: async (event: object) => ({ ...event, state: "undone" }),
}));
vi.mock("@/services/assistant/settings", () => ({
  readSetting: (...args: unknown[]) => settingNow(...args),
  applySetting: (...args: unknown[]) => settingApply(...args),
}));
// The feed's authors' names: asked of no relay here.
vi.mock("@/hooks/useLiveProfile", async (original) => ({
  ...(await original<typeof import("@/hooks/useLiveProfile")>()),
  useLiveProfiles: () => new Map(),
}));
// A note of the feed as its card: what it says, and nothing asked of a relay.
vi.mock("@/components/share/ShareNoteCard", () => ({
  ShareNoteCard: ({ event }: { event: { content: string } }) => <p data-testid="feed-note-card">{event.content}</p>,
}));
// Which Account is the active one, asked outside a component (accounts/display).
vi.mock("@/accounts/display", async (original) => ({
  ...(await original<typeof import("@/accounts/display")>()),
  activePubkey: () => (state.signedIn ? state.me : null),
}));
// What is said over the page, wherever the person is: listened for, and drawn by nothing here.
vi.mock("@/hooks/use-toast", () => ({ toast, useToast: () => ({ toast }) }));
// The vouches an item has, and the signing of one more (services/itemEngagement): asked of no relay
// here. They are read from the EventStore (docs/adr/0005), so what the relays would hand over, and a
// vouch a relay took, are put there.
vi.mock("@/services/itemEngagement", async (original) => {
  const { eventStore } = await import("@/lib/eventStore");
  let n = 0;
  const vouchOf = (item: string, who: { pubkey: string; at: number }) =>
    ({
      id: (++n).toString(16).padStart(64, "7"),
      kind: 7,
      pubkey: who.pubkey,
      created_at: who.at,
      content: "+",
      sig: "",
      tags: [["e", item]],
    }) as NostrEvent;
  return {
    ...(await original<typeof import("@/services/itemEngagement")>()),
    readItemReactions: async (item: { id: string }) => {
      state.vouchReads++;
      const events = (await state.vouched).map((who) => vouchOf(item.id, who));
      for (const event of events) eventStore.add(event);
      return events;
    },
    publishEndorsement: async (item: { id: string }) => {
      const who = (await endorse(item)) as { pubkey: string; at: number };
      eventStore.add(vouchOf(item.id, who));
      return who;
    },
  };
});
vi.mock("@/services/assistant/model", () => {
  type Call = { id: string; name: string; input: { list?: unknown } };
  type Asked = {
    messages: { role: string; output?: { name?: unknown; records?: unknown } | null }[];
    tools: { name: string; inputSchema: { properties?: { list?: { enum?: string[] } } } }[];
  };
  /** The lists a reply drafts for that the conversation hasn't opened yet (lib/assistant: a draft is taken only for a list that was). */
  const unopened = (request: Asked, reply: { toolCalls?: Call[] } | undefined): string[] => {
    const shown = new Set(
      request.messages.flatMap((m) =>
        m.role === "tool" && m.output?.records && typeof m.output.name === "string" ? [m.output.name] : [],
      ),
    );
    const names = request.tools.find((t) => t.name === "draft_item")?.inputSchema.properties?.list?.enum ?? [];
    const meant = (reply?.toolCalls ?? []).flatMap((c) => {
      if (c.name !== "draft_item") return [];
      const list = typeof c.input.list === "string" ? c.input.list : names.length === 1 ? names[0] : null;
      return list && names.includes(list) && !shown.has(list) ? [list] : [];
    });
    return [...new Set(meant)];
  };
  // The scripted replies that are waiting on a list's opening: asked for once, however often they are reached.
  const waiting = new WeakSet<object>();
  let opens = 0;
  return {
    chatCompletionsModel: (key: unknown) => {
      state.keys.push(key);
      return async (request: Asked, live?: unknown) => {
        // A reply, or a way to make one when it's asked for: a failure made ahead of time fails the run.
        const next = state.replies.shift();
        if (!(typeof next === "object" && next && waiting.has(next))) state.asked.push(structuredClone(request));
        const reply = (await (typeof next === "function" ? (next as (live?: unknown) => unknown)(live) : next)) as
          { toolCalls?: Call[] } | undefined;
        // A model that keeps the house rule: it opens a list before it drafts for it, then says
        // what the test scripted. A test scripts the drafting, and reads `asked` as what was heard.
        const lists = state.rude ? [] : unopened(request, reply);
        if (!reply || !lists.length) return reply;
        waiting.add(reply);
        state.replies.unshift(reply);
        return {
          text: null,
          toolCalls: lists.map((list) => ({ id: `open-${opens++}`, name: "open_list", input: { list } })),
        };
      };
    },
  };
});
// The house dictionary's concepts (hooks/useDictionaryConcepts): every list the assistant can add
// to, unless a test says which it holds.
vi.mock("@/hooks/useDictionaryConcepts", async () => {
  const { READY_LISTS } = await import("@/components/items/assistant/lists/readyLists");
  const all = READY_LISTS.map((l) => l.list);
  return {
    useDictionaryConcepts: () => ({ shown: state.dictionary ?? all, rendered: [], known: state.dictionaryKnown }),
  };
});
// The person's saved AI model keys (kind 12000), read and decrypted elsewhere (hooks/useAgentKeys).
vi.mock("@/hooks/useAgentKeys", () => {
  let last: { saved: unknown; answer: unknown } | null = null;
  return {
    useAgentKeys: () => {
      state.savedReads++;
      // The same answer until the keys change, as the hook gives.
      if (last?.saved !== state.saved)
        last = { saved: state.saved, answer: { ...state.saved, reveal: () => state.unlock() } };
      return last.answer;
    },
  };
});
// Whether this server offers Brainstorm AI, and its model (hooks/useHouseModel).
vi.mock("@/hooks/useHouseModel", () => ({
  useHouseModel: (pubkey: string | null) => (pubkey ? state.house : { status: "off" }),
}));
// The provider's own list of its models, and whether it takes the key (services/modelCatalog).
vi.mock("@/services/modelCatalog", () => ({
  listModels: async (at: { url: string; key: string }) => {
    state.listed.push(at);
    return state.models(at);
  },
}));
vi.mock("@/services/dictionary", async (original) => ({
  ...(await original<typeof import("@/services/dictionary")>()),
  loadConceptItems: async () => state.items,
  loadItemsAt: async (headers: string[], ds: string[]) => {
    state.soughtAt.push({ headers, ds });
    return state.itemsAt;
  },
  searchListItems: async () => state.itemsNamed,
  loadItemsNaming: async () => [],
}));
vi.mock("@/services/osm", async (original) => ({
  isFoodOrDrink: (await original<typeof import("@/services/osm")>()).isFoodOrDrink,
  locateAddress: async (words: string) => {
    state.located.push(words);
    return state.spot;
  },
  searchPlaces: async () => state.onTheMap,
  lookupPlace: async (id: string) => {
    // As long as a frame, as asking the map takes longer than none: what the wait says is drawn.
    await new Promise((asked) => setTimeout(asked, 20));
    return state.onTheMap && (state.onTheMap as { osmId: string }[]).filter((p) => p.osmId === id);
  },
}));
vi.mock("@/services/podcastDirectory", () => ({
  searchShows: async () => [
    {
      id: "7",
      title: "Night Lines",
      author: "Abel Marlow",
      feed: "https://feeds.example/night",
      image: null,
      category: "Documentary",
    },
  ],
  showById: async () => [],
  aboutShow: async () => "Trams, after dark.",
}));
vi.mock("@/services/wikidata", () => {
  const said: Record<string, [string, string, Record<string, string[]>]> = {
    Q1: [
      "O Elétrico",
      "Portuguese daily newspaper",
      { P31: ["Q2"], P856: ["https://www.eletrico.example"], P17: ["Q45"] },
    ],
    Q3: ["S.C. Cais", "football club in Lisbon", { P31: ["Q4"], P641: ["Q5"], P17: ["Q45"], P118: ["Q7"] }],
    Q6: ["Lisbon Cais", "baseball team", { P31: ["Q8"], P641: ["Q9"], P17: ["Q45"] }],
    Q7: ["Night League", "football league in Portugal", { P31: ["Q10"], P641: ["Q5"], P17: ["Q45"] }],
  };
  const NAMES = {
    Q2: "newspaper",
    Q4: "association football club",
    Q5: "association football",
    Q7: "Night League",
    Q8: "baseball team",
    Q9: "baseball",
    Q10: "association football league",
    Q45: "Portugal",
  };
  const named = (words: string) => (/cais/i.test(words) ? ["Q3", "Q6"] : /league/i.test(words) ? ["Q7"] : ["Q1"]);
  return {
    searchThings: async (words: string) => named(words).map((id) => ({ id, description: said[id][1] })),
    readThings: async (ids: string[]) =>
      ids.map((id) => ({
        id,
        name: said[id][0],
        description: said[id][1],
        aliases: /Cais/.test(said[id][0]) ? ["Cais"] : [],
        spot: null,
        facts: (p: string) => said[id][2][p] ?? [],
      })),
    namesOf: async () => new Map(Object.entries(NAMES)),
    logoOf: async () => null,
  };
});
vi.mock("@/services/unfurl", async (original) => ({
  ...(await original<object>()),
  whatAnswers: async () => "other",
  fetchUnfurl: async (url: string) =>
    url.includes("paper.example")
      ? {
          kind: "page",
          title: "Night trams, please - The Paper",
          description: null,
          image: null,
          siteName: "The Paper",
        }
      : null,
}));
vi.mock("@/services/openLibrary", () => ({
  workOfEdition: async () => null,
  searchBooks: async () => state.inTheLibrary,
  workNow: async (id: string) => id,
  lookupBook: async (id: string) =>
    state.inTheLibrary && (state.inTheLibrary as { workId: string }[]).filter((b) => b.workId === id),
}));
vi.mock("@/services/github", () => ({
  githubAccountExists: async () => state.exists,
  fetchGitHubAccount: async () => state.facts,
}));
const handleOf = (event: { tags: string[][] }) =>
  event.tags.find((t) => t[0] === "github-username")?.[1] ?? event.tags.find((t) => t[0] === "name")?.[1];
// How the item reads on a card, and its own page, stood in for: each says which item it was handed.
vi.mock("@/components/dictionary/DListItemCard", () => ({
  DListItemCardPreview: ({ event }: { event: { tags: string[][] } }) => (
    <p data-testid="draft-card">{handleOf(event)}</p>
  ),
}));
vi.mock("@/components/items/itemViews", () => ({
  tierThreeFor: () =>
    function Page({ event }: { event: { tags: string[][] } }) {
      return (
        <p data-testid="its-own-page" data-id={(event as { id?: string }).id}>
          {handleOf(event)}
        </p>
      );
    },
}));

// The map draws with Leaflet, and the place's own website is asked for its picture: neither in a test.
vi.mock("@/components/items/PlaceMap", () => ({
  PlaceMap: ({ lat, lon }: { lat: number; lon: number }) => (
    <div data-testid="place-map">
      {lat},{lon}
    </div>
  ),
}));
vi.mock("@/hooks/useSiteCard", () => ({
  useSiteCard: (url: string | null) => {
    if (url && !state.siteAsked.includes(url)) state.siteAsked.push(url);
    return null;
  },
}));

// Radix Select captures the pointer and scrolls its options into view; jsdom does neither.
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
Element.prototype.scrollIntoView ??= () => {};

import { AddByAsking } from "@/components/items/AddByAsking";
import { CornerDock } from "@/components/CornerDock";
import { useAssistantPage } from "@/hooks/useAssistantPage";
import { AssistantProvider, useAssistant } from "./AssistantProvider";
import { useOnScreen } from "@/hooks/useAssistant";
import type { OnScreen } from "@/lib/assistant/screen/screen";
import { closeAnswer, useOpenAnswer } from "@/lib/answerBox";
import { newArticle } from "@/lib/articles/article";
import { articleDrafts, keepArticle } from "@/lib/articles/drafts";
import { keepAnswerDraft } from "@/lib/answerDrafts";
import { keepPostDraft, postDrafts, usePostDrafts } from "@/lib/postDrafts";
import { listChats, loadConversation, saveConversation } from "./conversationStore";

const COMMUNITY = `39998:${CURATOR}:github-accounts`;
const header = (pubkey: string, d: string, tags: string[][]): HeaderEvent => ({
  id: pubkey.slice(0, 8).padEnd(64, "0"),
  pubkey,
  kind: 39998,
  created_at: 1,
  tags: [["d", d], ["names", "GitHub account", "GitHub accounts"], ["required", "github-username"], ...tags],
});
const community = header(CURATOR, "github-accounts", [["b", COMMUNITY, "pointer"]]);
const houseCopy = header(HOUSE, "github-accounts", [
  ["optional", "description"],
  ["b", COMMUNITY, "pointer"],
]);
const listedItem = (handle: string) => ({
  id: handle.padEnd(64, "a"),
  pubkey: ME,
  kind: 39999,
  created_at: 1,
  content: "",
  tags: [
    ["d", handle],
    ["z", COMMUNITY],
    ["github-username", handle],
  ],
});

const drafts = (...handles: (string | Record<string, string>)[]): ModelReply => ({
  text: null,
  toolCalls: handles.map((h, i) => ({
    id: `call-${i}`,
    name: "draft_item",
    input: { values: typeof h === "string" ? { "github-username": h } : h },
  })),
});
const says = (text: string): ModelReply => ({ text, toolCalls: [] });

/** A provider's list of its models, as services/modelCatalog reads it. */
const OPENROUTER_LIST = {
  status: "ready",
  key: "unchecked",
  models: [
    { id: "anthropic/claude-opus-5.5", name: "Claude Opus 5.5" },
    { id: "anthropic/claude-haiku-5.5", name: "Claude Haiku 5.5" },
    { id: "openai/gpt-6.2-astra", name: "GPT-6.2 Astra" },
  ],
};

/** The assistant somewhere in the app that isn't a list's page. */
const anywhere = (beside?: ReactNode) =>
  renderWithProviders(
    <AssistantProvider>
      <main>Some page{beside}</main>
    </AssistantProvider>,
  );
/** The assistant on a list's own page. */
const onListPage = (list: HeaderEvent = community) =>
  renderWithProviders(
    <AssistantProvider>
      <AddByAsking header={list} />
    </AssistantProvider>,
  );

/** Opens the chat from the corner: Brainstorm AI thinks, unless a test says otherwise. */
async function open() {
  const user = userEvent.setup();
  await user.click(await screen.findByTestId("add-by-asking-open"));
  return user;
}

async function ask(text: string) {
  const user = await open();
  await user.type(screen.getByTestId("add-by-asking-input"), text);
  await user.click(screen.getByTestId("add-by-asking-send"));
  return user;
}

/** The opening screen's lists, behind its one way in to them. */
const pickList = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: /Add to a list/ }));

/** The model is changed from the line that says who runs the chat. */
async function changeModel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByTestId("assistant-who-runs"));
  await user.click(await screen.findByTestId("assistant-change-model"));
}

async function say(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByTestId("add-by-asking-input"), text);
  await user.click(screen.getByTestId("add-by-asking-send"));
}

// The vouches put in the store here are signed by nobody: the store is not to check them.
const realVerify = eventStore.verifyEvent;
beforeAll(async () => {
  eventStore.verifyEvent = undefined;
  // The provider brings the drawer in when it's first wanted (AssistantProvider). Brought in here,
  // the first test to look for it isn't the one that waits for it to be read off the disk.
  await import("@/components/items/assistant/AssistantDrawer");
});
afterAll(() => {
  eventStore.verifyEvent = realVerify;
});

beforeEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
  publish.mockReset();
  publish.mockImplementation(async (t: { tags: string[][] }) => ({ ...t, id: "f".repeat(64), pubkey: ME, sig: "" }));
  toast.mockReset();
  endorse.mockReset();
  endorse.mockImplementation(async () => ({ pubkey: ME, at: 2 }));
  Object.assign(state, {
    admin: true,
    signedIn: true,
    me: ME,
    header: community,
    replies: [],
    items: [],
    exists: true,
    facts: null,
    listed: [],
    models: () => ({ status: "unreachable" }),
    house: { status: "ready", model: "brainstorm-observer" },
  });
  Object.assign(state, {
    onTheMap: [],
    itemsAt: [],
    itemsNamed: [],
    soughtAt: [],
    lists: {},
    spot: [],
    located: [],
    siteAsked: [],
    inTheLibrary: [],
    vouched: [],
    vouchReads: 0,
    dictionary: null,
    dictionaryKnown: true,
    rude: false,
    saved: { status: "none" },
    savedReads: 0,
    unlock: () => {},
  });
  // A card in the conversation is in view, as one just shown is: what waits to be seen is asked for.
  stubVisibleIntersectionObserver();
  state.keys = [];
  state.asked = [];
  state.defs = {
    governing: "house",
    settled: true,
    definitions: [
      { source: "community", resolved: resolveConcept({ community, communityCoordinate: COMMUNITY })! },
      { source: "house", resolved: resolveConcept({ community, communityCoordinate: COMMUNITY, house: houseCopy })! },
    ],
  };
});

describe("the Brainstorm Assistant", () => {
  it("is an admin's, for now", async () => {
    // Loaded once for an admin, so its absence below isn't the drawer still arriving.
    const admin = anywhere();
    await screen.findByTestId("add-by-asking-open");
    admin.unmount();

    state.admin = false;
    const member = onListPage();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("add-by-asking-open")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-here")).toBeNull();
    member.unmount();

    // And nobody's who isn't signed in, whatever this browser was once told to show.
    state.signedIn = false;
    localStorage.setItem("brainstorm_add_by_asking_demo", "1");
    onListPage();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("add-by-asking-open")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-here")).toBeNull();
  });

  it("opens from any page, and adds to the list that's on", async () => {
    anywhere();
    // The way in is Brainstorm's own mark and nothing to read: its name is for a screen reader and a pointer's rest.
    const wayIn = await screen.findByRole("button", { name: "Brainstorm" });
    expect(wayIn).toBe(screen.getByTestId("add-by-asking-open"));
    expect(within(wayIn).getByText("Brainstorm")).toHaveClass("sr-only");
    expect(wayIn).toHaveAttribute("title", "Brainstorm");
    const user = await open();
    await pickList(user);
    expect(screen.getAllByTestId("assistant-way").map((way) => way.textContent)).toEqual(["GitHub"]);
  });

  it("opens with something to say already in the message box, for the person to send or change", async () => {
    function ElsewhereInTheApp() {
      const assistant = useAssistant();
      return (
        <button type="button" onClick={() => assistant?.open("Add the sovereign individual")}>
          Add it
        </button>
      );
    }
    renderWithProviders(
      <AssistantProvider>
        <ElsewhereInTheApp />
      </AssistantProvider>,
    );
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add it" }));

    expect(await screen.findByTestId("add-by-asking-input")).toHaveValue("Add the sovereign individual");
    // Offered, not sent: nothing has gone to a model.
    expect(state.asked).toEqual([]);
    // And the cursor is in it: Enter sends, typing changes it.
    await waitFor(() => expect(screen.getByTestId("add-by-asking-input")).toHaveFocus());

    // Asked again with something else, it is that which waits to be sent.
    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Add it" }));
    expect(await screen.findByTestId("add-by-asking-input")).toHaveValue("Add the sovereign individual");
  });

  it("opens on the conversation with what's to be said, though the list of them was left showing", async () => {
    function ElsewhereInTheApp() {
      const assistant = useAssistant();
      return (
        <button type="button" onClick={() => assistant?.open("Add the sovereign individual")}>
          Add it
        </button>
      );
    }
    renderWithProviders(
      <AssistantProvider>
        <ElsewhereInTheApp />
      </AssistantProvider>,
    );
    const user = await open();
    await user.click(screen.getByTestId("assistant-chats"));
    expect(screen.queryByTestId("add-by-asking-input")).toBeNull();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());

    await user.click(await screen.findByRole("button", { name: "Add it" }));
    expect(await screen.findByTestId("add-by-asking-input")).toHaveValue("Add the sovereign individual");
    await waitFor(() => expect(screen.getByTestId("add-by-asking-input")).toHaveFocus());

    // Shut on the list of them and opened again by its button, it is the conversation that shows.
    await user.click(screen.getByTestId("assistant-chats"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());
    await user.click(screen.getByTestId("add-by-asking-open"));
    expect(await screen.findByTestId("add-by-asking-input")).toBeInTheDocument();
  });

  it("has a way in of its own on the page of a list it adds to", async () => {
    onListPage();
    const wayIn = await screen.findByTestId("add-by-asking-here");
    expect(wayIn).toHaveTextContent("Add to GitHub accounts with Brainstorm");
    await userEvent.setup().click(wayIn);
    expect(await screen.findByTestId("assistant-welcome")).toBeInTheDocument();
  });

  it("offers no way in on a list it can't add to", async () => {
    onListPage(header(CURATOR, "movies", []));
    await screen.findByTestId("add-by-asking-open");
    expect(screen.queryByTestId("add-by-asking-here")).toBeNull();
  });

  it("thinks with Brainstorm AI from the start, and asks for no key: a model of one's own is added in Settings", async () => {
    anywhere();
    const user = await open();
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
    await user.type(screen.getByTestId("add-by-asking-input"), "add octocat");
    expect(screen.getByTestId("add-by-asking-send")).toBeEnabled();

    // Where it's changed, it says what thinks and where a model of one's own goes: nowhere to type a key.
    await changeModel(user);
    expect(screen.getByTestId("assistant-using-house")).toHaveTextContent(
      "You're using Brainstorm AI. It counts against your plan.",
    );
    expect(screen.getByTestId("assistant-saved-add")).toHaveAttribute("href", AI_MODEL_SETTINGS_PATH);
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-provider")).toBeNull();
    expect(screen.queryByTestId("assistant-session-key")).toBeNull();
    await user.click(screen.getByTestId("assistant-setup-done"));
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
  });

  it("waits for a model before anything can be sent where Brainstorm AI isn't offered, and points to Settings", async () => {
    state.house = { status: "off" };
    anywhere();
    const user = await open();
    expect(screen.getByTestId("assistant-own-model")).toHaveTextContent("Brainstorm AI isn't offered here");
    expect(screen.getByTestId("assistant-setup")).toBeInTheDocument();
    expect(screen.getByTestId("assistant-saved-add")).toHaveAttribute("href", AI_MODEL_SETTINGS_PATH);
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect(screen.queryByTestId("assistant-setup-done")).toBeNull();
    await user.type(screen.getByTestId("add-by-asking-input"), "add octocat");
    expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();
  });

  it("says Brainstorm AI couldn't be reached, not that it isn't offered, with a way to try again", async () => {
    const retry = vi.fn();
    state.house = { status: "unreachable", retry };
    anywhere();
    const user = await open();
    expect(screen.getByTestId("assistant-house-unreachable")).toHaveTextContent("couldn't reach Brainstorm AI");
    expect(screen.queryByTestId("assistant-own-model")).toBeNull();
    await user.click(screen.getByTestId("assistant-house-retry"));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();
  });

  describe("the model asked of a saved key", () => {
    const OPENROUTER_KEY = { key: "saved-key-0001", url: "https://openrouter.ai/api/v1" };
    beforeEach(() => {
      state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    });
    /** Opens the chat and the card the model is changed on. */
    const openCard = async () => {
      anywhere();
      const user = await open();
      await changeModel(user);
      return user;
    };

    it("is picked from the provider's own list, and the one tapped is asked", async () => {
      state.models = () => OPENROUTER_LIST;
      state.replies = [says("Which account do you mean?")];
      const user = await openCard();
      // A model is already chosen, so the list keeps out of the way until it's asked for.
      expect(screen.getByTestId("add-by-asking-model")).toHaveValue("anthropic/claude-opus-5.5");
      expect(screen.queryAllByTestId("assistant-model-option")).toEqual([]);

      await user.click(screen.getByTestId("assistant-model-browse"));
      const options = await screen.findAllByTestId("assistant-model-option");
      expect(options).toHaveLength(3);
      // As the provider shows it to people, and as it is asked for.
      expect(options[1]).toHaveTextContent("Claude Haiku 5.5");
      expect(options[1]).toHaveTextContent("anthropic/claude-haiku-5.5");
      expect(state.listed).toEqual([{ url: "https://openrouter.ai/api/v1", key: "saved-key-0001" }]);

      await user.click(options[1]);
      expect(screen.getByTestId("add-by-asking-model")).toHaveValue("anthropic/claude-haiku-5.5");
      await user.click(screen.getByTestId("assistant-setup-done"));
      await say(user, "add someone");
      await screen.findByText("Which account do you mean?");
      expect(state.keys).toEqual([
        { url: "https://openrouter.ai/api/v1", key: "saved-key-0001", model: "anthropic/claude-haiku-5.5" },
      ]);
    });

    it("narrows the list as a name is typed, and still takes a name that isn't on it", async () => {
      state.models = () => OPENROUTER_LIST;
      const user = await openCard();
      const box = screen.getByTestId("add-by-asking-model");
      await user.clear(box);
      // Typing opens the list, narrowed to what was typed: by the name people know a model by, or the provider's.
      await user.type(box, "haiku");
      await waitFor(() => expect(screen.getAllByTestId("assistant-model-option")).toHaveLength(1));
      expect(screen.getByTestId("assistant-model-option")).toHaveTextContent("Claude Haiku 5.5");
      expect(screen.queryByTestId("assistant-model-unlisted")).toBeNull();

      // A name the list doesn't have is said to be one, and is the person's to use.
      await user.clear(box);
      await user.type(box, "my-own/fine-tune");
      expect(screen.queryAllByTestId("assistant-model-option")).toEqual([]);
      expect(screen.getByTestId("assistant-model-unlisted")).toHaveTextContent(
        "my-own/fine-tune isn't on OpenRouter's list",
      );
      expect(screen.getByTestId("assistant-setup-done")).toBeEnabled();
    });

    it("shows a long list a part at a time, and says how much more typing would find", async () => {
      state.models = () => ({
        status: "ready",
        key: "unchecked",
        models: Array.from({ length: 65 }, (_, i) => ({ id: `lab/model-${i}`, name: `Model ${i}` })),
      });
      const user = await openCard();
      await user.click(screen.getByTestId("assistant-model-browse"));
      expect(await screen.findAllByTestId("assistant-model-option")).toHaveLength(40);
      expect(screen.getByTestId("assistant-model-more")).toHaveTextContent("25 more");
    });

    it("says so when the provider refuses the saved key, before anything is said to a model", async () => {
      state.models = () => ({ status: "refused" });
      await openCard();
      expect(await screen.findByTestId("assistant-key-refused")).toHaveTextContent(
        "OpenRouter refused your saved key. Check it in Settings.",
      );
      expect(state.asked).toEqual([]);
    });

    it("says so when the provider's list can't be read, and takes a model's name all the same", async () => {
      // As the stand-in answers unless told otherwise: the provider couldn't be asked.
      const user = await openCard();
      await user.click(screen.getByTestId("assistant-model-browse"));
      expect(await screen.findByTestId("assistant-model-hint")).toHaveTextContent(
        "OpenRouter's models couldn't be read just now",
      );
      expect(screen.getByTestId("assistant-setup-done")).toBeEnabled();
    });
  });

  it("opens on a welcome, not a transcript: what to do, a few ways in, and what it won't do without you", async () => {
    state.replies = [says("Which account do you mean?")];
    anywhere();
    const user = await open();
    // Brainstorm AI thinks from the start: there is nothing to set up first.
    const welcome = within(screen.getByTestId("assistant-welcome"));
    expect(welcome.getByRole("heading", { level: 2 })).toHaveTextContent("What do you want to do?");
    expect(welcome.getAllByTestId("assistant-make").map((w) => w.getAttribute("data-make"))).toEqual([
      "post",
      "answer",
      "article",
      "list",
      "screen",
    ]);
    // Said once, at the foot, and still there when the welcome has gone.
    expect(screen.getByTestId("assistant-who-runs")).toHaveTextContent("You publish, never the AI");

    await say(user, "add someone");
    await screen.findByText("Which account do you mean?");
    // Once there is a conversation, it is the conversation that shows.
    expect(screen.queryByTestId("assistant-welcome")).toBeNull();
  });

  it("keeps which model it's using out of the conversation: named a press away, from under the message box", async () => {
    state.replies = [says("Which account do you mean?")];
    anywhere();
    const user = await ask("add someone");
    await screen.findByText("Which account do you mean?");

    const line = screen.getByTestId("assistant-who-runs");
    expect(screen.getByTestId("assistant-composer")).toContainElement(line);
    expect(screen.getByTestId("assistant")).not.toHaveTextContent("brainstorm-observer");
    await user.click(line);
    expect(await screen.findByTestId("assistant-who-model")).toHaveTextContent("Modelbrainstorm-observer");
  });

  it("keeps its header to one row of marks, each named for a screen reader and a pointer's rest", async () => {
    anywhere();
    await open();
    for (const [id, name] of [
      ["assistant-new-chat", "New chat"],
      ["assistant-chats", "Your chats"],
      ["assistant-expand", "Open Brainstorm full size"],
    ]) {
      const mark = screen.getByTestId(id);
      expect(mark).toHaveAccessibleName(name);
      expect(mark).toHaveAttribute("title", name);
      expect(mark).toHaveTextContent("");
    }
    // Nothing waits, so nothing counts it.
    expect(screen.queryByTestId("assistant-drafts-open")).toBeNull();
  });

  it("offers to make and to find, each in its row, in a word said in full to a screen reader", async () => {
    anywhere();
    const user = await open();
    const make = within(screen.getByRole("group", { name: "Create" })).getAllByRole("button");
    expect(make.map((tile) => tile.textContent)).toEqual(["Post", "Reply", "Article", "List", "Screen"]);
    expect(make[1]).toHaveAccessibleName("Reply or quote");
    expect(make[3]).toHaveAccessibleName("Add to a list");
    const find = within(screen.getByRole("group", { name: "Find" })).getAllByRole("button");
    expect(find.map((tile) => tile.textContent)).toEqual(["Listen", "Watch", "Read", "Shop", "Apps"]);
    // The rest of what it can do is one press on, from the same heading.
    await user.click(screen.getByTestId("assistant-browse-more"));
    expect(screen.getByTestId("assistant-browse-more")).toHaveAttribute("aria-expanded", "true");
  });

  it("sends on Enter and takes a new line on Shift+Enter, as a chat does", async () => {
    state.replies = [says("Which account do you mean?")];
    anywhere();
    const user = await open();

    const box = screen.getByTestId("add-by-asking-input");
    await user.type(box, "add someone{Shift>}{Enter}{/Shift}called octocat");
    expect(box).toHaveValue("add someone\ncalled octocat");
    expect(state.asked).toEqual([]);

    await user.type(box, "{Enter}");
    await screen.findByText("Which account do you mean?");
    expect(box).toHaveValue("");
    expect(state.asked).toHaveLength(1);
  });

  it("leaves a receipt where a draft was published: what was added, to which list, and the way to its page", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));

    const receipt = await screen.findByTestId("add-by-asking-added");
    expect(receipt).toHaveTextContent("Added to GitHub accounts");
    // The item itself, as it reads on the list, not a line of text about it.
    expect(within(receipt).getByTestId("draft-card")).toHaveTextContent("octocat");
    expect(within(receipt).getByRole("link")).toHaveAttribute("href", expect.stringMatching(/^\/e\//));
  });

  it("folds a long reply to its first lines, with the rest a tap away", async () => {
    const long =
      "I drafted octocat for you. " +
      "Here is a great deal more than anyone needs to read about what was checked and how. ".repeat(6);
    state.replies = [drafts("octocat"), says(long)];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByTestId("draft-card");

    const more = screen.getByTestId("assistant-more");
    expect(more).toHaveAttribute("aria-expanded", "false");
    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    // A short reply has nothing to fold.
    expect(screen.getAllByTestId("assistant-more")).toHaveLength(1);
  });

  it("offers each list as a way in while nothing has been said: a tap starts the conversation, and asks the model nothing", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await open();
    await pickList(user);
    const ways = screen.getAllByTestId("assistant-way");
    expect(ways.map((way) => way.textContent)).toEqual(["GitHub"]);
    await user.click(ways[0]);
    // The assistant asks which, in its own words kept here: no model was asked to ask.
    expect(screen.getByText("Add a GitHub account")).toBeInTheDocument();
    expect(screen.getByText(/Which account\?/)).toBeInTheDocument();
    expect(state.asked).toEqual([]);
    expect(screen.queryByTestId("assistant-welcome")).toBeNull();
    // The answer is the person's to type, with something to go by where they type it.
    const box = screen.getByTestId("add-by-asking-input");
    expect(box).toHaveFocus();
    expect(box).toHaveAttribute("placeholder", expect.stringContaining("octocat"));

    await say(user, "octocat");
    await screen.findByText("Here's octocat.");
    expect(screen.getByTestId("draft-card")).toHaveTextContent("octocat");
    // The model heard the conversation as the person read it.
    const heard = (state.asked[0] as { messages: { role: string; text?: string }[] }).messages;
    expect(heard.map((m) => [m.role, m.text])).toEqual([
      ["user", "Add a GitHub account"],
      ["assistant", expect.stringMatching(/^Which account\?/)],
      ["user", "octocat"],
    ]);
    expect(box).toHaveAttribute("placeholder", "Ask or make anything");
  });

  it("shows a draft as a card in the conversation, and signs nothing until Publish is pressed", async () => {
    state.replies = [drafts({ "github-username": "octocat", description: "GitHub's mascot" }), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat, GitHub's mascot");

    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(await screen.findByTestId("draft-card")).toHaveTextContent("octocat");
    // Brainstorm AI was asked, with no key of the person's.
    expect(state.keys).toEqual([{ url: "http://test.invalid/user/ai/v1", key: "", model: "brainstorm-observer" }]);
    expect(publish).not.toHaveBeenCalled();
    // The button is short; which list it publishes to is still its name.
    expect(screen.getByRole("button", { name: "Publish to GitHub accounts" })).toBe(
      screen.getByTestId("add-by-asking-publish"),
    );

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0]).toMatchObject({
      kind: 39999,
      tags: expect.arrayContaining([
        ["z", COMMUNITY],
        ["github-username", "octocat"],
        ["description", "GitHub's mascot"],
      ]),
    });
    expect(await screen.findByTestId("add-by-asking-added")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
  });

  it("shows an event it proposes, kept with its conversation, and signs it at the press alone", async () => {
    const input = { kind: 30315, d: "general", content: "on the night tram" };
    state.replies = [
      { text: null, toolCalls: [{ id: "e", name: "propose_nostr_event", input }] },
      says("Look it over."),
      says("Good."),
    ];
    eventSign.mockImplementation(async (event: object) => ({ ...event, state: "done", signed: { id: "f".repeat(64), kind: 30315, pubkey: state.me, tags: [["d", "general"]], content: "", created_at: 1, sig: "s" } })); // prettier-ignore
    const { unmount } = anywhere();
    await ask("set my status");
    expect(await screen.findByTestId("event-content")).toHaveTextContent("on the night tram");
    unmount();
    anywhere();
    const user = await open();
    const card = await screen.findByTestId("event-card");
    expect(eventSign).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("event-sign"));
    await waitFor(() => expect(card).toHaveAttribute("data-state", "done"));
    expect(eventSign.mock.calls).toEqual([
      [expect.objectContaining({ kind: 30315, content: input.content }), state.me],
    ]);
    await say(user, "thanks");
    await screen.findByText("Good.");
    expect(JSON.stringify((state.asked.at(-1) as { messages: unknown[] }).messages)).toContain(
      "signed by the person and published",
    );
  });

  describe("doing things to people", () => {
    const proposes = (people: string[], more: object = {}): ModelReply => ({
      text: null,
      toolCalls: [{ id: "act", name: "propose_action", input: { action: "follow", people, ...more } }],
    });
    const heard = () => JSON.stringify((state.asked.at(-1) as { messages: unknown[] }).messages);

    it("shows everyone it proposes to follow, and signs for those left ticked at the press, and no sooner", async () => {
      state.replies = [proposes(["Ana", "Bo"]), says("Look them over."), says("Good.")];
      actRun.mockResolvedValue({ done: ["a".repeat(64)], left: [], made: [] });
      anywhere();
      const user = await ask("follow Ana and Bo");
      const card = await screen.findByTestId("act-card");
      expect(screen.getAllByTestId("act-row").map((r) => r.textContent)).toEqual([
        expect.stringContaining("Ana"),
        expect.stringContaining("Bo"),
      ]);
      expect(actRun).not.toHaveBeenCalled();
      await user.click(within(card).getByRole("checkbox", { name: /^Bo/ }));
      await user.click(screen.getByRole("button", { name: "Follow 1 person" }));
      await waitFor(() => expect(card).toHaveAttribute("data-state", "done"));
      expect(actRun).toHaveBeenCalledTimes(1);
      expect(actRun.mock.calls[0].slice(1, 3)).toEqual([["a".repeat(64)], state.me]);
      await say(user, "thanks");
      await screen.findByText("Good.");
      expect(heard()).toContain("these actions on people and posts stand so");
      // And it is told once.
      state.replies = [says("Bye.")];
      await say(user, "bye");
      await screen.findByText("Bye.");
      expect(heard().match(/these actions on people and posts stand so/g)).toHaveLength(1);
    });

    it("keeps one that waits with its conversation, and undoes what was done", async () => {
      state.replies = [proposes(["Ana"]), says("Look.")];
      actRun.mockResolvedValue({ done: ["a".repeat(64)], left: [], made: [] });
      actUndo.mockResolvedValue({ done: ["a".repeat(64)], left: [], made: [] });
      const { unmount } = anywhere();
      await ask("follow Ana");
      await screen.findByTestId("act-card");
      unmount();
      anywhere();
      const user = await open();
      await user.click(await screen.findByTestId("act-confirm"));
      await user.click(await screen.findByTestId("act-undo"));
      expect(await screen.findByText("Undone")).toBeInTheDocument();
    });

    it("leaves it be at Not now", async () => {
      state.replies = [proposes(["Ana"]), says("Look.")];
      anywhere();
      const user = await ask("follow Ana");
      await user.click(await screen.findByTestId("act-decline"));
      expect(screen.getByTestId("act-card")).toHaveAttribute("data-state", "declined");
      expect(actRun).not.toHaveBeenCalled();
    });
  });

  it("shows a draft the moment it's made, to publish while the model is still to say its last word", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [drafts("octocat"), new Promise<ModelReply>((resolve) => (answer = resolve))];
    anywhere();
    const user = await ask("add octocat");

    // The card is there, and the wait says the turn isn't over.
    expect(await screen.findByTestId("draft-card")).toHaveTextContent("octocat");
    expect(screen.getByTestId("add-by-asking-working")).toBeInTheDocument();

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("add-by-asking-added")).toBeInTheDocument();

    // The model's last word comes after it, and what was published isn't a draft again.
    answer(says("Here's octocat."));
    const last = await screen.findByText("Here's octocat.");
    expect(screen.queryByTestId("add-by-asking-working")).toBeNull();
    expect(screen.getAllByTestId("add-by-asking-added")).toHaveLength(1);
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    expect(
      screen.getByTestId("add-by-asking-added").compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("opens a draft's own page on demand", async () => {
    state.replies = [drafts("octocat"), says("Drafted.")];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByTestId("draft-card");
    expect(screen.queryByTestId("its-own-page")).toBeNull();
    await user.click(screen.getByTestId("add-by-asking-preview-toggle"));
    expect(await screen.findByTestId("its-own-page")).toHaveTextContent("octocat");
  });

  it("points at the item that's already there, with nothing to publish", async () => {
    state.items = [listedItem("Octocat")];
    state.replies = [drafts("octocat"), says("octocat is already on the list.")];
    anywhere();
    await ask("add octocat");

    expect(await screen.findByTestId("add-by-asking-listed")).toHaveTextContent("Octocat");
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
  });

  it("leaves the room to the conversation once there is one: what it can do is at the +", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByText("Here's octocat.");
    expect(screen.queryByTestId("assistant-make")).toBeNull();
    expect(screen.queryByTestId("assistant-way")).toBeNull();
    expect(within(screen.getByTestId("assistant-composer")).queryByRole("button", { name: "My feed" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "What I can do" }));
    await user.click(within(screen.getByTestId("assistant-slash")).getByText("Add to a list"));
    expect(screen.getByTestId("assistant-skill")).toHaveTextContent("Add to a list");
  });

  it("holds to what shows above a phone's keyboard while the message box has focus", async () => {
    // A phone: a finger for a pointer, and a visual viewport the keyboard takes the foot of.
    const moved = new Set<() => void>();
    const vv = {
      offsetTop: 0,
      height: window.innerHeight,
      addEventListener: (_: string, fn: () => void) => moved.add(fn),
      removeEventListener: (_: string, fn: () => void) => moved.delete(fn),
    };
    vi.stubGlobal("visualViewport", vv);
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q === "(pointer: coarse)",
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    try {
      anywhere();
      const user = await open();
      const drawer = screen.getByTestId("assistant");
      await user.click(screen.getByTestId("add-by-asking-input"));
      vv.height = 400;
      vv.offsetTop = 120;
      act(() => moved.forEach((fn) => fn()));
      // iOS scrolls the page under the keyboard: the drawer's header and its message box both stay in sight.
      expect(drawer.style).toMatchObject({ top: "120px", height: "400px" });
      // Still the drawer, at its own edge and over its own backdrop.
      expect(drawer.style.left).toBe("");
      expect(drawer.style.zIndex).toBe("");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  describe("on a phone, while the message box has focus", () => {
    // A finger for a pointer: focusing a field brings up a keyboard that takes half the screen.
    const phone = (is: boolean) =>
      vi.stubGlobal("matchMedia", (q: string) => ({
        matches: is && q === "(pointer: coarse)",
        addEventListener() {},
        removeEventListener() {},
        addListener() {},
        removeListener() {},
      }));
    afterEach(() => vi.unstubAllGlobals());
    const leave = () => act(() => (document.activeElement as HTMLElement | null)?.blur());

    it("puts who runs it away while a phone's keyboard is up: the room is the conversation's", async () => {
      phone(true);
      anywhere();
      const user = await open();
      leave();
      await screen.findByTestId("assistant-who-runs");

      await user.click(screen.getByTestId("add-by-asking-input"));
      await waitFor(() => expect(screen.queryByTestId("assistant-who-runs")).toBeNull());
      leave();
      await screen.findByTestId("assistant-who-runs");
    });

    it("keeps the keyboard up for a press on a button, so the press lands where it was aimed", async () => {
      phone(true);
      state.replies = [drafts("octocat"), says("Here's octocat.")];
      anywhere();
      const user = await ask("add octocat");
      await screen.findByText("Here's octocat.");
      const box = screen.getByTestId("add-by-asking-input");
      await user.click(box);

      // Focus leaving the box lets go of the hold over the keyboard: everything moved under the
      // finger, and the press landed on nothing.
      await user.click(screen.getByTestId("add-by-asking-edit"));
      expect(box).toHaveFocus();
      expect(screen.getByTestId("add-by-asking-edit")).toHaveTextContent("Done");

      // What was said is no button: a press there still puts the keyboard away.
      await user.click(screen.getByText("Here's octocat."));
      expect(box).not.toHaveFocus();
    });

    it("lets a press on a button take focus at a desk, as a press does", async () => {
      phone(false);
      state.replies = [drafts("octocat"), says("Here's octocat.")];
      anywhere();
      const user = await ask("add octocat");
      await screen.findByText("Here's octocat.");
      await user.click(screen.getByTestId("add-by-asking-input"));

      await user.click(screen.getByTestId("add-by-asking-edit"));
      expect(screen.getByTestId("add-by-asking-edit")).toHaveFocus();
    });

    it("leaves what is said around the message box at a desk, where no keyboard takes the room", async () => {
      phone(false);
      state.replies = [drafts("octocat"), says("Here's octocat.")];
      anywhere();
      const user = await ask("add octocat");
      await screen.findByText("Here's octocat.");
      await user.click(screen.getByTestId("add-by-asking-input"));
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.getByTestId("assistant-who-runs")).toBeInTheDocument();
    });
  });

  it("asks for a model where the conversation has got to, not back at its start", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");
    const reply = await screen.findByText("Here's octocat.");
    const conversation = screen.getByTestId("add-by-asking");
    // Scrolled up to read, and then the model is to be changed.
    fireEvent.wheel(conversation);
    conversation.scrollTop = 0;
    await changeModel(user);

    // After what was last said, and brought into sight: at the start it was a screen or more away.
    const setup = await screen.findByTestId("assistant-setup");
    expect(reply.compareDocumentPosition(setup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(conversation.scrollTop).toBe(900));
    // The greeting is for a first meeting.
    expect(screen.queryByText(/^Hi\. I can find/)).toBeNull();
    tall.mockRestore();
  });

  it("keeps its button above whatever is at the foot of the window, a phone's tab bar among it", async () => {
    anywhere();
    // What stands at the foot of the window says how tall it is (lib/bottomChrome): the button, as
    // the app's other floating ones, is lifted by it. Under it, it hid two of the phone's tabs.
    expect((await screen.findByTestId("add-by-asking-open")).className).toContain("var(--bs-bottom-chrome,0px)");
  });

  it("says its button is in the corner, so what else floats there stands over it and not under", async () => {
    const corner = () => document.documentElement.style.getPropertyValue("--bs-corner-chrome");
    const { unmount } = anywhere();
    await screen.findByTestId("add-by-asking-open");
    // Back to top, a page's own button: each adds this to where it sits (lib/bottomChrome).
    expect(corner()).toBe("3.5rem");
    unmount();
    expect(corner()).toBe("");
  });

  it("is drawn in the place a page offers it, and then takes no corner", async () => {
    // A page that is all reading (the Observer's paper) has no corner to give: the button
    // stood over the text. It offers a place in its own bar (components/CornerDock).
    const corner = () => document.documentElement.style.getPropertyValue("--bs-corner-chrome");
    const page = (docked: boolean) => (
      <AssistantProvider>
        <header data-testid="bar">{docked && <CornerDock />}</header>
        <main>Some page</main>
      </AssistantProvider>
    );
    const { rerender } = renderWithProviders(page(true));
    await waitFor(() => expect(screen.getByTestId("bar")).toContainElement(screen.getByTestId("add-by-asking-open")));
    const docked = screen.getByTestId("add-by-asking-open");
    expect(docked.className).not.toContain("fixed");
    // One of the bar's tools, and quiet: the bar's one filled button is the page's own.
    expect(docked.className.split(" ")).not.toContain("bg-brand-primary");
    // What else floats in the corner (back to top) has nothing to stand over.
    expect(corner()).toBe("");
    // The same button, opened the same way.
    fireEvent.click(docked);
    expect(await screen.findByTestId("add-by-asking")).toBeInTheDocument();
    // The page gone, it floats again.
    rerender(page(false));
    await waitFor(() => expect(screen.getByTestId("add-by-asking-open").className).toContain("fixed"));
    expect(screen.getByTestId("bar")).not.toContainElement(screen.getByTestId("add-by-asking-open"));
    expect(corner()).toBe("3.5rem");
  });

  it("keeps what a draft says only to a screen reader inside the conversation's own scroll", async () => {
    anywhere();
    await open();
    // A label kept for a screen reader alone is placed out of the flow. With nothing nearer to be
    // placed against, it lies against the page, and a long conversation then scrolls the page under it.
    expect(screen.getByTestId("add-by-asking")).toHaveClass("relative");
  });

  it("lets the person vouch for the item that's already there from its card: signed at their press, and not before", async () => {
    state.items = [listedItem("Octocat")];
    state.replies = [drafts("octocat"), says("octocat is already on the list.")];
    anywhere();
    const user = await ask("add octocat");
    const listed = within(await screen.findByTestId("add-by-asking-listed"));
    const vouch = await listed.findByTestId("assistant-vouch");
    expect(vouch).toHaveTextContent("Vouch for it");
    // Found and shown is not vouched for: that is the person's to do.
    expect(endorse).not.toHaveBeenCalled();

    await user.click(vouch);
    await waitFor(() => expect(endorse).toHaveBeenCalledTimes(1));
    expect(endorse.mock.calls[0][0]).toMatchObject({ id: listedItem("Octocat").id, kind: 39999 });
    await waitFor(() => expect(listed.getByTestId("assistant-vouch")).toHaveTextContent("Vouched"));
    expect(listed.getByTestId("assistant-vouch")).toBeDisabled();
    // Vouching isn't opening it: the conversation stays where it is.
    expect(screen.getByTestId("assistant")).toBeInTheDocument();
  });

  it("says so where the person has vouched for it already, with nothing left to press", async () => {
    state.items = [listedItem("Octocat")];
    state.vouched = [{ pubkey: ME, at: 1 }];
    state.replies = [drafts("octocat"), says("octocat is already on the list.")];
    anywhere();
    await ask("add octocat");
    const listed = within(await screen.findByTestId("add-by-asking-listed"));
    await waitFor(() => expect(listed.getByTestId("assistant-vouch")).toHaveTextContent("Vouched"));
    expect(listed.getByTestId("assistant-vouch")).toBeDisabled();
  });

  it("offers no vouching until it's known whether the person has vouched already", async () => {
    let answer: (who: { pubkey: string; at: number }[]) => void = () => {};
    state.vouched = new Promise((resolve) => (answer = resolve));
    state.items = [listedItem("Octocat")];
    state.replies = [drafts("octocat"), says("octocat is already on the list.")];
    anywhere();
    await ask("add octocat");
    const listed = within(await screen.findByTestId("add-by-asking-listed"));
    // The relays haven't said: a press now could be a second vouch for the same thing.
    expect(await listed.findByTestId("assistant-vouch")).toBeDisabled();
    expect(endorse).not.toHaveBeenCalled();

    answer([]);
    await waitFor(() => expect(listed.getByTestId("assistant-vouch")).toBeEnabled());
    expect(listed.getByTestId("assistant-vouch")).toHaveTextContent("Vouch for it");
  });

  it("asks who has vouched for an item only once its card comes into view", async () => {
    const view = stubControllableIntersectionObserver();
    state.items = [listedItem("Octocat")];
    state.replies = [drafts("octocat"), says("octocat is already on the list.")];
    anywhere();
    await ask("add octocat");
    const listed = within(await screen.findByTestId("add-by-asking-listed"));
    await screen.findByText("octocat is already on the list.");
    // A long conversation has many such cards up out of sight: none of them asks a relay anything.
    expect(state.vouchReads).toBe(0);
    expect(listed.queryByTestId("assistant-vouch")).toBeNull();

    view.bringAllIntoView();
    expect(await listed.findByTestId("assistant-vouch")).toHaveTextContent("Vouch for it");
    expect(state.vouchReads).toBe(1);
  });

  it("drafts nothing for a handle GitHub doesn't have", async () => {
    state.exists = false;
    state.replies = [drafts("no-such-handle"), says("There's no such account.")];
    anywhere();
    await ask("add no-such-handle");

    expect(await screen.findByText("There's no such account.")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-draft")).toBeNull();
  });

  it("gives each of several things a card of its own, published or discarded one at a time", async () => {
    state.replies = [drafts("hubot", "octocat"), says("Both drafted.")];
    anywhere();
    const user = await ask("add hubot and octocat");

    const cards = await screen.findAllByTestId("add-by-asking-draft");
    expect(cards.map((c) => within(c).getByTestId("draft-card").textContent)).toEqual(["hubot", "octocat"]);
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("2");

    await user.click(within(cards[1]).getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toContainEqual(["github-username", "octocat"]);
    await waitFor(() => expect(screen.getAllByTestId("add-by-asking-draft")).toHaveLength(1));
    // The one still a draft, and the one published: each as its own card, in its own state.
    expect(within(screen.getByTestId("add-by-asking-draft")).getByTestId("draft-card")).toHaveTextContent("hubot");
    expect(within(screen.getByTestId("add-by-asking-added")).getByTestId("draft-card")).toHaveTextContent("octocat");

    await user.click(screen.getByTestId("add-by-asking-discard"));
    expect(screen.queryByTestId("add-by-asking-draft")).toBeNull();
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("publishes everything a turn drafted at one press, and offers that only for more than one", async () => {
    state.replies = [drafts("octocat", "hubot"), says("Both drafted."), drafts("monalisa"), says("Here's monalisa.")];
    anywhere();
    const user = await ask("add octocat and hubot");
    await screen.findByText("Both drafted.");

    const all = await screen.findByTestId("add-by-asking-publish-all");
    expect(all).toHaveTextContent("Publish all 2");
    await user.click(all);
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(publish.mock.calls.map(([t]) => handleOf(t))).toEqual(["octocat", "hubot"]);
    await waitFor(() => expect(screen.getAllByTestId("add-by-asking-added")).toHaveLength(2));
    expect(screen.queryByTestId("add-by-asking-publish-all")).toBeNull();

    // One draft has its own button, and that is enough.
    await say(user, "add monalisa");
    await screen.findByText("Here's monalisa.");
    expect(screen.getByTestId("add-by-asking-publish")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-publish-all")).toBeNull();
  });

  it("stops publishing the rest when one isn't signed: a no is a no to going on", async () => {
    state.replies = [drafts("octocat", "hubot"), says("Both drafted.")];
    publish.mockRejectedValueOnce(new Error("The signer said no."));
    anywhere();
    const user = await ask("add octocat and hubot");
    await screen.findByText("Both drafted.");

    await user.click(await screen.findByTestId("add-by-asking-publish-all"));
    expect(await screen.findByTestId("add-by-asking-error")).toHaveTextContent("The signer said no.");
    expect(publish).toHaveBeenCalledTimes(1);
    expect(screen.getAllByTestId("add-by-asking-publish")).toHaveLength(2);
    // Not the model's failing: there is no turn to try again.
    expect(screen.queryByTestId("assistant-error-retry")).toBeNull();
  });

  it("lets go of a draft once the thing is found on the list: there is nothing left to publish", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat."), drafts("octocat"), says("It's listed now.")];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByText("Here's octocat.");
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");

    // Someone else added it meanwhile.
    state.items = [listedItem("octocat")];
    await say(user, "add octocat");
    await screen.findByText("It's listed now.");
    expect(screen.getByTestId("add-by-asking-listed")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-draft")).toBeNull();
    expect(screen.queryByTestId("assistant-waiting")).toBeNull();
  });

  it("keeps a draft where it was made while other things are asked", async () => {
    state.items = [listedItem("hubot")];
    state.replies = [drafts("octocat"), says("Here's octocat."), drafts("hubot"), says("Already there.")];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByTestId("draft-card");
    await say(user, "add hubot");

    // The one that's already there shows as the item it is, and the draft is still a draft.
    expect(within(await screen.findByTestId("add-by-asking-listed")).getByTestId("draft-card")).toHaveTextContent(
      "hubot",
    );
    expect(within(screen.getByTestId("add-by-asking-draft")).getByTestId("draft-card")).toHaveTextContent("octocat");
    expect(screen.getByTestId("add-by-asking-publish")).toBeInTheDocument();
  });

  it("reads the handle out of however it was written, and describes the account by the name GitHub has for it", async () => {
    // This reader sees the list as the community wrote it, the handle alone: the house's copy declares the description.
    (state.defs as { governing: string }).governing = "community";
    state.facts = { name: "The Octocat" };
    state.replies = [drafts("https://github.com/octocat"), says("Drafted octocat.")];
    anywhere();
    const user = await ask("add https://github.com/octocat");

    // What was filled in is said on the card, whether or not this reader's definition draws it.
    expect(await screen.findByTestId("add-by-asking-carries")).toHaveTextContent("description: The Octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toEqual(
      expect.arrayContaining([
        ["github-username", "octocat"],
        ["description", "The Octocat"],
      ]),
    );
  });

  it("lets a draft's fields be changed by hand, publishes what they were changed to, and tells the model", async () => {
    state.facts = { name: "The Octocat" };
    state.replies = [drafts("octocat"), says("Drafted octocat."), says("Noted.")];
    anywhere();
    const user = await ask("add octocat");

    await user.click(await screen.findByTestId("add-by-asking-edit"));
    const description = screen.getByTestId("add-by-asking-field-description");
    expect(description).toHaveValue("The Octocat");
    await user.clear(description);
    await user.type(description, "GitHub's mascot");
    // Which account it is isn't a field to retype: that's asked for again.
    expect(screen.queryByTestId("add-by-asking-field-github-username")).toBeNull();

    await say(user, "thanks");
    await screen.findByText("Noted.");
    const last = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
    expect(last.text).toContain("thanks");
    expect(last.text).toContain("GitHub's mascot");

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toContainEqual(["description", "GitHub's mascot"]);
  });

  it("steps aside when an item is opened from it, so the item's page is what shows", async () => {
    state.items = [listedItem("Octocat")];
    state.replies = [
      drafts("octocat"),
      says("octocat is already on the list."),
      drafts("hubot"),
      says("Here's hubot."),
    ];
    anywhere();
    const user = await ask("add octocat");
    await user.click(within(await screen.findByTestId("add-by-asking-listed")).getByRole("link"));
    await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());

    // The conversation is where it was left, and an item just added opens the same way.
    await user.click(screen.getByTestId("add-by-asking-open"));
    expect(await screen.findByTestId("add-by-asking-listed")).toBeInTheDocument();
    await say(user, "add hubot");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await user.click(within(await screen.findByTestId("add-by-asking-added")).getByRole("link"));
    await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());
  });

  it("keeps the conversation while the drawer is shut, and starts over when asked", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByTestId("draft-card");

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());
    // What's waiting rides on the button.
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");

    await user.click(screen.getByTestId("add-by-asking-open"));
    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(screen.getByTestId("draft-card")).toHaveTextContent("octocat");

    await user.click(screen.getByTestId("assistant-new-chat"));
    expect(screen.queryByText("Here's octocat.")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-draft")).toBeNull();
  });

  it("starts a new conversation without losing the last: it is there to go back to, with its draft", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat."), says("Which book?")];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByText("Here's octocat.");

    await user.click(screen.getByTestId("assistant-new-chat"));
    expect(screen.getByTestId("assistant-welcome")).toBeInTheDocument();
    await say(user, "add a book");
    await screen.findByText("Which book?");
    // The new one starts from nothing: the model isn't told the last one again.
    const heard = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages;
    expect(heard.map((m) => m.text)).toEqual(["add a book"]);

    // Both are listed, the last one written first, each by the first thing said in it.
    await user.click(screen.getByTestId("assistant-chats"));
    const chats = screen.getAllByTestId("assistant-chat");
    expect(chats.map((chat) => within(chat).getByTestId("assistant-chat-title").textContent)).toEqual([
      "add a book",
      "add octocat",
    ]);
    expect(chats[1]).toHaveTextContent("1 draft");

    await user.click(within(chats[1]).getByTestId("assistant-chat-open"));
    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(screen.getByTestId("draft-card")).toHaveTextContent("octocat");
    expect(screen.queryByText("Which book?")).toBeNull();
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");
  });

  it("lets a conversation go when asked twice, and not for one press", async () => {
    state.replies = [says("Which account do you mean?"), says("Which book?")];
    anywhere();
    const user = await ask("add someone");
    await screen.findByText("Which account do you mean?");
    await user.click(screen.getByTestId("assistant-new-chat"));
    await say(user, "add a book");
    await screen.findByText("Which book?");

    await user.click(screen.getByTestId("assistant-chats"));
    const older = () => screen.getAllByTestId("assistant-chat")[1];
    await user.click(within(older()).getByTestId("assistant-chat-delete"));
    // Asked once, it asks back: a conversation may hold drafts.
    expect(screen.getAllByTestId("assistant-chat")).toHaveLength(2);
    await user.click(within(older()).getByTestId("assistant-chat-delete"));
    expect(screen.getAllByTestId("assistant-chat")).toHaveLength(1);
    expect(screen.getByTestId("assistant-chat-title")).toHaveTextContent("add a book");
  });

  it("finishes a turn into the conversation it was asked in, when another was opened meanwhile", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Hello.")];
    anywhere();
    const user = await ask("add someone");
    await screen.findByTestId("add-by-asking-working");

    await user.click(screen.getByTestId("assistant-new-chat"));
    // The new conversation isn't the one waiting on a model.
    expect(screen.queryByTestId("add-by-asking-working")).toBeNull();
    answer(says("Which account do you mean?"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("Which account do you mean?")).toBeNull();

    await user.click(screen.getByTestId("assistant-chats"));
    await user.click(screen.getByTestId("assistant-chat-open"));
    expect(await screen.findByText("Which account do you mean?")).toBeInTheDocument();
  });

  it("still shows a turn working when its conversation is gone back to, and takes nothing more until it's done", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Hello.")];
    anywhere();
    const user = await ask("add someone");
    await screen.findByTestId("add-by-asking-working");
    await user.click(screen.getByTestId("assistant-new-chat"));
    expect(screen.queryByTestId("add-by-asking-working")).toBeNull();

    await user.click(screen.getByTestId("assistant-chats"));
    await user.click(screen.getByTestId("assistant-chat-open"));
    expect(screen.getByTestId("add-by-asking-working")).toBeInTheDocument();
    // A second thing said over the first would leave the model's record and the conversation apart.
    await user.type(screen.getByTestId("add-by-asking-input"), "and hubot");
    expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();

    answer(says("Which account do you mean?"));
    expect(await screen.findByText("Which account do you mean?")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("add-by-asking-working")).toBeNull());
    expect(screen.getByTestId("add-by-asking-send")).toBeEnabled();
    expect(state.asked).toHaveLength(1);
  });

  it("still shows a turn working when the assistant is drawn anew while it works, and shows what came of it", async () => {
    // A Session renewed takes the assistant away and brings it back: the turn was sent by what was drawn before.
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Hello.")];
    const first = anywhere();
    await ask("add someone");
    await screen.findByTestId("add-by-asking-working");
    first.unmount();

    anywhere();
    const user = await open();
    expect(await screen.findByText("add someone")).toBeInTheDocument();
    expect(screen.getByTestId("add-by-asking-working")).toBeInTheDocument();
    // A second thing said over the first would leave the model's record and the conversation apart.
    await user.type(screen.getByTestId("add-by-asking-input"), "and hubot");
    expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();

    answer(says("Which account do you mean?"));
    expect(await screen.findByText("Which account do you mean?")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("add-by-asking-working")).toBeNull());
    expect(screen.getByTestId("add-by-asking-send")).toBeEnabled();
    expect(state.asked).toHaveLength(1);
  });

  it("records a draft signed after its conversation was left in that conversation, not the one that's open", async () => {
    let sign = () => {};
    publish.mockImplementationOnce(
      (t: { tags: string[][] }) =>
        new Promise((resolve) => (sign = () => resolve({ ...t, id: "f".repeat(64), pubkey: ME, sig: "" }))),
    );
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

    // The signer is still asking when another conversation is opened.
    await user.click(screen.getByTestId("assistant-new-chat"));
    sign();
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByTestId("add-by-asking-added")).toBeNull();
    expect(screen.getByTestId("assistant-welcome")).toBeInTheDocument();

    await user.click(screen.getByTestId("assistant-chats"));
    const left = screen.getByTestId("assistant-chat");
    expect(left).not.toHaveTextContent("draft");
    await user.click(within(left).getByTestId("assistant-chat-open"));
    expect(await screen.findByTestId("add-by-asking-added")).toHaveTextContent("Added to GitHub accounts");
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
  });

  it("lets a draft be published in one conversation while a signing still waits in another", async () => {
    let sign = () => {};
    publish.mockImplementationOnce(
      (t: { tags: string[][] }) =>
        new Promise((resolve) => (sign = () => resolve({ ...t, id: "e".repeat(64), pubkey: ME, sig: "" }))),
    );
    state.replies = [drafts("octocat"), says("Here's octocat."), drafts("hubot"), says("Here's hubot.")];
    anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

    // The signer hasn't answered for octocat. Another conversation isn't held up by that.
    await user.click(screen.getByTestId("assistant-new-chat"));
    await say(user, "add hubot");
    await screen.findByText("Here's hubot.");
    expect(screen.getByTestId("add-by-asking-publish")).toBeEnabled();
    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(await screen.findByTestId("add-by-asking-added")).toHaveTextContent("Added to GitHub accounts");

    // Gone back to, the first still shows its signing asked for, and isn't asked for twice.
    await user.click(screen.getByTestId("assistant-chats"));
    await user.click(within(screen.getAllByTestId("assistant-chat")[1]).getByTestId("assistant-chat-open"));
    expect(await screen.findByTestId("add-by-asking-publish")).toBeDisabled();
    sign();
    expect(await screen.findByTestId("add-by-asking-added")).toBeInTheDocument();
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it("says so where a draft's signing fails after its conversation was left", async () => {
    let refuse = () => {};
    publish.mockImplementationOnce(
      () => new Promise((_, reject) => (refuse = () => reject(new Error("The signer said no")))),
    );
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

    await user.click(screen.getByTestId("assistant-new-chat"));
    refuse();
    // Nobody is in that conversation to read why: it is said where the person is.
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: "Couldn't publish octocat", description: "The signer said no" }),
      ),
    );
    // And it is a draft still, where it was.
    await user.click(screen.getByTestId("assistant-chats"));
    expect(screen.getByTestId("assistant-chat")).toHaveTextContent("1 draft");
  });

  it("says nothing over the page of a signing the person cancelled, or of a draft whose conversation is gone", async () => {
    let refuse: (why: Error) => void = () => {};
    const asked = () => new Promise((_, reject) => (refuse = reject));
    publish.mockImplementationOnce(asked).mockImplementationOnce(asked);
    state.replies = [drafts("octocat"), says("Here's octocat."), drafts("hubot"), says("Here's hubot.")];
    anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

    // Left, and then cancelled in the signer: they know they did.
    await user.click(screen.getByTestId("assistant-new-chat"));
    refuse(Object.assign(new Error("Unlock cancelled"), { name: "UnlockCancelled" }));
    await new Promise((r) => setTimeout(r, 30));
    expect(toast).not.toHaveBeenCalled();

    // Asked for in another, which is then let go: there is no draft left to speak of.
    await say(user, "add hubot");
    await screen.findByText("Here's hubot.");
    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    await user.click(screen.getByTestId("assistant-chats"));
    const newest = () => screen.getAllByTestId("assistant-chat")[0];
    await user.click(within(newest()).getByTestId("assistant-chat-delete"));
    await user.click(within(newest()).getByTestId("assistant-chat-delete"));
    refuse(new Error("The signer said no"));
    await new Promise((r) => setTimeout(r, 30));
    expect(toast).not.toHaveBeenCalled();
  });

  it("doesn't offer a draft for signing twice when the assistant is drawn anew while its signer is asked", async () => {
    let sign = () => {};
    publish.mockImplementationOnce(
      (t: { tags: string[][] }) =>
        new Promise((resolve) => (sign = () => resolve({ ...t, id: "f".repeat(64), pubkey: ME, sig: "" }))),
    );
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    const first = anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    first.unmount();

    // A Session renewed draws it again: the signer is still asking about the same draft.
    anywhere();
    await open();
    expect(await screen.findByTestId("add-by-asking-publish")).toBeDisabled();
    sign();
    expect(await screen.findByTestId("add-by-asking-added")).toHaveTextContent("Added to GitHub accounts");
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("stops publishing the rest of a turn's drafts when its conversation is left", async () => {
    let sign = () => {};
    publish.mockImplementationOnce(
      (t: { tags: string[][] }) =>
        new Promise((resolve) => (sign = () => resolve({ ...t, id: "f".repeat(64), pubkey: ME, sig: "" }))),
    );
    state.replies = [drafts("octocat", "hubot"), says("Here they are.")];
    anywhere();
    const user = await ask("add octocat and hubot");
    await user.click(await screen.findByTestId("add-by-asking-publish-all"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));

    await user.click(screen.getByTestId("assistant-new-chat"));
    sign();
    await new Promise((r) => setTimeout(r, 30));
    // Nobody is looking at the second card: it isn't signed for them.
    expect(publish).toHaveBeenCalledTimes(1);
    await user.click(screen.getByTestId("assistant-chats"));
    expect(screen.getByTestId("assistant-chat")).toHaveTextContent("1 draft");
  });

  describe("on its own page", () => {
    /** The assistant's page, as the app's own (pages/AssistantPage) hands it somewhere to draw. */
    function ItsOwnPage() {
      const page = useAssistantPage();
      return <main data-testid="its-page" ref={page?.hold} />;
    }
    const onItsPage = () =>
      renderWithProviders(
        <AssistantProvider>
          <ItsOwnPage />
        </AssistantProvider>,
      );

    it("draws itself full size there, the conversations beside the one that's open, and is no drawer", async () => {
      state.replies = [drafts("octocat"), says("Here's octocat.")];
      onItsPage();
      const page = within(await screen.findByTestId("its-page"));
      const user = userEvent.setup();
      // It is the page: nothing to open, and nowhere bigger to take it.
      expect(screen.queryByTestId("add-by-asking-open")).toBeNull();
      expect(screen.queryByTestId("assistant-expand")).toBeNull();

      await say(user, "add octocat");
      await page.findByText("Here's octocat.");
      expect(page.getByTestId("draft-card")).toHaveTextContent("octocat");
      expect(page.getAllByTestId("assistant-chat-title").map((title) => title.textContent)).toEqual(["add octocat"]);
    });

    it("folds its side menu to a strip of icons and back, from one button that stays put, and is found as it was left", async () => {
      localStorage.removeItem("brainstorm_chats_folded");
      const first = onItsPage();
      const user = userEvent.setup();
      const menu = () => screen.findByTestId("assistant-side-menu");
      expect(await menu()).not.toHaveAttribute("data-folded");
      const fold = within(await menu()).getByRole("button", { name: "Hide chats" });

      await user.click(fold);
      expect(await menu()).toHaveAttribute("data-folded");
      // The same button, now the way back, with the keyboard still on it.
      expect(fold).toHaveAccessibleName("Show chats");
      expect(fold).toHaveAttribute("title", "Show chats");
      expect(fold).toHaveFocus();
      // Folded, what is left is named on a pointer's rest.
      expect(within(await menu()).getByRole("button", { name: "New chat" })).toHaveAttribute("title", "New chat");

      // Left and come back to, in this browser.
      first.unmount();
      onItsPage();
      await user.click(await screen.findByRole("button", { name: "Show chats" }));
      expect(await menu()).not.toHaveAttribute("data-folded");
    });

    it("has a new chat and the drafts that wait at the top of its side menu, over the chats", async () => {
      localStorage.removeItem("brainstorm_chats_folded");
      state.replies = [drafts("octocat"), says("Here's octocat.")];
      onItsPage();
      const menu = within(await screen.findByTestId("assistant-side-menu"));
      const user = userEvent.setup();
      expect(menu.queryByRole("button", { name: /Drafts/ })).toBeNull();
      await say(user, "add octocat");
      await screen.findByText("Here's octocat.");

      const waiting = await menu.findByRole("button", { name: "Drafts: 1 waiting" });
      await user.click(waiting);
      expect(waiting).toHaveAttribute("aria-pressed", "true");
      await user.click(menu.getByRole("button", { name: "New chat" }));
      expect(await screen.findByTestId("assistant-welcome")).toBeInTheDocument();
      expect(menu.getAllByTestId("assistant-chat-title").map((title) => title.textContent)).toEqual(["add octocat"]);
    });

    it("leaves the brand to the bar over it: its own name is for a screen reader", async () => {
      onItsPage();
      const page = within(await screen.findByTestId("its-page"));
      expect(page.getByRole("heading", { level: 1, name: "Brainstorm" })).toHaveClass("sr-only");
    });

    it("is the same conversation in the drawer, when the page is left", async () => {
      state.replies = [says("Which account do you mean?")];
      const first = onItsPage();
      const page = within(await screen.findByTestId("its-page"));
      const user = userEvent.setup();
      await say(user, "add someone");
      await page.findByText("Which account do you mean?");

      first.rerender(
        <AssistantProvider>
          <main>Some other page</main>
        </AssistantProvider>,
      );
      // Not sprung open for having been on its page.
      expect(screen.queryByTestId("assistant")).toBeNull();
      await user.click(await screen.findByTestId("add-by-asking-open"));
      expect(within(screen.getByTestId("assistant")).getByText("Which account do you mean?")).toBeInTheDocument();
      // And from there, the way to the page.
      expect(screen.getByTestId("assistant-expand")).toHaveAttribute("href", "/assistant");
    });

    it("offers no page to someone who has no assistant", async () => {
      state.admin = false;
      function Asks() {
        return <p data-testid="has-page">{useAssistantPage() ? "yes" : "no"}</p>;
      }
      renderWithProviders(
        <AssistantProvider>
          <Asks />
        </AssistantProvider>,
      );
      expect(screen.getByTestId("has-page")).toHaveTextContent("no");
    });
  });

  it("keeps the conversation and its drafts across a reload, and publishes a draft it kept", async () => {
    state.facts = { name: "The Octocat" };
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    const first = anywhere();
    await ask("add octocat");
    await screen.findByTestId("draft-card");
    first.unmount();

    anywhere();
    const user = await open();
    expect(screen.getByText("add octocat")).toBeInTheDocument();
    expect(screen.getByText("Here's octocat.")).toBeInTheDocument();
    expect(screen.getByTestId("draft-card")).toHaveTextContent("octocat");
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toEqual(
      expect.arrayContaining([
        ["z", COMMUNITY],
        ["github-username", "octocat"],
        ["description", "The Octocat"],
      ]),
    );
  });

  it("keeps what was added across a reload too, and forgets it all once the conversation is let go", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    const first = anywhere();
    const user = await ask("add octocat");
    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await screen.findByTestId("add-by-asking-added");
    first.unmount();

    const second = anywhere();
    const again = await open();
    expect(screen.getByTestId("add-by-asking-added")).toBeInTheDocument();
    // A new chat leaves it where it was. Let go, it is gone from this browser.
    await again.click(screen.getByTestId("assistant-new-chat"));
    expect(screen.queryByTestId("add-by-asking-added")).toBeNull();
    await again.click(screen.getByTestId("assistant-chats"));
    await again.click(screen.getByTestId("assistant-chat-delete"));
    await again.click(screen.getByTestId("assistant-chat-delete"));
    expect(screen.getByTestId("assistant-no-chats")).toBeInTheDocument();
    second.unmount();

    anywhere();
    await open();
    expect(screen.queryByText("Here's octocat.")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-added")).toBeNull();
  });

  it("keeps one account's conversation from another's", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    const first = anywhere();
    await ask("add octocat");
    await screen.findByTestId("draft-card");
    first.unmount();

    state.me = "2".repeat(64);
    anywhere();
    await open();
    expect(screen.queryByText("Here's octocat.")).toBeNull();
    expect(screen.queryByTestId("draft-card")).toBeNull();
  });

  it("says what it's doing while it works: thinking, looking on the list, asking whether the thing exists", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    let found: (items: unknown[]) => void = () => {};
    let exists: (is: boolean) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Here's octocat.")];
    state.items = new Promise<unknown[]>((resolve) => (found = resolve)) as never;
    state.exists = new Promise<boolean>((resolve) => (exists = resolve)) as never;
    anywhere();
    await ask("add octocat");

    const working = await screen.findByTestId("add-by-asking-working");
    expect(working).toHaveTextContent("Thinking…");
    answer(drafts("octocat"));
    await waitFor(() => expect(working).toHaveTextContent("Looking for octocat on the list…"));
    found([]);
    await waitFor(() => expect(working).toHaveTextContent("Asking GitHub about octocat…"));
    exists(true);
    await screen.findByText("Here's octocat.");
    expect(screen.queryByTestId("add-by-asking-working")).toBeNull();
  });

  it("keeps the newest of the conversation in sight, until the person takes hold of it", async () => {
    // A conversation taller than the drawer, as a browser would lay it out.
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Here's octocat.")];
    anywhere();
    const user = await ask("add octocat");

    const conversation = screen.getByTestId("add-by-asking");
    await waitFor(() => expect(conversation.scrollTop).toBe(900));
    // Scrolled back up to read; what comes of the request brings the end back into sight.
    conversation.scrollTop = 0;
    answer(drafts("octocat"));
    await screen.findByText("Here's octocat.");
    await waitFor(() => expect(conversation.scrollTop).toBe(900));

    // Pressing something in the conversation is taking hold of it: a draft's page opening
    // under the person's hand doesn't move what they're looking at.
    conversation.scrollTop = 100;
    await user.click(screen.getByTestId("add-by-asking-preview-toggle"));
    await screen.findByTestId("its-own-page");
    await new Promise((r) => setTimeout(r, 20));
    expect(conversation.scrollTop).toBe(100);
    tall.mockRestore();
  });

  it("keeps the newest in sight when the conversation's room shrinks, as it does over a phone's keyboard", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    // What a browser tells of an element's size changing: jsdom tells nothing.
    const watched = new Map<Element, () => void>();
    const real = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      constructor(private readonly told: () => void) {}
      observe(el: Element) {
        watched.set(el, this.told);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    await ask("add octocat");
    await screen.findByText("Here's octocat.");
    const conversation = screen.getByTestId("add-by-asking");
    await waitFor(() => expect(conversation.scrollTop).toBe(900));

    // The keyboard comes up as the message box is tapped: the room is shorter, and the end is out of sight.
    conversation.scrollTop = 300;
    watched.get(conversation)?.();
    expect(conversation.scrollTop).toBe(900);

    // Scrolled up to read something earlier: a keyboard coming up doesn't take them from it.
    fireEvent.wheel(conversation);
    conversation.scrollTop = 100;
    watched.get(conversation)?.();
    expect(conversation.scrollTop).toBe(100);
    globalThis.ResizeObserver = real;
    tall.mockRestore();
  });

  it("leaves the person where they scrolled to while a turn works through its steps", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    let answer: (reply: ModelReply) => void = () => {};
    let found: (items: unknown[]) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Here's octocat.")];
    state.items = new Promise<unknown[]>((resolve) => (found = resolve)) as never;
    anywhere();
    await ask("add octocat");
    const conversation = screen.getByTestId("add-by-asking");
    await waitFor(() => expect(conversation.scrollTop).toBe(900));

    // Scrolled up to read something earlier, by the wheel.
    fireEvent.wheel(conversation);
    conversation.scrollTop = 0;
    answer(drafts("octocat"));
    await waitFor(() =>
      expect(screen.getByTestId("add-by-asking-working")).toHaveTextContent("Looking for octocat on the list…"),
    );
    await new Promise((r) => setTimeout(r, 20));
    expect(conversation.scrollTop).toBe(0);
    found([]);
    await screen.findByText("Here's octocat.");
    tall.mockRestore();
  });

  it("leaves the person where they scrolled to when a card comes while the turn still works", async () => {
    const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
    let answer: (reply: ModelReply) => void = () => {};
    let last: (reply: ModelReply) => void = () => {};
    state.replies = [
      new Promise<ModelReply>((resolve) => (answer = resolve)),
      new Promise<ModelReply>((resolve) => (last = resolve)),
    ];
    anywhere();
    await ask("add octocat");
    const conversation = screen.getByTestId("add-by-asking");
    await waitFor(() => expect(conversation.scrollTop).toBe(900));

    fireEvent.wheel(conversation);
    conversation.scrollTop = 0;
    answer(drafts("octocat"));
    await screen.findByTestId("draft-card");
    await new Promise((r) => setTimeout(r, 20));
    expect(conversation.scrollTop).toBe(0);
    last(says("Here's octocat."));
    await screen.findByText("Here's octocat.");
    tall.mockRestore();
  });

  it("keeps the drafts a turn made when the model fails at its last word", async () => {
    state.replies = [
      drafts("octocat"),
      () => {
        throw new Error("The model didn't answer.");
      },
    ];
    anywhere();
    const user = await ask("add octocat");

    expect(await screen.findByTestId("add-by-asking-error")).toHaveTextContent("The model didn't answer.");
    expect(screen.getByTestId("draft-card")).toHaveTextContent("octocat");
    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
  });

  it("shows what a turn did on relays when the model fails after it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ name: "Example", supported_nips: [1, 42] }), { status: 200 })),
    );
    try {
      state.replies = [
        { text: null, toolCalls: [{ id: "r1", name: "relay_info", input: { relay: "wss://relay.example.com" } }] },
        () => {
          throw new Error("The model didn't answer.");
        },
      ];
      anywhere();
      const user = await ask("check relay.example.com");
      expect(await screen.findByTestId("add-by-asking-error")).toHaveTextContent("The model didn't answer.");
      expect(screen.getByTestId("assistant-relays")).toHaveTextContent("NIP-11 relay.example.com: read");
      void user;
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("offers to try again when the model fails, saying it once, and a way to the model and key", async () => {
    state.replies = [
      () => {
        throw new Error("Your AI provider refused that key.");
      },
      drafts("octocat"),
      says("Here's octocat."),
    ];
    anywhere();
    const user = await ask("add octocat");
    const error = await screen.findByTestId("add-by-asking-error");
    expect(error).toHaveTextContent("Your AI provider refused that key.");

    // The way to put a key or a model's name right is in the error itself.
    await user.click(within(error).getByTestId("assistant-error-change"));
    expect(screen.getByTestId("assistant-setup")).toBeInTheDocument();
    await user.click(screen.getByTestId("assistant-setup-done"));

    await user.click(screen.getByTestId("assistant-error-retry"));
    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-error")).toBeNull();
    // Said once, heard once: trying again is not saying it again.
    expect(screen.getAllByText("add octocat")).toHaveLength(1);
    const heard = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages;
    expect(heard.filter((m) => m.role === "user").map((m) => m.text)).toEqual(["add octocat"]);
  });

  it("tells the model what it never heard, when something else is said after it failed", async () => {
    state.replies = [
      () => {
        throw new Error("Your AI provider is busy.");
      },
      says("Which accounts do you mean?"),
    ];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByTestId("add-by-asking-error");

    // Not tried again: the person goes on, and what they said before still stands in the conversation.
    await say(user, "and hubot too");
    await screen.findByText("Which accounts do you mean?");
    expect(screen.getByText("add octocat")).toBeInTheDocument();
    const heard = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages
      .filter((m) => m.role === "user")
      .map((m) => m.text);
    expect(heard).toEqual(["add octocat\n\nand hubot too"]);
  });

  it("still tells the model what it never heard after a draft was published or the page loaded again in between", async () => {
    state.replies = [
      drafts("octocat"),
      says("Here's octocat."),
      () => {
        throw new Error("Your AI provider is busy.");
      },
      says("Which accounts do you mean?"),
      () => {
        throw new Error("Your AI provider is busy.");
      },
      says("Done."),
    ];
    const heardLast = () =>
      (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages
        .filter((m) => m.role === "user")
        .map((m) => m.text);
    const first = anywhere();
    const user = await ask("add octocat");
    await screen.findByText("Here's octocat.");
    await say(user, "add hubot");
    await screen.findByTestId("add-by-asking-error");

    // Publishing the earlier draft puts the error away. What was said is still unheard.
    await user.click(screen.getByTestId("add-by-asking-publish"));
    await screen.findByTestId("add-by-asking-added");
    await say(user, "and monalisa too");
    await screen.findByText("Which accounts do you mean?");
    expect(heardLast()).toEqual(["add octocat", "add hubot\n\nand monalisa too"]);

    // Heard now, it isn't said to the model again; a failure before a reload still is.
    await say(user, "add dependabot");
    await screen.findByTestId("add-by-asking-error");
    first.unmount();
    anywhere();
    // The key is kept for the tab in a development build: nothing to set up again.
    const again = await open();
    await say(again, "please");
    await screen.findByText("Done.");
    expect(heardLast().slice(-1)).toEqual(["add dependabot\n\nplease"]);
  });

  it("drops a turn whose conversation was started over while it worked", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Hello.")];
    anywhere();
    const user = await ask("add someone secret");
    await screen.findByTestId("add-by-asking-working");

    await user.click(screen.getByTestId("assistant-new-chat"));
    answer(says("Which account do you mean?"));
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText("Which account do you mean?")).toBeNull();
    expect(screen.queryByText("add someone secret")).toBeNull();

    // And the new conversation starts from nothing: the old one isn't said to the model again.
    await say(user, "hello");
    await screen.findByText("Hello.");
    const heard = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages;
    expect(heard.map((m) => m.text)).toEqual(["hello"]);
  });

  it("keeps a turn that finishes after its conversation left the screen", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Here's octocat.")];
    const first = onListPage();
    await userEvent.setup().click(await screen.findByTestId("add-by-asking-here"));
    const user = userEvent.setup();
    await say(user, "add octocat");
    await screen.findByTestId("add-by-asking-working");

    // Off to another page while the model is still thinking.
    first.unmount();
    answer(drafts("octocat"));
    await waitFor(() => expect(state.asked).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 30));

    onListPage();
    await userEvent.setup().click(await screen.findByTestId("add-by-asking-here"));
    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(await screen.findByTestId("draft-card")).toHaveTextContent("octocat");
  });

  it("tells the model of a hand edit with the next thing said that gets through, not only the next thing said", async () => {
    state.replies = [
      drafts("octocat"),
      says("Drafted."),
      () => Promise.reject(new Error("The provider is down.")),
      says("Noted."),
    ];
    anywhere();
    const user = await ask("add octocat");
    await screen.findByTestId("draft-card");
    await user.click(screen.getByTestId("add-by-asking-edit"));
    await user.type(screen.getByTestId("add-by-asking-field-description"), "GitHub's mascot");

    await say(user, "anything else?");
    await screen.findByTestId("add-by-asking-error");
    await say(user, "anything else?");
    await screen.findByText("Noted.");
    const last = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
    expect(last.text).toContain("GitHub's mascot");
  });

  it("waits for the list's definitions before it judges a draft it kept", async () => {
    state.replies = [drafts({ "github-username": "octocat", description: "GitHub's mascot" }), says("Drafted.")];
    const first = anywhere();
    await ask("add octocat");
    await screen.findByTestId("draft-card");
    first.unmount();

    // A reload: the community list is in hand, the reader's own copy of it not yet.
    const settledDefs = state.defs as { definitions: unknown[] };
    state.defs = { governing: "community", settled: false, definitions: [settledDefs.definitions[0]] };
    const again = anywhere();
    await open();
    await screen.findByText("Drafted.");
    // Not "the list doesn't declare description": that isn't known yet.
    expect(screen.queryByTestId("add-by-asking-problems")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();

    state.defs = settledDefs;
    again.rerender(
      <AssistantProvider>
        <main>Some page</main>
      </AssistantProvider>,
    );
    expect(await screen.findByTestId("add-by-asking-publish")).toBeEnabled();
    expect(screen.queryByTestId("add-by-asking-problems")).toBeNull();
  });

  it("stands a draft in for an item under one id for as long as its card is shown", async () => {
    state.replies = [drafts("octocat", "hubot"), says("Both drafted.")];
    anywhere();
    const user = await ask("add octocat and hubot");
    const [first, second] = await screen.findAllByTestId("add-by-asking-draft");
    await user.click(within(first).getByTestId("add-by-asking-preview-toggle"));
    const id = (await within(first).findByTestId("its-own-page")).getAttribute("data-id");
    expect(id).toMatch(/^[0-9a-f]{64}$/);

    // A change to another draft doesn't make this one a new item to ask the relays about.
    await user.click(within(second).getByTestId("add-by-asking-edit"));
    await user.type(within(second).getByTestId("add-by-asking-field-description"), "A robot");
    expect(within(first).getByTestId("its-own-page")).toHaveAttribute("data-id", id);
  });

  it("shows a turn's answer in the conversation as it is on screen now, though it was sent from an earlier showing of it", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Here's octocat.")];
    const first = anywhere();
    await ask("add octocat");
    await screen.findByTestId("add-by-asking-working");

    // Away and back before the model has answered: the same conversation, shown anew.
    first.unmount();
    anywhere();
    await open();
    await screen.findByText("add octocat");
    answer(drafts("octocat"));

    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(await screen.findByTestId("draft-card")).toHaveTextContent("octocat");
    // And the next thing said builds on it: the answer wasn't written over.
    state.replies = [says("You're welcome.")];
    await say(userEvent.setup(), "thanks");
    await screen.findByText("You're welcome.");
    const heard = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages;
    expect(heard.filter((m) => m.role === "user").map((m) => m.text)).toEqual(["add octocat", "thanks"]);
  });

  it("follows the conversation when another tab changes it, and never writes its own older copy over that", async () => {
    state.replies = [drafts("octocat"), says("Here's octocat.")];
    anywhere();
    await ask("add octocat");
    await screen.findByTestId("add-by-asking-publish");

    // The same conversation, open in another tab, where the draft was just published.
    const row = Object.keys(localStorage).find((k) => /^brainstorm_assistant_chat:.*:chat:/.test(k))!;
    const kept = JSON.parse(localStorage.getItem(row)!) as {
      drafts: { key: string }[];
      added: Record<string, unknown>;
    };
    const published = JSON.stringify({ ...kept, drafts: [], added: { [kept.drafts[0].key]: listedItem("octocat") } });
    localStorage.setItem(row, published);
    window.dispatchEvent(new StorageEvent("storage", { key: row, newValue: published, storageArea: localStorage }));

    // This tab shows it published too: no draft left to publish a second time.
    expect(await screen.findByTestId("add-by-asking-added")).toHaveTextContent("Added to GitHub accounts");
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    expect(JSON.parse(localStorage.getItem(row)!)).toMatchObject({
      drafts: [],
      added: { [kept.drafts[0].key]: {} },
    });
  });

  it("writes nothing back for an account that signed out while a turn worked", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve)), says("Here's octocat.")];
    const first = anywhere();
    await ask("add octocat");
    await screen.findByTestId("add-by-asking-working");
    const rows = () => Object.keys(localStorage).filter((k) => k.startsWith("brainstorm_assistant_chat"));
    // The conversation, and the row that lists it among the Account's.
    expect(rows()).toHaveLength(2);

    // Signed out: the drawer is gone and what was kept for the account with it.
    first.unmount();
    rows().forEach((row) => localStorage.removeItem(row));
    answer(drafts("octocat"));
    await waitFor(() => expect(state.asked).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 30));
    expect(rows()).toEqual([]);
  });

  it("doesn't hand the next account the words the last one was about to say", async () => {
    function ElsewhereInTheApp() {
      const assistant = useAssistant();
      return (
        <button type="button" onClick={() => assistant?.open("Add the sovereign individual")}>
          Add it
        </button>
      );
    }
    const app = () => (
      <AssistantProvider>
        <ElsewhereInTheApp />
      </AssistantProvider>
    );
    const first = renderWithProviders(app());
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add it" }));
    expect(await screen.findByTestId("add-by-asking-input")).toHaveValue("Add the sovereign individual");

    state.me = "2".repeat(64);
    first.rerender(app());
    await waitFor(() => expect(screen.getByTestId("add-by-asking-input")).toHaveValue(""));
  });
});

const PLACES = `39998:${CURATOR}:food-and-drink-places`;
const placesList: HeaderEvent = {
  id: "d".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "food-and-drink-places"],
    ["names", "Food and Drink Place", "Food and Drink Places"],
    ["required", "name"],
    ["required", "category"],
    ["recommended", "address"],
    ["recommended", "locality"],
    ["recommended", "cuisine"],
    ["recommended", "osm-id"],
    ["recommended", "g"],
    ["optional", "description"],
    ["optional", "country"],
    ["optional", "region"],
    ["optional", "postal-code"],
    ["optional", "lat"],
    ["optional", "lon"],
    ["optional", "phone"],
    ["optional", "accepts-bitcoin"],
    ["optional", "website"],
    ["field-type", "website", "url"],
    ["optional", "opening-hours"],
    ["optional", "image"],
    ["field-type", "image", "url"],
    ["optional", "source"],
    ["optional", "license"],
    ["display", "title", "name"],
    ["display", "location", "g"],
    ["b", PLACES, "pointer"],
  ],
};

describe("the Brainstorm Assistant, adding a place", () => {
  /** A restaurant as the map has it (services/osm). */
  const coque = {
    osmId: "node:13730112185",
    name: "Coque",
    category: "restaurant",
    address: "El Pregón",
    locality: "San Salvador de Jujuy",
    region: null,
    postalCode: null,
    country: "AR",
    lat: "-24.172492",
    lon: "-65.3713545",
    cuisine: "argentinian",
    website: null,
    phone: "+54 388 609 4025",
    hours: null,
    bitcoin: "both",
    image: null,
  };
  const elsewhere = { ...coque, osmId: "node:2", locality: "Salta", lat: "-24.78", lon: "-65.41" };

  beforeEach(() => {
    state.header = placesList;
    state.defs = {
      governing: "community",
      settled: true,
      definitions: [
        { source: "community", resolved: resolveConcept({ community: placesList, communityCoordinate: PLACES })! },
      ],
    };
  });

  it("finds the place on the map and drafts it as the map has it, with what the person said of it", async () => {
    state.onTheMap = [coque];
    state.replies = [
      drafts({ name: "coque", locality: "jujuy", description: "Best sorrentinos" }),
      says("Here's Coque."),
    ];
    onListPage(placesList);
    const user = await ask("add coque in jujuy, best sorrentinos");

    expect(await screen.findByTestId("place-draft-name")).toHaveTextContent("Coque");
    // Looked for on the list by the map's id for it, at the address the list's items sit at.
    expect(state.soughtAt).toEqual([{ headers: [PLACES], ds: ["osm-node-13730112185"] }]);

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const tags = publish.mock.calls[0][0].tags as string[][];
    expect(tags).toEqual(
      expect.arrayContaining([
        // At the address the list's own items sit at: whoever asks for this place again finds this one.
        ["d", "osm-node-13730112185"],
        ["z", PLACES],
        ["name", "Coque"],
        ["category", "restaurant"],
        ["address", "El Pregón"],
        ["locality", "San Salvador de Jujuy"],
        ["cuisine", "argentinian"],
        ["osm-id", "node:13730112185"],
        ["description", "Best sorrentinos"],
        ["country", "AR"],
        ["lat", "-24.172492"],
        ["lon", "-65.3713545"],
        ["phone", "+54 388 609 4025"],
        ["accepts-bitcoin", "both"],
        // The map's record, under the map's licence.
        ["source", "openstreetmap"],
        ["license", "ODbL-1.0"],
      ]),
    );
    // Where it is, to the spot and in the wider cells a map asks by.
    expect(tags.filter((t) => t[0] === "g").map((t) => t[1])).toEqual(["6e9w2rw11", "6e9w2r", "6e9w2", "6e9w"]);
    // Named by what people call it, never by the map's id.
    const added = await screen.findByTestId("add-by-asking-added");
    expect(added).toHaveTextContent("Added to Food and Drink Places");
    expect(added).toHaveTextContent("Coque");
  });

  it("drafts the place a link to OpenStreetMap points at, and keeps the link out of what is published", async () => {
    state.onTheMap = [elsewhere, coque];
    state.replies = [
      drafts({ name: "https://www.openstreetmap.org/node/13730112185#map=19/-24.17/-65.37" }),
      says("Here's Coque."),
    ];
    // Every line the wait shows, as it shows it.
    const seen: string[] = [];
    const watch = new MutationObserver(() => {
      const line = screen.queryByTestId("add-by-asking-working")?.textContent;
      if (line && seen.at(-1) !== line) seen.push(line);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    onListPage(placesList);
    const user = await ask("add https://www.openstreetmap.org/node/13730112185#map=19/-24.17/-65.37");

    // While it's looked up, the wait doesn't read the link out.
    await waitFor(() => expect(seen).toContain("Asking OpenStreetMap about it…"));
    expect(seen.some((line) => line.includes("openstreetmap.org"))).toBe(false);
    // The one the link names, with no asking which of the two called Coque.
    expect(await screen.findByTestId("place-draft-name")).toHaveTextContent("Coque");
    expect(screen.queryByTestId("assistant-choice")).toBeNull();
    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const tags = publish.mock.calls[0][0].tags as string[][];
    expect(tags).toEqual(
      expect.arrayContaining([
        ["d", "osm-node-13730112185"],
        ["name", "Coque"],
        ["locality", "San Salvador de Jujuy"],
      ]),
    );
    expect(tags.flat().some((value) => value.includes("openstreetmap.org/node"))).toBe(false);
    watch.disconnect();
  });

  it("shows a drafted place as a place: where it is, what it is, when it's open and how to reach it", async () => {
    state.onTheMap = [{ ...coque, hours: "Mo-Su 12:00-23:00", website: "https://www.coque.example/menu" }];
    state.replies = [drafts({ name: "coque", description: "Best sorrentinos" }), says("Here's Coque.")];
    onListPage(placesList);
    await ask("add coque, best sorrentinos");

    const card = within(await screen.findByTestId("place-draft"));
    expect(card.getByTestId("place-draft-name")).toHaveTextContent("Coque");
    expect(card.getByTestId("place-draft-kind")).toHaveTextContent("Restaurant · Argentinian");
    // On the map, at the spot the map has for it.
    expect(card.getByTestId("place-map")).toHaveTextContent("-24.172492,-65.3713545");
    expect(card.getByText("Best sorrentinos")).toBeInTheDocument();
    expect(card.getByTestId("place-address")).toHaveTextContent("El Pregón");
    expect(card.getByTestId("place-address")).toHaveTextContent("San Salvador de Jujuy");
    expect(card.getByTestId("place-phone")).toHaveTextContent("+54 388 609 4025");
    // Its website by its host, and a link out: the person can look before they publish.
    expect(within(card.getByTestId("place-website")).getByRole("link")).toHaveAttribute(
      "href",
      "https://www.coque.example/menu",
    );
    expect(card.getByTestId("place-website")).toHaveTextContent("coque.example");
    expect(card.getByTestId("place-bitcoin")).toHaveTextContent("Accepts Bitcoin · Lightning and on-chain");
    // Open or closed now, and the whole week.
    expect(card.getByTestId("place-open-status")).toHaveTextContent(/Open now|Closed/);
    expect(card.getAllByRole("row")).toHaveLength(7);
    expect(card.getByTestId("place-draft-attribution")).toHaveTextContent("© OpenStreetMap contributors");
    // The card says what the item carries: no line of field names beside it.
    expect(screen.queryByTestId("add-by-asking-carries")).toBeNull();
  });

  it("lets a place's own words be changed by hand, and leaves what the map says of it to the map", async () => {
    state.onTheMap = [coque];
    state.replies = [drafts({ name: "coque" }), says("Here's Coque.")];
    onListPage(placesList);
    const user = await ask("add coque");
    await screen.findByTestId("place-draft");

    await user.click(screen.getByTestId("add-by-asking-edit"));
    // What a person knows of a place and the map may not: said in the order they'd think of it.
    const fields = within(screen.getByTestId("add-by-asking-field"))
      .getAllByRole("textbox")
      .map((input) => input.getAttribute("data-testid"));
    expect(fields).toEqual([
      "add-by-asking-field-description",
      "add-by-asking-field-website",
      "add-by-asking-field-phone",
      "add-by-asking-field-opening-hours",
      "add-by-asking-field-image",
    ]);
    // Where it is and what it's called is the map's to say, and the panel says so.
    expect(screen.getByTestId("add-by-asking-from-lookup")).toHaveTextContent("OpenStreetMap");

    await user.type(screen.getByTestId("add-by-asking-field-description"), "Best sorrentinos in town");
    await user.type(screen.getByTestId("add-by-asking-field-website"), "https://coque.example/");
    // The card is the draft: it shows the change as it's typed.
    expect(within(screen.getByTestId("place-draft")).getByText("Best sorrentinos in town")).toBeInTheDocument();
    expect(screen.getByTestId("place-website")).toHaveTextContent("coque.example");

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toEqual(
      expect.arrayContaining([
        ["description", "Best sorrentinos in town"],
        ["website", "https://coque.example/"],
        // Untouched by the edit: still the map's.
        ["osm-id", "node:13730112185"],
        ["lat", "-24.172492"],
      ]),
    );
  });

  it("names under the card what the item carries that the card doesn't draw, so nothing is signed unseen", async () => {
    const withMenu: HeaderEvent = {
      ...placesList,
      tags: [...placesList.tags, ["optional", "menu"], ["optional", "price-range"]],
    };
    state.header = withMenu;
    state.defs = {
      governing: "community",
      settled: true,
      definitions: [
        { source: "community", resolved: resolveConcept({ community: withMenu, communityCoordinate: PLACES })! },
      ],
    };
    state.onTheMap = [coque];
    state.replies = [
      drafts({ name: "coque", menu: "https://coque.example/menu.pdf", "price-range": "2" }),
      says("Here's Coque."),
    ];
    onListPage(withMenu);
    await ask("add coque");
    await screen.findByTestId("place-draft");

    expect(screen.getByTestId("add-by-asking-carries")).toHaveTextContent(
      "Also on the item: menu: https://coque.example/menu.pdf · price-range: 2",
    );
  });

  it("asks a place's website for its picture once it's been typed, not at each letter, and never the site itself", async () => {
    state.onTheMap = [coque];
    state.replies = [drafts({ name: "coque" }), says("Here's Coque.")];
    onListPage(placesList);
    const user = await ask("add coque");
    await screen.findByTestId("place-draft");
    await user.click(screen.getByTestId("add-by-asking-edit"));
    await user.type(screen.getByTestId("add-by-asking-field-website"), "https://cafe-roma.com/");

    await waitFor(() => expect(state.siteAsked).toContain("https://cafe-roma.com/"), { timeout: 3000 });
    // "https://cafe-roma.co" is somebody else's site.
    expect(state.siteAsked).toEqual(["https://cafe-roma.com/"]);
    // Nothing on the card is fetched from the place's own site: its picture comes through our origin.
    expect(within(screen.getByTestId("place-website")).queryByRole("img")).toBeNull();
    expect(screen.getByTestId("place-draft").querySelector('img[src*="cafe-roma"]')).toBeNull();
  });

  it("shows a place as any item's card when the reader's copy of the list doesn't name places", async () => {
    // Their copy calls a place by its title, not its name: the place card has nothing to draw.
    const copy: HeaderEvent = {
      ...placesList,
      id: "e".repeat(64),
      pubkey: HOUSE,
      tags: [
        ["d", "food-and-drink-places"],
        ["names", "Food and Drink Place", "Food and Drink Places"],
        ["required", "title"],
        ["b", PLACES, "pointer"],
      ],
    };
    state.defs = {
      governing: "house",
      settled: true,
      definitions: [
        { source: "community", resolved: resolveConcept({ community: placesList, communityCoordinate: PLACES })! },
        {
          source: "house",
          resolved: resolveConcept({ community: placesList, communityCoordinate: PLACES, house: copy })!,
        },
      ],
    };
    state.onTheMap = [coque];
    state.replies = [drafts({ name: "coque", title: "Coque" }), says("Here's Coque.")];
    onListPage(placesList);
    await ask("add coque");

    expect(await screen.findByTestId("draft-card")).toBeInTheDocument();
    expect(screen.queryByTestId("place-draft")).toBeNull();
  });

  it("points at the place when the list has it already, whoever added it", async () => {
    state.onTheMap = [coque];
    state.itemsAt = [
      {
        id: "a".repeat(64),
        pubkey: CURATOR,
        kind: 39999,
        created_at: 1,
        content: "",
        tags: [
          ["d", "osm-node-13730112185"],
          ["z", PLACES],
          ["name", "Coque"],
          ["osm-id", "node:13730112185"],
        ],
      },
    ];
    state.replies = [drafts({ name: "coque", locality: "jujuy" }), says("It's on the list already.")];
    onListPage(placesList);
    await ask("add coque in jujuy");

    expect(within(await screen.findByTestId("add-by-asking-listed")).getByRole("link")).toHaveTextContent("Coque");
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
  });

  it("asks which place when the map has more than one, and drafts none until it's told", async () => {
    state.onTheMap = [coque, elsewhere];
    state.replies = [
      drafts({ name: "coque" }),
      says("There are two: one in San Salvador de Jujuy, one in Salta. Which?"),
    ];
    onListPage(placesList);
    await ask("add coque");

    await screen.findByText(/There are two/);
    expect(screen.queryByTestId("place-draft")).toBeNull();
    // Which one is a tap, not a sentence to type: each choice says enough to tell it from the others.
    const choices = screen.getAllByTestId("assistant-choice");
    expect(choices.map((c) => c.textContent)).toEqual([
      "1Coque · El Pregón · San Salvador de Jujuy",
      "2Coque · El Pregón · Salta",
    ]);
    // What is asked comes first, and what it could be under it.
    expect(
      screen.getByText(/There are two/).compareDocumentPosition(choices[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The model was handed the choices, each with the id that says which.
    const told = (
      state.asked[1] as { messages: { role: string; output?: { status: string; choices: unknown[] } }[] }
    ).messages.at(-1)!;
    expect(told.output).toMatchObject({
      status: "several",
      choices: [
        { name: "Coque", locality: "San Salvador de Jujuy", "osm-id": "node:13730112185" },
        { name: "Coque", locality: "Salta", "osm-id": "node:2" },
      ],
    });
  });

  it("drafts the one that's tapped, and puts the choices away", async () => {
    state.onTheMap = [coque, elsewhere];
    state.replies = [
      drafts({ name: "coque" }),
      says("There are two. Which?"),
      drafts({ name: "Coque", "osm-id": "node:2" }),
      says("Drafted the one in Salta."),
    ];
    onListPage(placesList);
    const user = await ask("add coque");
    await screen.findByText("There are two. Which?");

    await user.click(screen.getAllByTestId("assistant-choice")[1]);
    // Said as a person would say it; which one exactly is told to the model beside it.
    expect(await screen.findByText("Coque · El Pregón · Salta")).toBeInTheDocument();
    // The text shows as soon as it's sent; the model is asked a moment later.
    await waitFor(() => expect(state.asked[2]).toBeDefined());
    const heard = (state.asked[2] as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
    expect(heard.text).toContain("node:2");
    expect(await screen.findByTestId("place-draft-name")).toHaveTextContent("Coque");
    expect(screen.getByTestId("place-map")).toHaveTextContent("-24.78,-65.41");
    expect(screen.queryByTestId("assistant-choice")).toBeNull();
  });

  it("drafts nothing when the map has no such place, or can't be asked, and says which", async () => {
    state.onTheMap = [];
    state.replies = [drafts({ name: "nowhere cafe" }), says("I couldn't find it.")];
    const first = onListPage(placesList);
    await ask("add nowhere cafe");
    // Two model turns and a map lookup: more than findBy's one second on a loaded runner.
    await screen.findByText("I couldn't find it.", undefined, { timeout: 5000 });
    expect(screen.queryByTestId("draft-card")).toBeNull();
    const none = (state.asked[1] as { messages: { output?: { status: string; why: string } }[] }).messages.at(-1)!;
    expect(none.output).toMatchObject({ status: "not-found", why: expect.stringContaining("no food or drink place") });
    first.unmount();

    state.onTheMap = null;
    state.asked = [];
    state.replies = [drafts({ name: "coque" }), says("The map isn't answering.")];
    onListPage(placesList);
    await say(await open(), "add coque");
    await screen.findByText("The map isn't answering.", undefined, { timeout: 5000 });
    const down = (state.asked[1] as { messages: { output?: { status: string; why: string } }[] }).messages.at(-1)!;
    expect(down.output).toMatchObject({ status: "not-found", why: expect.stringContaining("couldn't be reached") });
  });
  describe("when the map doesn't have the place", () => {
    /** A restaurant as someone who knows it would say it, read from its own website. */
    const osaka = {
      name: "Osaka Mansun",
      category: "restaurant",
      cuisine: "sushi",
      address: "13492 Research Blvd #160",
      locality: "Austin",
      region: "Texas",
      "postal-code": "78750",
      website: "https://www.osakamansun.com/",
      phone: "+1 512-918-8012",
      "opening-hours": "Mo-Fr 11:00-14:00,16:00-21:00; Sa 12:00-21:00",
    };
    /** Where the map puts that address: on the street, which it knows, not at the door, which it doesn't. */
    const onTheStreet = {
      lat: "30.4458901",
      lon: "-97.7895183",
      exact: false,
      locality: "Austin",
      region: "Texas",
      postalCode: "78729",
      country: "US",
    };

    it("drafts it from what the person says of it, with its pin from the street address, and says how it was made", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      state.replies = [drafts(osaka), says("Drafted from what you told me.")];
      onListPage(placesList);
      const user = await ask("add osaka mansun, 13492 Research Blvd #160, Austin");

      const card = within(await screen.findByTestId("place-draft"));
      expect(card.getByTestId("place-draft-name")).toHaveTextContent("Osaka Mansun");
      expect(card.getByTestId("place-map")).toHaveTextContent("30.4458901,-97.7895183");
      expect(state.located).toEqual(["13492 Research Blvd #160, Austin, Texas 78750"]);
      // Not the map's record, and the card doesn't say it is.
      expect(card.getByTestId("place-draft-attribution")).toHaveTextContent("isn't on OpenStreetMap");
      expect(card.getByTestId("place-draft-attribution")).not.toHaveTextContent("©");
      expect(screen.getByTestId("add-by-asking-note")).toHaveTextContent("the pin only marks the street");

      await user.click(screen.getByTestId("add-by-asking-publish"));
      await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
      const tags = publish.mock.calls[0][0].tags as string[][];
      expect(tags).toEqual(
        expect.arrayContaining([
          ["z", PLACES],
          ["name", "Osaka Mansun"],
          ["category", "restaurant"],
          ["cuisine", "sushi"],
          ["address", "13492 Research Blvd #160"],
          ["locality", "Austin"],
          ["region", "Texas"],
          // The person's word stands over the map's for the street it found.
          ["postal-code", "78750"],
          // What they didn't say, the map filled.
          ["country", "US"],
          ["lat", "30.4458901"],
          ["lon", "-97.7895183"],
          ["website", "https://www.osakamansun.com/"],
          ["phone", "+1 512-918-8012"],
          ["opening-hours", "Mo-Fr 11:00-14:00,16:00-21:00; Sa 12:00-21:00"],
          ["source", "website"],
        ]),
      );
      expect(tags.filter((t) => t[0] === "g")).toHaveLength(4);
      // No map id to claim, no licence of the map's, and an address of its own.
      expect(tags.some((t) => t[0] === "osm-id" || t[0] === "license")).toBe(false);
      expect(tags.find((t) => t[0] === "d")?.[1]).toMatch(/^osaka-mansun-[0-9a-f]{8}$/);
    });

    it("puts the draft right, and makes no second one, when the town it was said to be in is said again", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      state.replies = [
        drafts({ ...osaka, locality: "Round Rock" }),
        says("Drafted from what you told me."),
        drafts(osaka),
        says("Austin it is."),
      ];
      onListPage(placesList);
      const user = await ask("add osaka mansun, 13492 Research Blvd #160, Round Rock");
      await screen.findByText("Drafted from what you told me.");
      await say(user, "sorry, that's in Austin");
      await screen.findByText("Austin it is.");

      // One draft waits, not the place twice over.
      expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");
      expect(await screen.findAllByTestId("place-draft")).toHaveLength(1);
      await user.click(screen.getByTestId("add-by-asking-publish"));
      await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
      expect(publish.mock.calls[0][0].tags).toEqual(expect.arrayContaining([["locality", "Austin"]]));
    });

    it("keeps two of one name at one street number as two, where they were asked for together in two towns", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      // Side by side in the one reply, neither is the other put right.
      state.replies = [drafts({ ...osaka, locality: "Round Rock" }, osaka), says("Both drafted.")];
      onListPage(placesList);
      await ask("add osaka mansun at 13492 Research Blvd #160, the one in Round Rock and the one in Austin");
      await screen.findByText("Both drafted.");

      expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("2");
      expect(await screen.findAllByTestId("place-draft")).toHaveLength(2);
    });

    it("tells the model nothing of a change made by hand to a draft that has since been put right", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      let answer: (reply: ModelReply) => void = () => {};
      state.replies = [
        drafts({ ...osaka, locality: "Round Rock" }),
        says("Drafted from what you told me."),
        new Promise<ModelReply>((resolve) => (answer = resolve)),
        says("Austin it is."),
        says("Noted."),
      ];
      onListPage(placesList);
      const user = await ask("add osaka mansun, 13492 Research Blvd #160, Round Rock");
      await screen.findByText("Drafted from what you told me.");
      await say(user, "sorry, that's in Austin");
      await screen.findByTestId("add-by-asking-working");

      // Changed by hand while the model works on putting it right: the draft it was changed on goes.
      await user.click(await screen.findByTestId("add-by-asking-edit"));
      const cuisine = screen.getByTestId("add-by-asking-field-cuisine");
      await user.clear(cuisine);
      await user.type(cuisine, "ramen");
      answer(drafts(osaka));
      await screen.findByText("Austin it is.");
      expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");

      await say(user, "thanks");
      await screen.findByText("Noted.");
      const last = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
      // No word of the change, only what they said and the list they said it over.
      expect(last.text).toMatch(/^thanks\n\n\[On their screen as they said this: [^\n]*\]$/);
    });

    it("asks for what it needs to draft one: its street address and town, and a kind of place the list is for", async () => {
      state.onTheMap = [];
      state.replies = [
        drafts({ name: "Osaka Mansun", locality: "Austin" }),
        drafts({ name: "First Bank", category: "bank", address: "1 Main St", locality: "Austin" }),
        says("I need a little more."),
      ];
      onListPage(placesList);
      await ask("add osaka mansun in austin, and the bank on main");
      await screen.findByText("I need a little more.");

      expect(screen.queryByTestId("place-draft")).toBeNull();
      const told = // The third time the model is asked, it has heard back about both.
        (
          state.asked[2] as { messages: { role: string; name?: string; output?: { status: string; why: string } }[] }
        ).messages
          .filter((m) => m.role === "tool" && m.name === "draft_item")
          .map((m) => m.output!);
      expect(told[0]).toMatchObject({ status: "not-found", why: expect.stringContaining("street address and town") });
      expect(told[1]).toMatchObject({
        status: "not-found",
        why: expect.stringContaining("kind of food or drink place"),
      });
      // Nothing was placed on the map for either.
      expect(state.located).toEqual([]);
    });

    it("says so when the map can't place the address either", async () => {
      state.onTheMap = [];
      state.spot = [];
      state.replies = [drafts(osaka), says("I couldn't place it.")];
      onListPage(placesList);
      await ask("add osaka mansun");
      await screen.findByText("I couldn't place it.");
      expect(screen.queryByTestId("place-draft")).toBeNull();
      const told = (state.asked[1] as { messages: { output?: { status: string; why: string } }[] }).messages.at(-1)!;
      expect(told.output).toMatchObject({ status: "not-found", why: expect.stringContaining("couldn't place") });
    });

    it("points at one already on the list: the same website, or the same name, where it stands", async () => {
      const listedAs = (id: string, tags: string[][]) => ({
        id: id.repeat(64),
        pubkey: ME,
        kind: 39999,
        created_at: 1,
        content: "",
        tags: [["d", `x-${id}`], ["z", PLACES], ...tags],
      });
      // The same street cell as where the map puts the address (its geohash is 9v6mnwxb5).
      const bySite = listedAs("a", [
        ["name", "Osaka Mansun Japanese Restaurant"],
        ["website", "https://osakamansun.com/menu"],
        ["g", "9v6mnw"],
      ]);
      const namesake = listedAs("b", [
        ["name", "Osaka Mansun"],
        ["g", "9q8yyk"],
      ]);
      state.onTheMap = [];
      state.spot = [onTheStreet];
      state.itemsNamed = [namesake, bySite];
      state.replies = [drafts(osaka), says("It's on the list already.")];
      onListPage(placesList);
      await ask("add osaka mansun");

      const links = within(await screen.findByTestId("add-by-asking-listed")).getAllByRole("link");
      expect(links.map((l) => l.textContent)).toEqual(["Osaka Mansun Japanese Restaurant"]);
      expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    });

    it("lets everything the person said of it be changed by hand, but where it is: that is asked for again", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      state.replies = [drafts(osaka), says("Drafted.")];
      onListPage(placesList);
      const user = await ask("add osaka mansun");
      await screen.findByTestId("place-draft");

      await user.click(screen.getByTestId("add-by-asking-edit"));
      const fields = within(screen.getByTestId("add-by-asking-field"))
        .getAllByRole("textbox")
        .map((input) => input.getAttribute("data-testid")!.replace("add-by-asking-field-", ""));
      expect(fields).toEqual([
        "name",
        "category",
        "cuisine",
        "description",
        "website",
        "phone",
        "opening-hours",
        "image",
      ]);
      expect(screen.getByTestId("add-by-asking-from-lookup")).toHaveTextContent("tell me the right address");
    });

    /** The drafts the model is told were changed by hand, as the last thing said to it carries them. */
    const toldOfChanges = () => {
      const last = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
      const told = /changed these drafts by hand: (.*)\. Keep their changes/.exec(last.text ?? "");
      return told ? (JSON.parse(told[1]) as Record<string, string>[]) : null;
    };

    it("tells the model of a renamed draft once, as it now stands, not once for each letter typed", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      state.replies = [drafts(osaka), says("Drafted."), says("Noted.")];
      onListPage(placesList);
      const user = await ask("add osaka mansun");
      await screen.findByTestId("place-draft");

      await user.click(screen.getByTestId("add-by-asking-edit"));
      await user.type(screen.getByTestId("add-by-asking-field-name"), " Sushi");
      await say(user, "thanks");
      await screen.findByText("Noted.");
      expect(toldOfChanges()).toEqual([expect.objectContaining({ name: "Osaka Mansun Sushi" })]);
    });

    it("says nothing to the model of a change to a draft that was then thrown away", async () => {
      state.onTheMap = [];
      state.spot = [onTheStreet];
      state.replies = [drafts(osaka), says("Drafted."), says("Noted.")];
      onListPage(placesList);
      const user = await ask("add osaka mansun");
      await screen.findByTestId("place-draft");

      await user.click(screen.getByTestId("add-by-asking-edit"));
      await user.type(screen.getByTestId("add-by-asking-field-description"), "Sushi, by the highway");
      await user.click(screen.getByTestId("add-by-asking-discard"));
      await say(user, "thanks");
      await screen.findByText("Noted.");
      expect(toldOfChanges()).toBeNull();
    });
  });
});

const LIBRARIAN = "6aca05b812da97601151776d13de04ae71afc9d86da1408f0e72cffef72ece4b";
const BOOKS = `39998:${LIBRARIAN}:books`;
// The Books list's header, as it stood on 2026-12-01.
const PODCASTS = conceptOfView("podcast")!;
const URLS = conceptOfView("url")!;
const OUTLETS = conceptOfView("outlet")!;
const FEEDS = conceptOfView("feed")!;
const listAt = (at: string, id: string, tags: string[][]): HeaderEvent => {
  const [, pubkey, d] = at.split(":");
  return { id: id.repeat(64), pubkey, kind: 39998, created_at: 1, tags: [["d", d], ...tags, ["b", at, "pointer"]] };
};
const podcastsList = listAt(PODCASTS, "7", [
  ["names", "Podcast", "Podcasts"],
  ["required", "title"],
  ["required", "feed-url"],
  ["field-type", "feed-url", "url"],
  ...["author", "description", "language"].map((f) => ["recommended", f]),
  ...["category", "image"].map((f) => ["optional", f]),
  ["display", "title", "title"],
]);
const urlsList = listAt(URLS, "8", [
  ["names", "URL", "URLs"],
  ["required", "url"],
  ["field-type", "url", "url"],
  ["required", "title"],
  ...["description", "site-name", "i"].map((f) => ["recommended", f]),
  ...["image", "author"].map((f) => ["optional", f]),
  ["display", "title", "title"],
]);

const outletsList = listAt(OUTLETS, "5", [
  ["names", "News Outlet", "News Outlets"],
  ["required", "name"],
  ...["description", "website", "country", "language"].map((f) => ["recommended", f]),
  ["field-type", "website", "url"],
  ...["type", "known-as", "image"].map((f) => ["optional", f]),
  ["display", "title", "name"],
]);
const feedsList = listAt(FEEDS, "6", [
  ["names", "News Feed", "News Feeds"],
  ["required", "title"],
  ["required", "feed-url"],
  ["field-type", "feed-url", "url"],
  ["recommended", "outlet"],
  ["field-type", "outlet", "address"],
  ...["site-name", "description", "language", "section", "country", "website", "image"].map((f) => ["optional", f]),
  ["display", "title", "title"],
]);

const TEAMS = conceptOfView("team")!;
const LEAGUES = conceptOfView("league")!;
const teamsList = listAt(TEAMS, "3", [
  ["names", "Sports Team", "Sports Teams"],
  ["required", "name"],
  ...["description", "sport", "league", "country"].map((f) => ["recommended", f]),
  ["field-type", "league", "address"],
  ...["city", "venue", "common-name", "known-as", "image", "website", "g"].map((f) => ["optional", f]),
  ["display", "title", "name"],
]);
const leaguesList = listAt(LEAGUES, "2", [
  ["names", "Sports League", "Sports Leagues"],
  ["required", "name"],
  ...["description", "sport", "country"].map((f) => ["recommended", f]),
  ...["format", "known-as", "image", "website"].map((f) => ["optional", f]),
  ["display", "title", "name"],
]);

const booksList: HeaderEvent = {
  id: "e".repeat(64),
  pubkey: LIBRARIAN,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "books"],
    ["names", "Book", "Books"],
    ["required", "title", "Title"],
    ["recommended", "author"],
    ["recommended", "cover"],
    ["recommended", "isbn"],
    ["optional", "isbn10"],
    ["optional", "open-library-id"],
    ["optional", "year"],
    ["optional", "pages"],
    ["optional", "lang"],
    ["optional", "subject"],
    ["optional", "format"],
    ["optional", "source"],
    ["field-type", "cover", "url"],
    ["display", "title", "title"],
    ["b", BOOKS, "pointer"],
  ],
};

describe("the Brainstorm Assistant, adding a book", () => {
  /** A book as Open Library's search has it (services/openLibrary). */
  const dune = {
    workId: "OL893414W",
    title: "Dune",
    author: "Frank Herbert",
    year: "1965",
    cover: "https://covers.openlibrary.org/b/id/11481354-L.jpg",
    isbn: "9780441172665",
    isbn10: "0441172660",
    pages: "605",
    lang: "eng",
  };

  beforeEach(() => {
    state.header = booksList;
    state.defs = {
      governing: "community",
      settled: true,
      definitions: [
        { source: "community", resolved: resolveConcept({ community: booksList, communityCoordinate: BOOKS })! },
      ],
    };
  });

  it("finds the book at Open Library and drafts it as Open Library has it, on a card that reads as a book", async () => {
    state.inTheLibrary = [dune, { ...dune, workId: "OL893461W", title: "Dune Messiah", year: "1969" }];
    state.replies = [drafts({ title: "dune", author: "herbert" }), says("Here's Dune.")];
    onListPage(booksList);
    const user = await ask("add dune by frank herbert");

    expect(await screen.findByTestId("book-draft-title")).toHaveTextContent("Dune");
    expect(screen.getByTestId("book-draft-author")).toHaveTextContent("by Frank Herbert");
    expect(screen.getByTestId("book-draft-facts")).toHaveTextContent("1965 · 605 pages · English");
    // Looked for on the list by Open Library's id for it, at the address the list's items sit at.
    expect(state.soughtAt).toEqual([{ headers: [BOOKS], ds: ["ol-ol893414w"] }]);

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const tags = publish.mock.calls[0][0].tags as string[][];
    expect(tags).toEqual(
      expect.arrayContaining([
        // At the address the list's own items sit at: whoever asks for this book again finds this one.
        ["d", "ol-ol893414w"],
        ["z", BOOKS],
        ["title", "Dune"],
        ["author", "Frank Herbert"],
        ["cover", "https://covers.openlibrary.org/b/id/11481354-L.jpg"],
        ["isbn", "9780441172665"],
        ["isbn10", "0441172660"],
        ["open-library-id", "OL893414W"],
        ["year", "1965"],
        ["pages", "605"],
        ["lang", "eng"],
        // A record that points at the book, from Open Library, as the list's own items say.
        ["format", "reference"],
        ["source", "openlibrary"],
      ]),
    );
    expect(await screen.findByTestId("add-by-asking-added")).toHaveTextContent("Added to Books");
  });

  it("offers the books a title could mean as a tap, and drafts the one tapped", async () => {
    state.inTheLibrary = [dune, { ...dune, workId: "OL7W", author: "Someone Else", year: "2001" }];
    state.replies = [
      drafts({ title: "dune" }),
      says("Which one?"),
      drafts({ title: "Dune", "open-library-id": "OL7W" }),
      says("Here it is."),
    ];
    onListPage(booksList);
    const user = await ask("add dune");

    const choices = await screen.findAllByTestId("assistant-choice");
    expect(choices.map((c) => c.textContent)).toEqual(["1Dune · Frank Herbert · 1965", "2Dune · Someone Else · 2001"]);
    await user.click(choices[1]);
    expect(await screen.findByTestId("book-draft-author")).toHaveTextContent("by Someone Else");
  });

  it("points at the book when the list has it already", async () => {
    state.inTheLibrary = [dune];
    state.itemsAt = [
      {
        id: "a".repeat(64),
        pubkey: LIBRARIAN,
        kind: 39999,
        created_at: 1,
        content: "",
        tags: [
          ["d", "ol-ol893414w"],
          ["z", BOOKS],
          ["title", "Dune"],
          ["open-library-id", "OL893414W"],
        ],
      },
    ];
    state.replies = [drafts({ title: "dune" }), says("It's on the list already.")];
    onListPage(booksList);
    await ask("add dune");

    expect(within(await screen.findByTestId("add-by-asking-listed")).getByRole("link")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    // A book is recommended, as on its own page: the same signed signal, in the list's own word.
    expect(await screen.findByTestId("assistant-vouch")).toHaveTextContent("Recommend");
    // And the model is told so in that word, so what it says and the button agree.
    const told = (state.asked[1] as { messages: { output?: { status: string; message: string } }[] }).messages.at(-1)!;
    expect(told.output).toMatchObject({ status: "already-listed", message: expect.stringContaining("recommend it") });
    expect(told.output!.message).not.toMatch(/vouch/);
  });

  it("drafts nothing for a book Open Library doesn't have", async () => {
    state.inTheLibrary = [];
    state.replies = [drafts({ title: "no such book" }), says("I couldn't find it.")];
    onListPage(booksList);
    await ask("add no such book");

    await screen.findByText("I couldn't find it.");
    expect(screen.queryByTestId("book-draft")).toBeNull();
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
  });
});

describe("the Brainstorm Assistant, one conversation for every list", () => {
  const defsOf = (list: HeaderEvent, at: string) => ({
    governing: "community",
    settled: true,
    definitions: [{ source: "community", resolved: resolveConcept({ community: list, communityCoordinate: at })! }],
  });
  /** A call that says which list its thing is for, as the model must when there is more than one. */
  const draftsOn = (list: string, values: Record<string, string>, id: string) => ({
    id,
    name: "draft_item",
    input: { list, values },
  });
  const dune = {
    workId: "OL893414W",
    title: "Dune",
    author: "Frank Herbert",
    year: "1965",
    cover: null,
    isbn: "9780441172665",
    isbn10: null,
    pages: "605",
    lang: "eng",
  };

  beforeEach(() => {
    state.lists = {
      "github-accounts": { header: community, defs: defsOf(community, COMMUNITY) },
      "food-and-drink-places": { header: placesList, defs: defsOf(placesList, PLACES) },
      books: { header: booksList, defs: defsOf(booksList, BOOKS) },
    };
  });

  it("names its lists only to whoever wants one, each as a way in", async () => {
    anywhere();
    const user = await open();
    const panel = screen.getByTestId("assistant");
    expect(panel).not.toHaveTextContent("Food and Drink Places");
    // Said to a screen reader as it opens, in one breath.
    expect(panel).toHaveAccessibleDescription(
      "Ask, find or make something. You see a draft first, and publish it yourself.",
    );

    await pickList(user);
    expect(screen.getAllByTestId("assistant-way").map((s) => s.textContent)).toEqual(["GitHub", "Places", "Books"]);

    // One tapped: the assistant asks what it needs for that list, and no other.
    await user.click(screen.getAllByTestId("assistant-way")[1]);
    expect(screen.getByText("Add a place")).toBeInTheDocument();
    expect(screen.getByText(/Which place, and where is it\?/)).toBeInTheDocument();
    expect(screen.getByTestId("add-by-asking-input")).toHaveAttribute(
      "placeholder",
      expect.stringContaining("Café de Flore in Paris"),
    );
  });

  it("asks about the list picked, and the model hears it as the person read it", async () => {
    state.inTheLibrary = [dune];
    state.replies = [{ text: null, toolCalls: [draftsOn("books", { title: "dune" }, "call-1")] }, says("Here's Dune.")];
    anywhere();
    const user = await open();
    await pickList(user);
    await user.click(screen.getAllByTestId("assistant-way")[2]);
    expect(screen.getByText("Add a book")).toBeInTheDocument();
    expect(screen.getByText(/Which book\?/)).toBeInTheDocument();
    expect(screen.getByTestId("add-by-asking-input")).toHaveAttribute(
      "placeholder",
      expect.stringContaining("Dune by Frank Herbert"),
    );

    // The model hears the conversation as the person read it.
    await say(user, "dune");
    await screen.findByText("Here's Dune.");
    const heard = (state.asked[0] as { messages: { role: string; text?: string }[] }).messages;
    expect(heard.map((m) => [m.role, m.text])).toEqual([
      ["user", "Add a book"],
      ["assistant", expect.stringMatching(/^Which book\?/)],
      ["user", "dune"],
    ]);
  });

  it("asks one question where two lists are picked faster than the page draws", async () => {
    anywhere();
    await pickList(await open());
    const [, places, books] = screen.getAllByTestId("assistant-way");
    act(() => {
      places.click();
      books.click();
    });
    expect(screen.getByText(/Which book\?/)).toBeInTheDocument();
    expect(screen.queryByText(/Which place, and where is it\?/)).toBeNull();
    expect(screen.queryByText("Add a place")).toBeNull();
  });

  it("takes an account and a book in the one conversation, and publishes each to its own list", async () => {
    state.inTheLibrary = [dune];
    state.replies = [
      {
        text: null,
        toolCalls: [
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
          draftsOn("books", { title: "dune", author: "frank herbert" }, "call-2"),
        ],
      },
      says("An account and a book, both drafted."),
    ];
    anywhere();
    const user = await ask("add octocat, and dune by frank herbert");

    // Each draft says which list it is for: there is no other place that does.
    await screen.findByTestId("book-draft-title");
    const cards = screen.getAllByTestId("add-by-asking-draft");
    expect(cards.map((c) => within(c).getByTestId("add-by-asking-draft-list").textContent)).toEqual([
      "For GitHub accounts",
      "For Books",
    ]);
    // The model was told of every list, each under the name it says it by.
    const { system } = state.asked[0] as { system: string };
    for (const name of ['"github-accounts"', '"food-and-drink-places"', '"books"']) expect(system).toContain(name);

    for (const card of cards) await user.click(within(card).getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    const filed = publish.mock.calls.map((c) => (c[0].tags as string[][]).find((t) => t[0] === "z")![1]);
    expect(filed).toEqual([COMMUNITY, BOOKS]);
    expect((await screen.findAllByTestId("add-by-asking-added")).map((a) => a.textContent)).toEqual([
      expect.stringContaining("Added to GitHub accounts"),
      expect.stringContaining("Added to Books"),
    ]);
  });

  it("adds a news outlet by its name and a feed by its address, each where the list's own items sit", async () => {
    state.lists = {
      "news-outlets": { header: outletsList, defs: defsOf(outletsList, OUTLETS) },
      "news-feeds": { header: feedsList, defs: defsOf(feedsList, FEEDS) },
    };
    state.replies = [
      {
        text: null,
        toolCalls: [
          draftsOn("news-outlets", { name: "o eletrico" }, "call-1"),
          draftsOn(
            "news-feeds",
            { "feed-url": "https://www.eletrico.example/world/rss", "site-name": "O Elétrico", section: "World" },
            "call-2",
          ),
        ],
      },
      says("An outlet and its feed, both drafted."),
    ];
    anywhere();
    const user = await ask("add o eletrico, and its world feed https://www.eletrico.example/world/rss");

    expect(await screen.findByTestId("outlet-draft-facts")).toHaveTextContent("Newspaper · Portugal");
    expect(await screen.findByTestId("feed-draft-title")).toHaveTextContent("O Elétrico: World");
    expect(screen.getByText(/The feed itself couldn't be opened/)).toBeInTheDocument();
    for (const card of screen.getAllByTestId("add-by-asking-draft"))
      await user.click(within(card).getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    const filed = publish.mock.calls.map((c) => c[0].tags as string[][]);
    const onto = (list: string) => filed.find((tags) => tags.some((t) => t[0] === "z" && t[1] === list))!;
    expect(onto(OUTLETS)).toEqual(
      expect.arrayContaining([
        ["d", "eletrico-example"],
        ["name", "O Elétrico"],
        ["website", "https://www.eletrico.example"],
      ]),
    );
    expect(onto(FEEDS)).toEqual(
      expect.arrayContaining([
        ["d", "https://www.eletrico.example/world/rss"],
        ["feed-url", "https://www.eletrico.example/world/rss"],
        ["section", "World"],
        ["i", "https://www.eletrico.example/world/rss"],
        ["k", "web"],
      ]),
    );
  });

  /** An outlet and its feed drafted in one turn, the feed first and nothing said of it but whose it is. */
  async function feedThenOutlet() {
    state.lists = {
      "news-outlets": { header: outletsList, defs: defsOf(outletsList, OUTLETS) },
      "news-feeds": { header: feedsList, defs: defsOf(feedsList, FEEDS) },
    };
    state.replies = [
      {
        text: null,
        toolCalls: [
          draftsOn(
            "news-feeds",
            { "feed-url": "https://www.eletrico.example/rss", "site-name": "O Elétrico" },
            "call-1",
          ),
          draftsOn("news-outlets", { name: "o eletrico" }, "call-2"),
        ],
      },
      says("A feed and its outlet, both drafted."),
    ];
    anywhere();
    const user = await ask("add o eletrico, and its feed https://www.eletrico.example/rss");
    await screen.findByTestId("outlet-draft-facts");
    const cards = screen.getAllByTestId("add-by-asking-draft");
    const card = (face: string) => cards.find((c) => within(c).queryByTestId(face))!;
    return { user, feed: card("feed-draft-title"), outlet: card("outlet-draft-facts") };
  }
  const filedOnto = (list: string) =>
    publish.mock.calls
      .map((c) => c[0].tags as string[][])
      .find((tags) => tags.some((t) => t[0] === "z" && t[1] === list))!;

  it("fills a feed's draft from its outlet's draft, and publishes the outlet first so the feed links to it", async () => {
    const { user, feed } = await feedThenOutlet();
    expect(within(feed).getByTestId("feed-draft-facts")).toHaveTextContent("Portugal");
    expect(feed).toHaveTextContent(/publish its draft first/i);

    await user.click(screen.getByTestId("add-by-asking-publish-all"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(publish.mock.calls[0][0].tags).toContainEqual(["name", "O Elétrico"]);
    expect(filedOnto(FEEDS)).toEqual(
      expect.arrayContaining([
        ["outlet", `39999:${ME}:eletrico-example`],
        ["country", "Portugal"],
        ["website", "https://www.eletrico.example"],
      ]),
    );
  });

  it("publishes a feed on its own without a link to an outlet that is still a draft", async () => {
    const { user, feed } = await feedThenOutlet();
    await user.click(within(feed).getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(filedOnto(FEEDS)).toContainEqual(["country", "Portugal"]);
    expect(filedOnto(FEEDS).map((t) => t[0])).not.toContain("outlet");
  });

  it("asks which team of a name, then links it to its league drafted beside it", async () => {
    state.lists = {
      "sports-teams": { header: teamsList, defs: defsOf(teamsList, TEAMS) },
      "sports-leagues": { header: leaguesList, defs: defsOf(leaguesList, LEAGUES) },
    };
    state.replies = [
      { text: null, toolCalls: [draftsOn("sports-teams", { name: "Cais" }, "call-1")] },
      says("Which one?"),
      {
        text: null,
        toolCalls: [
          draftsOn("sports-teams", { name: "S.C. Cais", sport: "Football", country: "Portugal" }, "call-2"),
          draftsOn("sports-leagues", { name: "Night League" }, "call-3"),
        ],
      },
      says("The team and its league, both drafted."),
    ];
    anywhere();
    const user = await ask("add cais and its league");
    expect(await screen.findByRole("button", { name: /Lisbon Cais · Baseball · Portugal/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /S\.C\. Cais · Football · Portugal/ }));

    expect(await screen.findByTestId("team-draft-facts")).toHaveTextContent("Football · Portugal");
    expect(await screen.findByTestId("league-draft-facts")).toHaveTextContent("Football · League · Portugal");
    expect(screen.getByText(/publish its draft first/i)).toBeInTheDocument();
    await user.click(screen.getByTestId("add-by-asking-publish-all"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    expect(filedOnto(LEAGUES)).toContainEqual(["d", "night-league-football-portugal"]);
    expect(filedOnto(TEAMS)).toEqual(
      expect.arrayContaining([
        ["d", "sc-cais-football-portugal"],
        ["common-name", "Cais"],
        ["league", `39999:${ME}:night-league-football-portugal`],
      ]),
    );
  });

  it("adds a podcast by its name and a page by its link, each as the directory and the page have it", async () => {
    state.lists = {
      podcasts: { header: podcastsList, defs: defsOf(podcastsList, PODCASTS) },
      urls: { header: urlsList, defs: defsOf(urlsList, URLS) },
    };
    state.replies = [
      {
        text: null,
        toolCalls: [
          draftsOn("podcasts", { title: "night lines" }, "call-1"),
          draftsOn("urls", { url: "https://paper.example/trams?utm_source=x" }, "call-2"),
        ],
      },
      says("A podcast and a link, both drafted."),
    ];
    anywhere();
    const user = await ask("add the podcast night lines, and https://paper.example/trams?utm_source=x");

    expect(await screen.findByTestId("podcast-draft-author")).toHaveTextContent("Abel Marlow");
    expect(await screen.findByTestId("link-draft-title")).toHaveTextContent("Night trams, please");
    for (const card of screen.getAllByTestId("add-by-asking-draft"))
      await user.click(within(card).getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(2));
    const filed = publish.mock.calls.map((c) => c[0].tags as string[][]);
    const onto = (list: string) => filed.find((tags) => tags.some((t) => t[0] === "z" && t[1] === list))!;
    const [show, page] = [onto(PODCASTS), onto(URLS)];
    expect(show).toEqual(
      expect.arrayContaining([
        ["d", "https://feeds.example/night"],
        ["z", PODCASTS],
        ["feed-url", "https://feeds.example/night"],
        ["i", "https://feeds.example/night"],
        ["k", "web"],
      ]),
    );
    expect(page).toEqual(
      expect.arrayContaining([
        ["z", URLS],
        ["url", "https://paper.example/trams"],
        ["i", "https://paper.example/trams"],
        ["k", "web"],
      ]),
    );
    expect(page.filter((t) => t[0] === "i")).toHaveLength(1);
  });

  it("keeps the one conversation from page to page, and tells the model which list's page it's on", async () => {
    state.replies = [says("Which account do you mean?"), says("Which place do you mean?")];
    const first = anywhere();
    await ask("add someone");
    await screen.findByText("Which account do you mean?");
    expect((state.asked[0] as { system: string }).system).not.toMatch(/open on their screen/);
    first.unmount();

    // On the places list's page: what was said elsewhere is still here.
    onListPage(placesList);
    const user = userEvent.setup();
    await user.click(await screen.findByTestId("add-by-asking-here"));
    expect(await screen.findByText("Which account do you mean?")).toBeInTheDocument();
    // The key typed at the start is still the tab's, in a development build.
    await say(user, "add somewhere");
    await screen.findByText("Which place do you mean?");
    expect((state.asked[1] as { system: string }).system).toMatch(/has "food-and-drink-places" open on their screen/);
  });

  it("offers the choices for one list's thing as taps, and says which list the pick was for", async () => {
    state.inTheLibrary = [dune, { ...dune, workId: "OL7W", author: "Someone Else", year: "2001" }];
    state.replies = [
      { text: null, toolCalls: [draftsOn("books", { title: "dune" }, "call-1")] },
      says("Which Dune?"),
      { text: null, toolCalls: [draftsOn("books", { "open-library-id": "OL893414W" }, "call-2")] },
      says("Here's Dune."),
    ];
    anywhere();
    const user = await ask("add dune");

    const choices = await screen.findAllByTestId("assistant-choice");
    await user.click(choices[0]);
    await screen.findByTestId("book-draft-title");
    const told = (state.asked[2] as { messages: { role: string; text?: string }[] }).messages.at(-1)!.text;
    expect(told).toContain("for Books");
  });

  describe("from the house dictionary", () => {
    it("adds only to the lists the Dictionary holds", async () => {
      state.dictionary = [PLACES, BOOKS];
      state.replies = [says("Which place?")];
      anywhere();
      const user = await open();
      await pickList(user);
      expect(screen.getAllByTestId("assistant-way").map((s) => s.textContent)).toEqual(["Places", "Books"]);
      await say(user, "add coque");
      await screen.findByText("Which place?");

      // The model is told of those, and can draft for no other.
      const { system, tools } = state.asked[0] as {
        system: string;
        tools: { name: string; inputSchema: { properties: { list?: { enum: string[] } } } }[];
      };
      expect(system).not.toContain("github-accounts");
      // Its list tools, that is: posting, the feed and pages are for no list.
      const listTools = tools.filter((t) => t.inputSchema.properties.list);
      expect(listTools.map((t) => t.inputSchema.properties.list!.enum)).toEqual([
        ["food-and-drink-places", "books"],
        ["food-and-drink-places", "books"],
      ]);
      void user;
    });

    it("leaves out the list on screen where the Dictionary doesn't hold it, and its page doesn't offer the assistant for it", async () => {
      state.dictionary = [PLACES, BOOKS];
      onListPage(community);
      const user = await open();
      await pickList(user);
      expect(screen.getAllByTestId("assistant-way").map((s) => s.textContent)).toEqual(["Places", "Books"]);
      expect(screen.queryByTestId("add-by-asking-here")).toBeNull();
    });

    it("says the Dictionary couldn't be read, where it came back with nothing at all, and still talks: an empty one is no one's intent", async () => {
      state.dictionary = [];
      anywhere();
      const user = await open();
      expect(screen.getByTestId("assistant-lists-unread")).toHaveTextContent(
        "I couldn't read Brainstorm's lists just now, so I can't add to them. Reload to try again.",
      );
      // Nothing to add to, but posting, the feed, pages and the rest still work.
      await user.type(screen.getByTestId("add-by-asking-input"), "add octocat");
      expect(screen.getByTestId("add-by-asking-send")).toBeEnabled();
    });

    it("drafts nothing for a model that skips the Dictionary, until it has been handed the list's definition", async () => {
      state.rude = true;
      state.replies = [
        { text: null, toolCalls: [draftsOn("github-accounts", { username: "octocat" }, "call-1")] },
        { text: null, toolCalls: [draftsOn("github-accounts", { "github-username": "octocat" }, "call-2")] },
        says("Here's octocat."),
      ];
      anywhere();
      await ask("add octocat");
      await screen.findByText("Here's octocat.");

      // Its first draft came back as the list's definition, not as a draft.
      const told = (state.asked[1] as { messages: { role: string; output?: { status?: string } }[] }).messages.at(-1)!;
      expect(told.output).toMatchObject({ status: "not-opened", records: { identifies: "github-username" } });
      expect(screen.getAllByTestId("add-by-asking-draft")).toHaveLength(1);
    });

    it("keeps what a conversation holds for a list the Dictionary no longer has: shown, to discard, and not to publish", async () => {
      state.replies = [
        { text: null, toolCalls: [draftsOn("github-accounts", { "github-username": "octocat" }, "call-1")] },
        says("Here's octocat."),
      ];
      const first = anywhere();
      await ask("add octocat");
      await screen.findByText("Here's octocat.");
      expect(screen.getByTestId("add-by-asking-publish")).toBeEnabled();
      expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");
      first.unmount();

      // A curator takes GitHub accounts out of the Dictionary; the conversation is come back to.
      state.dictionary = [PLACES, BOOKS];
      anywhere();
      const user = await open();
      const card = within(await screen.findByTestId("add-by-asking-draft"));
      expect(screen.queryByTestId("add-by-asking-draft-waiting")).toBeNull();
      expect(card.getByTestId("add-by-asking-draft-off")).toHaveTextContent(
        "GitHub accounts is no longer in the Dictionary, so this can't be published from here.",
      );
      expect(card.getByTestId("add-by-asking-publish")).toBeDisabled();
      // Nothing waits on the person that they can't act on.
      expect(screen.queryByTestId("assistant-waiting")).toBeNull();
      await user.click(card.getByTestId("add-by-asking-discard"));
      expect(screen.queryByTestId("add-by-asking-draft")).toBeNull();
      expect(publish).not.toHaveBeenCalled();
    });

    it("says what it waits for only once there is something to send", async () => {
      state.dictionary = [];
      state.dictionaryKnown = false;
      anywhere();
      const user = await open();
      expect(screen.queryByTestId("assistant-lists-reading")).toBeNull();
      await user.type(screen.getByTestId("add-by-asking-input"), "add octocat");
      expect(screen.getByTestId("assistant-lists-reading")).toHaveTextContent("Reading Brainstorm's lists…");
      expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();
    });

    it("offers no list where the Dictionary holds none it can add to, and still talks", async () => {
      state.dictionary = [`39998:${CURATOR}:divine-videos`];
      anywhere();
      const user = await open();
      expect(screen.queryByTestId("assistant-lists-unread")).toBeNull();
      expect(screen.getAllByTestId("assistant-make").map((w) => w.getAttribute("data-make"))).not.toContain("list");
      await user.type(screen.getByTestId("add-by-asking-input"), "add octocat");
      expect(screen.getByTestId("add-by-asking-send")).toBeEnabled();
    });

    it("still says which list it read where the model opened it beside a draft for another", async () => {
      let answer: (reply: ModelReply) => void = () => {};
      state.replies = [
        {
          text: null,
          toolCalls: [
            { id: "open-b", name: "open_list", input: { list: "books" } },
            draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
          ],
        },
        new Promise<ModelReply>((resolve) => (answer = resolve)),
      ];
      anywhere();
      await ask("add octocat and dune");

      // The account's lookup said its own steps meanwhile: the wait that follows is the model reading Books.
      await screen.findByTestId("add-by-asking-draft");
      await waitFor(() =>
        expect(screen.getByTestId("add-by-asking-working")).toHaveTextContent("Reading Books in the Dictionary…"),
      );
      answer(says("Which Dune?"));
      await screen.findByText("Which Dune?");
    });

    it("says which lists it is reading in the Dictionary, while the model works from them", async () => {
      state.inTheLibrary = [dune];
      let answer: (reply: ModelReply) => void = () => {};
      state.replies = [
        {
          text: null,
          toolCalls: [
            { id: "open-a", name: "open_list", input: { list: "github-accounts" } },
            { id: "open-b", name: "open_list", input: { list: "books" } },
          ],
        },
        new Promise<ModelReply>((resolve) => (answer = resolve)),
        says("An account and a book, both drafted."),
      ];
      anywhere();
      await ask("add octocat and dune");

      await waitFor(() =>
        expect(screen.getByTestId("add-by-asking-working")).toHaveTextContent(
          "Reading GitHub accounts and Books in the Dictionary…",
        ),
      );
      answer({
        text: null,
        toolCalls: [
          draftsOn("github-accounts", { "github-username": "octocat" }, "call-1"),
          draftsOn("books", { title: "dune" }, "call-2"),
        ],
      });
      await screen.findByText("An account and a book, both drafted.");
      // Each draft says where its fields came from.
      const cards = screen.getAllByTestId("add-by-asking-draft");
      expect(cards.map((c) => within(c).getByTestId("add-by-asking-draft-source").textContent)).toEqual([
        "Fields from the Dictionary",
        "Fields from the Dictionary",
      ]);
    });
  });
});

describe("the Brainstorm Assistant, with a saved AI model key", () => {
  const OPENROUTER_KEY = { key: "saved-key-0001", url: "https://openrouter.ai/api/v1" };

  it("is ready when opened: the key saved in Settings is used, and no key is asked for", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    state.replies = [says("Which account do you mean?")];
    anywhere();
    const user = await open();
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
    expect(screen.queryByTestId("assistant-own-model")).toBeNull();

    await say(user, "add someone");
    await screen.findByText("Which account do you mean?");
    expect(state.keys).toEqual([
      { url: "https://openrouter.ai/api/v1", key: "saved-key-0001", model: "anthropic/claude-opus-5.5" },
    ]);
  });

  it("shows which saved key it thinks with where the model is changed, never the key whole, and reads that provider's models with it", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    state.models = () => OPENROUTER_LIST;
    anywhere();
    const user = await open();
    await changeModel(user);
    const card = screen.getByTestId("assistant-setup");
    expect(within(card).getByTestId("assistant-saved-key")).toHaveTextContent("OpenRouter");
    expect(within(card).getByTestId("assistant-saved-key")).toHaveTextContent("saved-…0001");
    expect(card).not.toHaveTextContent("saved-key-0001");
    // Nothing to paste, and the one place the key is kept is a press away.
    expect(within(card).queryByTestId("add-by-asking-key")).toBeNull();
    expect(within(card).getByTestId("assistant-saved-manage")).toHaveAttribute(
      "href",
      "/settings?tab=assistants&view=ai",
    );

    await user.click(within(card).getByTestId("assistant-model-browse"));
    const options = await screen.findAllByTestId("assistant-model-option");
    expect(state.listed).toContainEqual({ url: "https://openrouter.ai/api/v1", key: "saved-key-0001" });
    await user.click(options[1]);
    await user.click(screen.getByTestId("assistant-setup-done"));
    await user.click(screen.getByTestId("assistant-who-runs"));
    expect(await screen.findByTestId("assistant-who-model")).toHaveTextContent("anthropic/claude-haiku-5.5");
  });

  it("says beside the model that the saved key is in use, and offers Brainstorm AI in its place", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    const user = await open();
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Your OpenRouter key");

    // A different key is added in Settings, not here: the card offers none to type.
    await changeModel(user);
    expect(screen.queryByTestId("assistant-own-key")).toBeNull();
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect(screen.getByTestId("assistant-use-house")).toHaveTextContent("Use Brainstorm AI");
  });

  it("asks only for a model where the saved key's provider has none chosen, and waits to be told it's done", async () => {
    state.saved = { status: "ready", keys: [{ key: "saved-key-0002", url: "https://api.mistral.ai/v1" }] };
    state.replies = [says("Which account do you mean?")];
    anywhere();
    const user = await open();
    const card = screen.getByTestId("assistant-setup");
    expect(within(card).getByTestId("assistant-saved-key")).toHaveTextContent("Mistral");
    expect(within(card).queryByTestId("add-by-asking-key")).toBeNull();
    // A key is here already: the greeting doesn't ask for one.
    expect(screen.queryByTestId("assistant-own-model")).toBeNull();

    // A name is typed a letter at a time: the card isn't taken away at the first of them.
    await user.type(within(card).getByTestId("add-by-asking-model"), "mistral-large-latest");
    expect(screen.getByTestId("add-by-asking-model")).toHaveValue("mistral-large-latest");
    await user.click(screen.getByTestId("assistant-setup-done"));
    expect(screen.queryByTestId("assistant-setup")).toBeNull();

    await say(user, "add someone");
    await screen.findByText("Which account do you mean?");
    expect(state.keys).toEqual([
      { url: "https://api.mistral.ai/v1", key: "saved-key-0002", model: "mistral-large-latest" },
    ]);
  });

  it("lets another of several saved keys be picked, each told by its provider and how it ends", async () => {
    state.saved = {
      status: "ready",
      keys: [OPENROUTER_KEY, { key: "saved-key-0002", url: "https://api.anthropic.com/v1" }],
    };
    state.replies = [says("Which account do you mean?")];
    anywhere();
    const user = await open();
    await changeModel(user);
    const options = screen.getAllByTestId("assistant-saved-option");
    expect(options.map((o) => o.textContent)).toEqual(["OpenRouter saved-…0001", "Anthropic saved-…0002"]);
    // The first is the one in use until another is picked, as it is for every app.
    expect(options.map((o) => o.getAttribute("aria-pressed"))).toEqual(["true", "false"]);

    await user.click(options[1]);
    expect(screen.getByTestId("add-by-asking-model")).toHaveValue("claude-opus-5-5");
    await user.click(screen.getByTestId("assistant-setup-done"));
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Your Anthropic key");

    await say(user, "add someone");
    await screen.findByText("Which account do you mean?");
    expect(state.keys).toEqual([
      { url: "https://api.anthropic.com/v1", key: "saved-key-0002", model: "claude-opus-5-5" },
    ]);
  });

  it("leads with Settings where no key is saved and Brainstorm AI isn't offered: nothing is typed here", async () => {
    state.house = { status: "off" };
    anywhere();
    await open();
    const card = screen.getByTestId("assistant-setup");
    const add = within(card).getByTestId("assistant-saved-add");
    expect(add).toHaveTextContent("Add your key in Settings");
    expect(add).toHaveAttribute("href", "/settings?tab=assistants&view=ai");
    expect(within(card).getByTestId("assistant-saved-status")).toHaveTextContent(
      "Save a key once in your AI model settings and it's used here without asking.",
    );
    // Nothing to type into, and nothing to connect.
    expect(within(card).queryByLabelText("API key")).toBeNull();
    expect(within(card).queryByTestId("assistant-setup-done")).toBeNull();
    expect(within(card).queryByTestId("assistant-use-house")).toBeNull();
  });

  it("steps aside when the person goes to add a key in Settings", async () => {
    state.house = { status: "off" };
    anywhere();
    const user = await open();
    // Followed, the drawer steps aside: Settings is what the person asked to see, not what's behind it.
    await user.click(screen.getByTestId("assistant-saved-add"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("points to The Observer from its welcome: the other thing an AI does here has a page of its own", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    const user = await open();
    const way = within(screen.getByTestId("assistant-welcome")).getByTestId("assistant-observer-link");
    expect(way).toHaveAttribute("href", "/front-page");
    expect(way).toHaveTextContent("The Observer, today's paper");
    // Followed, the drawer steps aside: the Observer is what the person asked to see.
    await user.click(way);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("steps aside when the person goes to manage the saved key in Settings", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    const user = await open();
    await changeModel(user);
    await user.click(screen.getByTestId("assistant-saved-manage"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("unlocks a locked saved key only when asked", async () => {
    const unlock = vi.fn();
    Object.assign(state, { saved: { status: "locked" }, unlock, house: { status: "off" } });
    anywhere();
    const user = await open();
    const card = screen.getByTestId("assistant-setup");
    expect(within(card).getByTestId("assistant-saved-status")).toHaveTextContent("Your saved AI model is locked.");
    expect(unlock).not.toHaveBeenCalled();
    expect(within(card).queryByLabelText("API key")).toBeNull();

    await user.click(within(card).getByTestId("assistant-saved-unlock"));
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it("says when the saved keys couldn't be read, with the signer's own words, and asks again on request", async () => {
    const unlock = vi.fn();
    Object.assign(state, { saved: { status: "failed", error: "Your signer didn't decrypt your keys." }, unlock });
    anywhere();
    const user = await open();
    expect(screen.getByTestId("assistant-saved-status")).toHaveTextContent("Your signer didn't decrypt your keys.");
    await user.click(screen.getByTestId("assistant-saved-unlock"));
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it("says so when this account can't read what it saved here, with Settings the one thing to press", async () => {
    Object.assign(state, { saved: { status: "unreadable" }, house: { status: "off" } });
    anywhere();
    await open();
    expect(screen.getByTestId("assistant-saved-status")).toHaveTextContent(
      "This account can't read its saved AI model in this browser.",
    );
    expect(screen.queryByTestId("assistant-saved-unlock")).toBeNull();
    expect(screen.getByTestId("assistant-saved-add")).toHaveTextContent("Open AI model settings");
    expect(screen.queryByLabelText("API key")).toBeNull();
  });

  it("names the signer once a saved model that was found has waited on it a few seconds", async () => {
    // Found on the relays, and the signer hasn't opened it: an extension busy with another
    // request, or asking its person to approve.
    state.saved = { status: "loading", opening: true };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      anywhere();
      await open();
      expect(screen.getByTestId("assistant-saved-reading")).toHaveTextContent("Looking for your saved AI model…");
      await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)));
      expect(screen.getByTestId("assistant-saved-reading")).toHaveTextContent(
        "Waiting for your signer to open your saved AI model.",
      );
      expect(screen.getByTestId("assistant-saved-skip")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for nothing of the next account until that account opens it", async () => {
    const first = anywhere();
    const user = await open();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("assistant-setup")).toBeNull());

    // Another account, with the chat shut: its saved keys are its own to have read, by opening it.
    const before = state.savedReads;
    state.me = "2".repeat(64);
    first.rerender(
      <AssistantProvider>
        <main>Some page</main>
      </AssistantProvider>,
    );
    await screen.findByTestId("add-by-asking-open");
    expect(state.savedReads).toBe(before);

    await open();
    expect(state.savedReads).toBeGreaterThan(before);
  });

  it("waits quietly while the saved keys are being read, and asks for nothing before it's opened", async () => {
    state.saved = { status: "loading" };
    anywhere();
    await screen.findByTestId("add-by-asking-open");
    expect(state.savedReads).toBe(0);

    const user = await open();
    expect(state.savedReads).toBeGreaterThan(0);
    expect(screen.getByTestId("assistant-saved-reading")).toHaveTextContent("Looking for your saved AI model");
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
    expect(screen.queryByTestId("assistant-own-model")).toBeNull();
    // Not kept waiting on a relay: Brainstorm AI is a press away.
    const skip = screen.getByTestId("assistant-saved-skip");
    expect(skip).toHaveTextContent("Use Brainstorm AI instead");
    await user.click(skip);
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Brainstorm AI on your plan");
  });

  it("offers no way on while the saved keys are being read where Brainstorm AI isn't offered", async () => {
    Object.assign(state, { saved: { status: "loading" }, house: { status: "off" } });
    anywhere();
    await open();
    expect(screen.getByTestId("assistant-saved-reading")).toHaveTextContent("Looking for your saved AI model");
    expect(screen.queryByTestId("assistant-saved-skip")).toBeNull();
  });
});

/**
 * A person's Brainstorm Assistant is the identity Brainstorm holds for them, and it can run an AI
 * while they're away. This chat is the other thing: it runs as the person, in their tab, on their
 * key. So it isn't called an Assistant, and it says who runs it.
 */
describe("the Brainstorm Assistant, thinking with Brainstorm AI", () => {
  const HOUSE_URL = "http://test.invalid/user/ai/v1";
  const OPENROUTER_KEY = { key: "saved-key-0001", url: "https://openrouter.ai/api/v1" };
  beforeEach(() => {
    state.house = { status: "ready", model: "brainstorm-observer" };
  });

  it("needs nothing set up: it thinks with Brainstorm AI, on the person's plan, with no key", async () => {
    anywhere();
    await open();
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
    expect(screen.queryByTestId("assistant-own-model")).toBeNull();
    expect(screen.getByTestId("assistant-welcome")).toBeInTheDocument();
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Brainstorm AI on your plan");
    expect(screen.getByTestId("assistant-who-runs")).toHaveTextContent(
      "Brainstorm AI on your plan · You publish, never the AI",
    );

    state.replies = [says("Hello.")];
    const user = userEvent.setup();
    await say(user, "hi");
    expect(state.keys.at(-1)).toEqual({ url: HOUSE_URL, key: "", model: "brainstorm-observer" });
  });

  it("asks for nothing while it is checked whether Brainstorm AI is offered", async () => {
    state.house = { status: "checking" };
    anywhere();
    await open();
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
    expect(screen.queryByTestId("assistant-own-model")).toBeNull();
    // Nor who runs it: no key is named for a moment.
    expect(screen.queryByTestId("assistant-who-runs")).toBeNull();
  });

  it("leaves a locked saved key to be unlocked, and thinks with Brainstorm AI only once it's asked for", async () => {
    const unlock = vi.fn();
    Object.assign(state, { saved: { status: "locked" }, unlock });
    anywhere();
    const user = await open();
    const card = screen.getByTestId("assistant-setup");
    expect(within(card).getByTestId("assistant-saved-status")).toHaveTextContent("Your saved AI model is locked.");
    expect(screen.queryByTestId("assistant-key-in-use")).toBeNull();

    await user.click(within(card).getByTestId("assistant-use-house"));
    expect(screen.queryByTestId("assistant-setup")).toBeNull();
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Brainstorm AI on your plan");
  });

  it("thinks with a saved key over Brainstorm AI", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    await open();
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Your OpenRouter key");
  });

  it("thinks with Brainstorm AI over a saved key once it's asked for by name, and goes back to the key when asked", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    const user = await open();
    await changeModel(user);
    // Offered beside the saved key, not only to a person with none.
    await user.click(screen.getByTestId("assistant-use-house"));
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Brainstorm AI on your plan");

    state.replies = [says("Hello.")];
    await say(user, "hi");
    expect(state.keys.at(-1)).toEqual({ url: HOUSE_URL, key: "", model: "brainstorm-observer" });

    await changeModel(user);
    expect(screen.getByTestId("assistant-setup")).toHaveTextContent(
      "You're using Brainstorm AI instead of your saved key. It counts against your plan.",
    );
    await user.click(screen.getByTestId("assistant-back-to-saved"));
    await user.click(screen.getByTestId("assistant-setup-done"));
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Your OpenRouter key");
  });
});

describe("The chat, named Brainstorm: its name, and who runs it", () => {
  const OPENROUTER_KEY = { key: "saved-key-0001", url: "https://openrouter.ai/api/v1" };

  it("is named for what it does, and nowhere calls itself an Assistant", async () => {
    // Greeted, as it is before there's a model to think with.
    state.house = { status: "off" };
    anywhere();
    await open();
    const chat = screen.getByRole("dialog");
    expect(chat).toHaveAccessibleName("Brainstorm");
    expect(screen.getByText(/^Hi\. I can find/)).toBeInTheDocument();
    expect(chat).not.toHaveTextContent(/assistant/i);
  });

  it("says in view whose key it thinks with, and that only the person publishes", async () => {
    state.house = { status: "off" };
    anywhere();
    await open();
    expect(screen.getByTestId("assistant-who-runs")).toHaveTextContent("Your AI model key · You publish, never the AI");
  });

  it("names the provider of the saved key it thinks with", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    await open();
    expect(screen.getByTestId("assistant-who-runs")).toHaveTextContent(
      "Your OpenRouter key · You publish, never the AI",
    );
  });

  it("names no key where the model takes none: one saved in Settings that runs on this computer", async () => {
    state.saved = { status: "ready", keys: [{ key: "", url: "http://localhost:11434/v1" }] };
    anywhere();
    const user = await open();
    // No model is chosen for it: one is named, and the card waits to be told it's done.
    await user.type(screen.getByTestId("add-by-asking-model"), "llama3");
    await user.click(screen.getByTestId("assistant-setup-done"));
    expect(screen.getByTestId("assistant-who-runs")).toHaveTextContent(
      "Ollama on this computer · You publish, never the AI",
    );
    expect(screen.getByTestId("assistant-key-in-use")).toHaveTextContent("Ollama on this computer");
    await user.click(screen.getByTestId("assistant-who-runs"));
    expect(screen.getByTestId("assistant-who-pays")).toHaveTextContent("PaysNo one: Ollama runs on this computer");
  });

  it("spells out who pays, who signs and where it runs when the line is pressed", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    const user = await open();
    expect(screen.queryByTestId("assistant-who-does-what")).toBeNull();

    await user.click(screen.getByTestId("assistant-who-runs"));
    const card = await screen.findByTestId("assistant-who-does-what");
    expect(within(card).getByTestId("assistant-who-pays")).toHaveTextContent("Your OpenRouter key");
    expect(within(card).getByTestId("assistant-who-signs")).toHaveTextContent("You, when you press Publish");
    expect(within(card).getByTestId("assistant-where-runs")).toHaveTextContent("In this tab, while it's open");
  });

  it("leads from there to where the key is kept, and steps aside for it", async () => {
    state.saved = { status: "ready", keys: [OPENROUTER_KEY] };
    anywhere();
    const user = await open();
    await user.click(screen.getByTestId("assistant-who-runs"));
    const card = await screen.findByTestId("assistant-who-does-what");
    const manage = within(card).getByTestId("assistant-who-manage");
    expect(manage).toHaveTextContent("Manage your AI model keys");
    expect(manage).toHaveAttribute("href", "/settings?tab=assistants&view=ai");

    await user.click(manage);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("the Brainstorm Assistant, besides lists", () => {
  const feedNote = (id: string, content: string) => ({
    id: id.padEnd(64, "0"),
    pubkey: "a".repeat(64),
    kind: 1,
    created_at: 1_700_000_000,
    content,
    tags: [],
    sig: "",
  });

  beforeEach(async () => {
    (await import("@/lib/askOnce")).__resetAsks();
    postNote.mockReset();
    postThread.mockReset();
    postNote.mockImplementation(async ({ text }: { text: string }) => ({ ...feedNote("e", text), pubkey: ME }));
    unpost.mockReset();
    people.mockReset();
    people.mockResolvedValue([]);
    feedRead.mockReset();
    window.history.replaceState({}, "", "/");
  });

  it("drafts a post as a card, publishes nothing until pressed, and publishes it as changed by hand", async () => {
    state.replies = [
      { text: null, toolCalls: [{ id: "p1", name: "draft_post", input: { text: "gm nostr" } }] },
      says("Here's your post to look over."),
    ];
    anywhere();
    const user = await ask("write a gm post");
    await screen.findByText("Here's your post to look over.");
    const card = within(screen.getByTestId("assistant-post-draft"));
    expect(card.getByTestId("assistant-post-says")).toHaveTextContent("gm nostr");
    expect(postNote).not.toHaveBeenCalled();
    // Waiting on the person, as an item's draft does.
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");

    await user.click(card.getByTestId("assistant-post-edit"));
    const box = card.getByTestId("assistant-post-text");
    await user.clear(box);
    await user.type(box, "gm everyone");
    await user.click(card.getByTestId("assistant-post-publish"));

    expect(postNote).toHaveBeenCalledWith(expect.objectContaining({ text: "gm everyone" }));
    const posted = await screen.findByTestId("assistant-post-published");
    expect(posted).toHaveTextContent("gm everyone");
    expect(screen.queryByTestId("assistant-post-draft")).toBeNull();
  });

  it("drafts from how the person writes, and says so on the card", async () => {
    ownPostsRead.mockResolvedValue(["rain again", "gm, coffee first", "the 28 was late", "ok see you there"]);
    ownArticlesRead.mockResolvedValue(["# Trams"]);
    state.replies = [
      { text: null, toolCalls: [{ id: "p1", name: "draft_post", input: { text: "gm nostr" } }] },
      says("Here's your post to look over."),
    ];
    anywhere();
    await ask("write a gm post");
    await screen.findByText("Here's your post to look over.");
    expect(ownPostsRead.mock.calls.every(([me]) => me === ME)).toBe(true);
    expect(screen.getByTestId("assistant-post-draft")).toHaveTextContent("From what you said and how you write");
    // Their articles are told with them, for an article.
    expect(ownArticlesRead.mock.calls.every(([me]) => me === ME)).toBe(true);
    const { system } = state.asked[0] as { system: string };
    expect(system).toContain("<post>\nthe 28 was late\n</post>");
    expect(system).toContain("<article>\n# Trams\n</article>");
    ownPostsRead.mockResolvedValue([]);
    ownArticlesRead.mockResolvedValue([]);
  });

  it("drafts an event and a poll as cards, tells the model what was changed by hand, and publishes each as it stands", async () => {
    const day = `${new Date().getFullYear() + 1}-06-12`;
    postMade.mockImplementation(async ({ text }: { text: string }) => ({
      ...feedNote("e", ""),
      pubkey: ME,
      kind: 31923,
      tags: [
        ["d", "event-1"],
        ["title", text],
        ["start", String(Date.parse(`${day}T19:00:00Z`) / 1000)],
        ["location", "Café Tejo"],
      ],
    }));
    state.replies = [
      {
        text: null,
        toolCalls: [
          {
            id: "p1",
            name: "draft_event",
            input: { title: "Tram night", date: day, time: "19:00", place: "Café Tejo", zone: "Europe/Lisbon" },
          },
          { id: "p2", name: "draft_poll", input: { question: "Which line?", answers: ["The 28", "The 15"] } },
        ],
      },
      says("Here are both."),
      says("Fine as it is."),
    ];
    anywhere();
    const user = await ask("plan a tram night and ask which line");
    await screen.findByText("Here are both.");
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("2");
    const [event, poll] = screen.getAllByTestId("assistant-made-draft").map((card) => within(card));
    expect(poll.getByText("Which line?")).toBeInTheDocument();

    await user.click(event.getByTestId("assistant-made-edit"));
    await user.type(event.getByLabelText("Title"), "!");
    await user.type(screen.getByTestId("add-by-asking-input"), "all good?");
    await user.click(screen.getByTestId("add-by-asking-send"));
    await screen.findByText("Fine as it is.");
    const heard = (state.asked.at(-1) as { messages: { text?: string }[] }).messages.at(-1)!.text;
    expect(heard).toContain("changed these drafts by hand");
    expect(heard).toContain("Tram night!");

    await user.click(event.getByTestId("assistant-made-publish"));
    expect(postMade).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Tram night!", makes: expect.objectContaining({ date: day, time: "19:00" }) }),
    );
    expect(postNote).not.toHaveBeenCalled();
    const out = await screen.findByTestId("assistant-post-published");
    expect(out).toHaveTextContent("Event, published");
    expect(out).toHaveTextContent("Tram night!");
    expect(out).toHaveTextContent("Café Tejo");
    expect(screen.getAllByTestId("assistant-made-draft")).toHaveLength(1);
  });

  it("leaves a post a draft where the signer says no, and says why", async () => {
    postNote.mockRejectedValueOnce(new Error("The signer said no."));
    state.replies = [
      { text: null, toolCalls: [{ id: "p1", name: "draft_post", input: { text: "gm" } }] },
      says("Drafted."),
    ];
    anywhere();
    const user = await ask("post gm");
    await screen.findByText("Drafted.");
    await user.click(screen.getByTestId("assistant-post-publish"));
    expect(await screen.findByTestId("add-by-asking-error")).toHaveTextContent("The signer said no.");
    expect(screen.getByTestId("assistant-post-draft")).toBeInTheDocument();
  });

  const drafting = (input: Record<string, unknown>, id = "p1") => ({
    text: null,
    toolCalls: [{ id, name: "draft_post", input }],
  });
  const trams = { ...feedNote("1", "Does the 28 run late?"), sig: "s" };
  const readsFeed = () => {
    feedRead.mockResolvedValue({ notes: [{ event: trams, author: "alice" }], follows: 1 });
    return { text: null, toolCalls: [{ id: "f1", name: "read_feed", input: {} }] };
  };

  it("shows an account check whole, and tests sending only when its button is pressed", async () => {
    const relay = {
      id: "relay:wss://a.test/",
      area: "found",
      title: "a.test",
      on: { list: "relays", url: "wss://a.test/" },
    };
    accountHealth.checkAccount.mockResolvedValue({
      at: 1,
      checks: [{ ...relay, level: "unknown", detail: "It doesn't have your profile.", untested: true }],
    });
    accountHealth.testSending.mockResolvedValue({
      at: 2,
      testedAt: 2,
      checks: [{ ...relay, level: "fix", detail: "It refused your profile: “blocked”" }],
    });
    state.replies = [
      { text: null, toolCalls: [{ id: "h1", name: "check_account", input: {} }] },
      says("One relay wasn't tested."),
    ];
    anywhere();
    const user = await ask("is my account healthy?");
    await screen.findByText("One relay wasn't tested.");
    expect(screen.getByTestId("assistant-health")).toHaveTextContent("It doesn't have your profile.");
    expect(accountHealth.testSending).not.toHaveBeenCalled();
    await user.click(screen.getByTestId("assistant-health-test"));
    expect(await screen.findByText(/It refused your profile/)).toBeInTheDocument();
    expect(screen.getByTestId("assistant-health-test")).toHaveTextContent("Test again");

    // Left while it runs, what it found still goes on the card it was pressed on.
    let found = (_: unknown) => {};
    accountHealth.testSending.mockReturnValue(new Promise((yes) => (found = yes)));
    await user.click(screen.getByTestId("assistant-health-test"));
    await user.click(screen.getByTestId("assistant-new-chat"));
    expect(screen.queryByTestId("assistant-health")).toBeNull();
    await act(async () => found({ at: 3, testedAt: 3, checks: [{ ...relay, level: "fix", detail: "It was full." }] }));
    expect(screen.queryByText("It was full.")).toBeNull();
    expect(JSON.stringify({ ...localStorage })).toContain("It was full.");
  });

  it("drafts a reply to a post of the feed, shown over the words, and publishes it as one", async () => {
    state.replies = [readsFeed(), drafting({ text: "Until 1.", answers: trams.id.slice(0, 8) }), says("Drafted.")];
    anywhere();
    const user = await ask("reply to alice about the tram");
    await screen.findByText("Drafted.");
    const card = screen.getByTestId("assistant-post-draft");
    expect(card).toHaveTextContent("Reply, not published yet");
    expect(within(card).getByTestId("answer-on")).toHaveTextContent("Does the 28 run late?");
    await user.click(screen.getByTestId("assistant-post-publish"));
    expect(postNote).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Until 1.", answers: { event: trams, author: "alice" } }),
    );
  });

  it("holds a post back until the person says who a name is", async () => {
    people.mockResolvedValue([
      { pubkey: "b".repeat(64), name: "Maria Lopes" },
      { pubkey: "c".repeat(64), name: "Maria Reis" },
    ]);
    state.replies = [drafting({ text: "Thanks @Maria" }), says("Pick which Maria.")];
    anywhere();
    const user = await ask("thank Maria");
    await screen.findByText("Pick which Maria.");
    expect(screen.getByTestId("assistant-post-publish")).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: /Maria Reis/ }));
    await user.click(screen.getByTestId("assistant-post-publish"));
    expect(postNote.mock.calls[0][0].people[0].pubkey).toBe("c".repeat(64));
  });

  it("keeps a phone's keyboard up for a press on a name, so the pick lands where it was aimed", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q === "(pointer: coarse)",
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
    }));
    people.mockResolvedValue([
      { pubkey: "b".repeat(64), name: "Maria Lopes" },
      { pubkey: "c".repeat(64), name: "Maria Reis" },
    ]);
    state.replies = [drafting({ text: "Thanks @Maria" }), says("Pick which Maria.")];
    anywhere();
    const user = await ask("thank Maria");
    await screen.findByText("Pick which Maria.");
    await user.click(screen.getByTestId("add-by-asking-input"));
    // False: the press is kept from taking focus out of the box, which moves everything under the finger.
    expect(fireEvent.mouseDown(screen.getByText("Maria Reis"))).toBe(false);
    expect(fireEvent.mouseDown(screen.getByText("Pick which Maria."))).toBe(true);
    vi.unstubAllGlobals();
  });

  it("asks relays to delete a published post, and keeps saying so in the conversation", async () => {
    state.replies = [drafting({ text: "gm" }), says("Drafted.")];
    anywhere();
    const user = await ask("post gm");
    await screen.findByText("Drafted.");
    await user.click(screen.getByTestId("assistant-post-publish"));
    await user.click(await screen.findByTestId("assistant-post-delete"));
    unpost.mockRejectedValueOnce(new Error("No relay took the request."));
    await user.click(screen.getByTestId("assistant-post-delete-sure"));
    expect(await screen.findByTestId("add-by-asking-error")).toHaveTextContent("No relay took the request.");
    expect(screen.getByTestId("assistant-post-published")).toBeInTheDocument();
    await user.click(screen.getByTestId("assistant-post-delete-sure"));
    expect(await screen.findByTestId("assistant-post-deleted")).toBeInTheDocument();
    expect(unpost).toHaveBeenLastCalledWith(expect.objectContaining({ content: "gm" }));
    expect(listChats(ME).flatMap((c) => loadConversation(ME, c.id).deleted ?? [])).toHaveLength(1);
  });

  describe("choices", () => {
    const OFFER =
      "The search isn't answering.\n\nWhich do you want?\n1. Try again\n2. Draft it with gaps: you fill in the names";
    const options = () => within(screen.getByRole("group", { name: "Which do you want?" })).getAllByRole("button");
    const heard = () => (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1);
    const offered = async (...then: ModelReply[]) => {
      state.replies = [says(OFFER), ...then];
      anywhere();
      const user = await ask("write about the summits");
      await screen.findByRole("group", { name: "Which do you want?" });
      return user;
    };

    it("are buttons: pressed, one is the next thing said, and can't be pressed again", async () => {
      const user = await offered(says("On it, with gaps."));
      expect(options().map((o) => o.textContent)).toEqual([
        expect.stringMatching(/1.*Try again/),
        expect.stringMatching(/2.*Draft it with gaps.*you fill in the names/),
      ]);
      await user.click(options()[1]);
      await screen.findByText("On it, with gaps.");
      expect(heard()).toMatchObject({ role: "user", text: expect.stringMatching(/^Draft it with gaps/) });
      for (const option of options()) expect(option).toBeDisabled();
      // Looking back, which one it was can be seen.
      expect(options()[1]).toHaveAttribute("aria-pressed", "true");
      expect(options()[0]).toHaveAttribute("aria-pressed", "false");
    });

    it("are picked by number: typed alone it shows which, and Enter says it", async () => {
      const user = await offered(says("Trying."));
      const box = screen.getByTestId("add-by-asking-input");
      await user.type(box, "1");
      expect(options()[0]).toHaveAttribute("aria-pressed", "true");
      expect(state.asked).toHaveLength(1);
      await user.keyboard("{Enter}");
      await screen.findByText("Trying.");
      expect(heard()).toMatchObject({ role: "user", text: expect.stringMatching(/^Try again/) });
    });

    it("leave the person free to say something else, a number in it or not", async () => {
      const user = await offered(says("Two more, then."));
      const box = screen.getByTestId("add-by-asking-input");
      await user.type(box, "2 more ideas{Enter}");
      await screen.findByText("Two more, then.");
      expect(heard()).toMatchObject({ role: "user", text: expect.stringMatching(/^2 more ideas/) });
      // A number now is a number: those choices were answered.
      state.replies = [says("One it is.")];
      await user.type(box, "1{Enter}");
      await screen.findByText("One it is.");
      expect(heard()).toMatchObject({ role: "user", text: expect.stringMatching(/^1/) });
    });

    it("are the ways to write an article too, by number", async () => {
      state.replies = [
        {
          text: null,
          toolCalls: [
            {
              id: "a1",
              name: "plan_article",
              input: {
                angles: [
                  { name: "The walk home", about: "A city at 1 am" },
                  { name: "The driver", about: "Her last run" },
                ],
              },
            },
          ],
        },
        says("Which feels like yours?"),
        says("Good one."),
      ];
      anywhere();
      const user = await ask("write an article about night trams");
      await screen.findByText("Which feels like yours?");
      await user.type(screen.getByTestId("add-by-asking-input"), "2{Enter}");
      await screen.findByText("Good one.");
      expect(heard()).toMatchObject({ role: "user", text: expect.stringMatching(/^The driver: Her last run/) });
    });
  });

  describe("a thread", () => {
    type Step = (now: { out: object[]; signed?: object }) => void;
    const [one, two, three] = ["1", "2", "3"].map((n) => ({ ...feedNote(n, `Post ${n}`), pubkey: ME }));
    const begun = async () => {
      state.replies = [drafting({ text: "Post 1", then: ["Post 2", "Post 3"] }), says("Drafted.")];
      const shown = anywhere();
      const user = await ask("write a thread");
      await screen.findByText("Drafted.");
      return { user, shown };
    };
    const stopsAfterOne = async (_: unknown, _sent: unknown, step: Step) => {
      step({ out: [one] });
      step({ out: [one], signed: two });
      throw new Error("No relay took the post.");
    };

    it("goes out at one press, and is deleted whole", async () => {
      postThread.mockResolvedValue([one, two, three]);
      const { user } = await begun();
      await user.click(screen.getByRole("button", { name: "Publish all 3" }));
      expect(await screen.findByTestId("assistant-post-published")).toHaveTextContent("Thread of 3, published");
      expect(postNote).not.toHaveBeenCalled();
      await user.click(screen.getByTestId("assistant-post-delete"));
      await user.click(screen.getByTestId("assistant-post-delete-sure"));
      await screen.findByTestId("assistant-post-deleted");
      expect(unpost).toHaveBeenCalledWith(one, two, three);
    });

    it("stopped partway, is kept as far as it got, through a reload, and goes on from there", async () => {
      postThread.mockImplementationOnce(stopsAfterOne);
      const { user, shown } = await begun();
      await user.click(screen.getByRole("button", { name: "Publish all 3" }));
      expect(await screen.findByTestId("add-by-asking-error")).toHaveTextContent("No relay took the post.");
      expect(screen.getByTestId("assistant-post-draft")).toHaveTextContent("1 of 3 published");
      const [kept] = listChats(ME).flatMap((c) => loadConversation(ME, c.id).posts ?? []);
      expect(kept.sent).toEqual({ out: [one], signed: two });

      shown.unmount();
      anywhere();
      await user.click(await screen.findByTestId("add-by-asking-open"));
      postThread.mockResolvedValueOnce([one, two, three]);
      await user.click(await screen.findByRole("button", { name: "Continue" }));
      expect(postThread.mock.calls[1][1]).toEqual({ out: [one], signed: two });
      expect(await screen.findByTestId("assistant-post-published")).toHaveTextContent("Thread of 3, published");
    });

    it("can be left where it stopped: what is out stays, and nothing waits", async () => {
      postThread.mockImplementationOnce(stopsAfterOne);
      const { user } = await begun();
      await user.click(screen.getByRole("button", { name: "Publish all 3" }));
      await user.click(await screen.findByRole("button", { name: "Stop here" }));
      expect(screen.getByTestId("assistant-post-published")).toHaveTextContent("Post 1");
      expect(listChats(ME)[0].drafts).toBe(0);
    });

    it("cut short by hand after it began, never sends its first post again", async () => {
      postThread.mockImplementationOnce(async (_: unknown, _sent: unknown, step: Step) => {
        step({ out: [one] });
        throw new Error("The signer said no.");
      });
      const { user } = await begun();
      await user.click(screen.getByRole("button", { name: "Publish all 3" }));
      await screen.findByRole("button", { name: "Continue" });
      await user.click(screen.getByTestId("assistant-post-edit"));
      await user.click(screen.getByRole("button", { name: "Take out post 3" }));
      await user.click(screen.getByRole("button", { name: "Take out post 2" }));
      postThread.mockResolvedValueOnce([one]);
      await user.click(screen.getByRole("button", { name: "Continue" }));
      expect(await screen.findByTestId("assistant-post-published")).toHaveTextContent("Post 1");
      expect(postNote).not.toHaveBeenCalled();
    });
  });

  it("opens with a post attached: it is said over the box, told to the model once, and can be taken off", async () => {
    function PostPage() {
      const assistant = useAssistant();
      return (
        <button onClick={() => assistant?.open({ on: { as: "reply", post: { event: trams, author: "alice" } } })}>
          Reply
        </button>
      );
    }
    renderWithProviders(
      <AssistantProvider>
        <PostPage />
      </AssistantProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Reply" }));
    const chip = await screen.findByTestId("assistant-attached");
    expect(chip).toHaveTextContent("Replying to alice");
    // What to make was picked at the post: the opening screen asks for the words, and offers nothing else.
    expect(screen.getByTestId("assistant-welcome")).toHaveTextContent("What do you want to say?");
    expect(screen.queryByTestId("assistant-make")).toBeNull();
    expect(screen.queryByTestId("assistant-observer-link")).toBeNull();
    await user.click(within(chip).getByRole("button", { name: "Take it off" }));
    expect(screen.queryByTestId("assistant-attached")).toBeNull();
    expect(screen.getByTestId("assistant-welcome")).toHaveTextContent("What do you want to do?");

    await user.keyboard("{Escape}");
    await user.click(await screen.findByRole("button", { name: "Reply" }));
    await screen.findByTestId("assistant-attached");
    state.replies = [drafting({ text: "Until 1.", answers: trams.id }), says("Drafted."), says("ok")];
    await say(user, "until one");
    await screen.findByText("Drafted.");
    expect(screen.queryByTestId("assistant-attached")).toBeNull();
    const told = JSON.stringify((state.asked[0] as { messages: unknown[] }).messages);
    expect(told).toContain(trams.id);
    expect(told).toContain("Does the 28 run late?");
    expect(screen.getByTestId("assistant-said-on")).toHaveTextContent("Replying to alice");
    expect(screen.getByTestId("answer-on")).toHaveTextContent("Does the 28 run late?");
  });

  describe("opening on what waits for the person", () => {
    const ana = { event: { ...trams, content: "Is it the 28?" } as NostrEvent, author: "Ana" };
    const bo = { event: { ...trams, id: "8".repeat(64), content: "Ferry's back" } as NostrEvent, author: "Bo" };
    const waiting = () => screen.findByTestId("assistant-opening-waiting");
    beforeEach(() => {
      waitingRead.mockReset().mockResolvedValue([]);
      postsFound.mockReset().mockResolvedValue([]);
      feedRead.mockReset().mockResolvedValue({ notes: [], follows: 0 });
    });

    it("leads with who answered them, and a press on Reply has that post in hand, with no model asked", async () => {
      waitingRead.mockResolvedValue([{ post: ana, what: "reply" }]);
      anywhere();
      const user = await open();
      const card = await waiting();
      expect(card).toHaveTextContent("Waiting for you");
      expect(card).toHaveTextContent("Is it the 28?");
      expect(within(card).getByRole("link", { name: "See all notifications" })).toHaveAttribute(
        "href",
        "/notifications",
      );
      expect(feedRead).not.toHaveBeenCalled();
      await user.click(within(card).getByRole("button", { name: "Reply to Ana" }));
      expect(screen.getByTestId("assistant-attached")).toHaveTextContent("Replying to Ana");
      expect(screen.getByTestId("add-by-asking-input")).toHaveFocus();
      expect(state.asked).toEqual([]);
    });

    it("has the last draft left unfinished with them, a press from where it was left", async () => {
      keepAnswerDraft(ME, { as: "reply", on: ana, text: "It is, until one", people: [] });
      anywhere();
      const user = await open();
      const card = await waiting();
      expect(card).toHaveTextContent("Finish your reply to Ana");
      await user.click(within(card).getByRole("button", { name: /It is, until one/ }));
      expect(screen.queryByTestId("assistant-welcome")).toBeNull();
      localStorage.clear();
    });

    it("has a few posts of the people they follow where nothing waits", async () => {
      feedRead.mockResolvedValue({ notes: [bo], follows: 3 });
      anywhere();
      await open();
      const card = await screen.findByTestId("assistant-opening-feed");
      expect(card).toHaveTextContent("Ferry's back");
      expect(screen.queryByTestId("assistant-opening-waiting")).toBeNull();
    });

    it("says nothing of it where neither can be read, and still offers what there is to make", async () => {
      waitingRead.mockRejectedValue(new Error("no relay"));
      feedRead.mockRejectedValue(new Error("no relay"));
      anywhere();
      await open();
      await waitFor(() => expect(screen.queryByTestId("assistant-opening-reading")).toBeNull());
      expect(screen.getAllByTestId("assistant-make")).not.toHaveLength(0);
      expect(screen.queryByTestId("add-by-asking-error")).toBeNull();
    });

    it("reads nothing until it is opened, nor over a page that has its own things to do", async () => {
      anywhere();
      await screen.findByTestId("add-by-asking-open");
      expect(waitingRead).not.toHaveBeenCalled();
    });

    it("picks a post to reply to or quote from real ones, and asks for no link", async () => {
      waitingRead.mockResolvedValue([{ post: ana, what: "reply" }]);
      feedRead.mockResolvedValue({ notes: [bo], follows: 3 });
      anywhere();
      const user = await open();
      await user.click(screen.getByRole("button", { name: /Reply or quote/ }));
      const picker = await screen.findByTestId("assistant-pick-post");
      expect(await within(picker).findByText("Ferry's back")).toBeInTheDocument();
      expect(picker).toHaveTextContent("Answered you");
      expect(picker).toHaveTextContent("From people you follow");
      expect(picker).not.toHaveTextContent(/link/i);
      await user.click(within(picker).getByRole("button", { name: "Quote Bo" }));
      expect(screen.queryByTestId("assistant-pick-post")).toBeNull();
      expect(screen.getByTestId("assistant-attached")).toHaveTextContent("Quoting Bo");
    });

    it("finds another by a name or words", async () => {
      postsFound.mockResolvedValue([bo]);
      anywhere();
      const user = await open();
      await user.click(screen.getByRole("button", { name: /Reply or quote/ }));
      await user.type(await screen.findByRole("searchbox", { name: "Find a post" }), "ferry");
      const picker = screen.getByTestId("assistant-pick-post");
      await user.click(await within(picker).findByRole("button", { name: "Reply to Bo" }));
      expect(postsFound).toHaveBeenLastCalledWith("ferry", ME);
      expect(screen.getByTestId("assistant-attached")).toHaveTextContent("Replying to Bo");
    });

    it("has the same from the / menu, with what was typed kept", async () => {
      anywhere();
      const user = await open();
      await user.type(screen.getByTestId("add-by-asking-input"), "/quote ");
      expect(await screen.findByTestId("assistant-pick-post")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Back to the chat" }));
      expect(screen.getByTestId("add-by-asking-input")).toHaveValue("");
    });

    it("shows the post a pasted link is to, to answer or quote, before anything is sent", async () => {
      postsFound.mockResolvedValue([ana]);
      anywhere();
      const user = await open();
      await user.click(screen.getByTestId("add-by-asking-input"));
      await user.paste(`nostr:${neventEncode({ id: trams.id })}`);
      const linked = await screen.findByTestId("assistant-linked");
      expect(linked).toHaveTextContent("Is it the 28?");
      await user.click(within(linked).getByRole("button", { name: "Reply to Ana" }));
      expect(screen.getByTestId("add-by-asking-input")).toHaveValue("");
      expect(screen.getByTestId("assistant-attached")).toHaveTextContent("Replying to Ana");
      expect(state.asked).toEqual([]);
    });
  });

  describe("over a page that says what it shows", () => {
    const POST: OnScreen = { kind: "post", on: { event: trams, author: "alice" } };
    const PERSON: OnScreen = { kind: "person", pubkey: "b".repeat(64), name: "alice" };
    const other = { ...trams, id: "9".repeat(64), content: "Night buses instead?" };
    function Page({ on }: { on: OnScreen | null }) {
      useOnScreen(on);
      const assistant = useAssistant();
      return (
        <>
          <button
            onClick={() => assistant?.open({ about: { kind: "post", on: { event: other as never, author: "bo" } } })}
          >
            Ask about bo&apos;s
          </button>
          <Where />
        </>
      );
    }
    function Where() {
      const answering = useOpenAnswer();
      return <output data-testid="answering">{answering ? `${answering.as} ${answering.on}` : ""}</output>;
    }
    const tree = (on: OnScreen | null) => (
      <AssistantProvider>
        <Page on={on} />
      </AssistantProvider>
    );
    const over = (on: OnScreen | null) => renderWithProviders(tree(on));
    const offered = () => screen.getAllByTestId("assistant-screen-action").map((b) => b.textContent);
    const systemOf = (n: number) => (state.asked[n] as { system: string }).system;
    beforeEach(() => {
      closeAnswer();
      screenRead.mockReset().mockResolvedValue({ found: [], total: 0 });
    });

    it("says what that is, and offers what can be done with it before anything else to make", async () => {
      over(POST);
      await open();
      expect(screen.getByTestId("assistant-screen")).toHaveTextContent("alice's post");
      expect(screen.getByTestId("assistant-screen")).toHaveTextContent("Does the 28 run late?");
      expect(offered()).toEqual(["Reply", "Quote", "Explain this"]);
      expect(screen.getByTestId("assistant-welcome")).toHaveTextContent("What do you want to do?");
      // What it is to make otherwise is still there, less what the page's own buttons do.
      const makes = screen.getAllByTestId("assistant-make").map((m) => m.getAttribute("data-make"));
      expect(makes).toEqual(["post", "list"]);
      expect(state.asked).toHaveLength(0);
      expect(screenRead).not.toHaveBeenCalled();
    });

    it("sits beside an article being written, and what it suggests stays out of the writer's words", async () => {
      keepArticle(state.me, { ...newArticle("one"), title: "Night trams", body: "One.\n\nTwo." });
      const on: OnScreen = { kind: "article", id: "one", title: "Night trams", begun: true };
      const show = vi.fn();
      const Room = () => {
        useOnScreen(on);
        const page = useAssistantPage();
        const [element, setElement] = useState<HTMLElement | null>(null);
        const room = useMemo(() => ({ element, open: vi.fn(), close: vi.fn(), show }), [element]);
        useEffect(() => page?.beside(room), [page, room]);
        return <aside ref={setElement} />;
      };
      state.replies = [
        { text: null, toolCalls: [{ id: "r1", name: "read_article", input: {} }] },
        { text: null, toolCalls: [{ id: "c1", name: "change_article", input: { from: 2, text: "Too." } }] },
        says("Shorter."),
      ];
      renderWithProviders(
        <AssistantProvider>
          <Room />
        </AssistantProvider>,
      );
      const panel = await screen.findByTestId("assistant-beside");
      expect(screen.queryByTestId("add-by-asking-open")).toBeNull();
      ["Draft the next section", "Tighten a paragraph", "Other titles"].forEach((label, i) =>
        expect(offered()[i]).toContain(label),
      );
      await userEvent.click(within(panel).getByText("Tighten a paragraph"));
      await screen.findByText("Shorter.");
      expect(systemOf(0)).toContain("the article they are writing");
      const [draft] = articleDrafts(state.me);
      expect(draft).toMatchObject({ body: "One.\n\nTwo.", changes: [{ was: ["Two."], text: "Too." }] });
      await userEvent.click(screen.getByRole("button", { name: "See it in your article" }));
      expect(show).toHaveBeenCalledOnce();
    });

    it("sits beside a post being written: into an empty one, and only offered under one with words", async () => {
      const show = vi.fn();
      const Room = () => {
        const [draft] = usePostDrafts(state.me);
        const begun = !!draft;
        useOnScreen(useMemo(() => ({ kind: "draft", id: "p1", begun, posts: 1 }), [begun]));
        const page = useAssistantPage();
        const [element, setElement] = useState<HTMLElement | null>(null);
        const room = useMemo(() => ({ element, open: vi.fn(), close: vi.fn(), show }), [element]);
        useEffect(() => page?.beside(room), [page, room]);
        return <aside ref={setElement} />;
      };
      state.replies = [
        { text: null, toolCalls: [{ id: "d1", name: "draft_post", input: { text: "The last tram left early." } }] },
        says("It's in your post."),
        {
          text: null,
          toolCalls: [{ id: "c1", name: "change_post", input: { versions: ["Early again.", "It left early."] } }],
        },
        says("Shorter."),
      ];
      renderWithProviders(
        <AssistantProvider>
          <Room />
        </AssistantProvider>,
      );
      const panel = await screen.findByTestId("assistant-beside");
      expect(offered()).toEqual(["Help me start", "Find something to say"]);
      await userEvent.type(within(panel).getByTestId("add-by-asking-input"), "say the last tram left early{Enter}");
      await screen.findByText("It's in your post.");
      expect(systemOf(0)).toContain("a new post of theirs on the Create page");
      expect(postDrafts(state.me)[0]).toMatchObject({ id: "p1", text: "The last tram left early." });
      // It is on the page, so no card of the chat's own to publish it from.
      expect(within(panel).queryByRole("button", { name: /Publish/ })).toBeNull();
      await userEvent.click(within(panel).getByText("Make it shorter"));
      await screen.findByText("Shorter.");
      expect(postDrafts(state.me)[0]).toMatchObject({
        text: "The last tram left early.",
        offers: [{ post: 0, ways: [["Early again."], ["It left early."]] }],
      });
      expect(within(panel).getByText("2 suggestions to look at")).toBeTruthy();
      await userEvent.click(screen.getByRole("button", { name: "See it in your post" }));
      expect(show).toHaveBeenCalledOnce();
    });

    it("sits beside an event being made, and suggests beside what they have", async () => {
      const makes = { what: "event" as const, date: "2027-06-12", time: "21:30", zone: "Europe/Lisbon" };
      keepPostDraft(state.me, { id: "m1", text: "Tram night", people: [], makes });
      const show = vi.fn();
      const on: OnScreen = { kind: "making", what: "event", id: "m1", title: "Tram night", begun: true };
      const Room = () => {
        useOnScreen(on);
        const page = useAssistantPage();
        const [element, setElement] = useState<HTMLElement | null>(null);
        const room = useMemo(() => ({ element, open: vi.fn(), close: vi.fn(), show }), [element]);
        useEffect(() => page?.beside(room), [page, room]);
        return <aside ref={setElement} />;
      };
      state.replies = [
        {
          text: null,
          toolCalls: [{ id: "d1", name: "draft_event", input: { replaces: "m1", title: "Riding the 28 at night" } }],
        },
        says("Here's one."),
      ];
      renderWithProviders(
        <AssistantProvider>
          <Room />
        </AssistantProvider>,
      );
      const panel = await screen.findByTestId("assistant-beside");
      expect(
        await within(panel).findByText(/suggestions in your event. Nothing changes until you use one/),
      ).toBeTruthy();
      await userEvent.click(within(panel).getByText("A better title"));
      await screen.findByText("Here's one.");
      expect(postDrafts(state.me)[0]).toMatchObject({
        text: "Tram night",
        suggested: { text: "Riding the 28 at night" },
      });
      expect(within(panel).queryByRole("button", { name: /Publish/ })).toBeNull();
      expect(within(panel).getByText("1 suggestion to look at")).toBeTruthy();
      await userEvent.click(within(panel).getByRole("button", { name: "See it in your event" }));
      expect(show).toHaveBeenCalledOnce();
    });

    it("opens at its top on a small screen, where what to do is, and not at its end", async () => {
      const tall = vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(900);
      over(POST);
      await open();
      expect(screen.getByTestId("add-by-asking").scrollTop).toBe(0);
      tall.mockRestore();
    });

    it("offers to catch them up once the post has replies", async () => {
      over(POST);
      await open();
      const reply = { ...trams, id: "8".repeat(64), content: "Always.", tags: [["e", trams.id, "", "root"]] };
      act(() => void eventStore.add(reply as NostrEvent));
      await waitFor(() => expect(offered()).toEqual(["Catch me up", "Reply", "Quote", "Explain this"]));
      act(() => void eventStore.remove(reply as NostrEvent));
    });

    it("has its own for a person, a topic and a search", async () => {
      const { rerender } = over(PERSON);
      await open();
      expect(offered()).toEqual(["What do they post about?", "Write a post mentioning them"]);
      rerender(tree({ kind: "topic", tag: "trams" }));
      await waitFor(() => expect(offered()).toEqual(["What's being said?", "Write a post on this topic"]));
      rerender(tree({ kind: "search", query: "night trams", tab: "notes" }));
      await waitFor(() =>
        expect(offered()).toEqual(["Sum up these results", "Narrow it down", "Search something else"]),
      );
      await userEvent.click(screen.getByRole("button", { name: "Narrow it down" }));
      expect(screen.getByTestId("add-by-asking-input")).toHaveValue("Narrow these results to ");
      expect(state.asked).toHaveLength(0);
    });

    it("tells the model what it is only once something is said, and reads the rest when it is asked", async () => {
      state.replies = [
        { text: null, toolCalls: [{ id: "c1", name: "read_screen", input: {} }] } as ModelReply,
        drafting({ text: "Bo has it.", answers: other.id.slice(0, 8) }),
        says("Drafted."),
      ];
      screenRead.mockResolvedValue({ found: [{ event: other, author: "bo" }], total: 1 });
      over(POST);
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Explain this" }));
      await screen.findByText("Drafted.");
      expect(systemOf(0)).toContain("On their screen: alice's post");
      expect(screenRead).toHaveBeenCalledTimes(1);
      expect(JSON.stringify((state.asked[1] as { messages: unknown }).messages)).toContain("Night buses instead?");
      // What was read there can be answered by its id.
      expect(screen.getByTestId("answer-on")).toHaveTextContent("Night buses instead?");
    });

    it("attaches the post to reply to it, and is not said twice over", async () => {
      over(POST);
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Reply" }));
      expect(screen.getByTestId("assistant-attached")).toHaveTextContent("Replying to alice");
      expect(screen.queryByTestId("assistant-screen")).toBeNull();
      expect(screen.getByTestId("add-by-asking-input")).toHaveFocus();
    });

    it("is dropped with its ✕ until the page is another, and then nothing of it is told", async () => {
      state.replies = [says("Hello."), says("Hello again.")];
      const { rerender } = over(POST);
      const user = await open();
      await user.click(within(screen.getByTestId("assistant-screen")).getByRole("button", { name: /Leave .* out/ }));
      expect(screen.queryByTestId("assistant-screen")).toBeNull();
      expect(screen.getByTestId("assistant-welcome")).toHaveTextContent("What do you want to do?");
      await say(user, "hi");
      await screen.findByText("Hello.");
      expect(systemOf(0)).not.toContain("On their screen:");
      rerender(tree(PERSON));
      expect(await screen.findByTestId("assistant-screen")).toHaveTextContent("alice's profile");
    });

    it("follows them from page to page, and what was said keeps the page it was said of", async () => {
      state.replies = [says("About trams."), says("Still trams."), says("A driver.")];
      const { rerender } = over(POST);
      const user = await open();
      await say(user, "what is this?");
      await screen.findByText("About trams.");
      await say(user, "and?");
      await screen.findByText("Still trams.");
      // Going on, the page's buttons are small ones under its line.
      expect(offered()).toContain("Explain this");
      rerender(tree(PERSON));
      await screen.findByText("alice's profile");
      await say(user, "who is this?");
      await screen.findByText("A driver.");
      // Said over the first of each run, not over every one.
      expect(screen.getAllByTestId("assistant-said-on").map((p) => p.textContent)).toEqual([
        "On alice's post",
        "On alice's profile",
      ]);
      const told = JSON.stringify((state.asked[2] as { messages: unknown }).messages);
      expect(told).toMatch(/what is this\?.*alice's post.*who is this\?.*alice's profile/);
      expect(systemOf(2)).toContain("On their screen: alice's profile");
    });

    it("tried again after a failure, asks of the page it was said on, and says so once", async () => {
      state.replies = [
        () => {
          throw new Error("down");
        },
        says("About trams."),
      ];
      const { rerender } = over(POST);
      const user = await open();
      await say(user, "what is this?");
      const again = await screen.findByRole("button", { name: /Try again/ });
      rerender(tree(PERSON));
      await screen.findByText("alice's profile");
      await user.click(again);
      await screen.findByText("About trams.");
      const request = state.asked.at(-1) as { system: string; messages: { text?: string }[] };
      expect(request.system).toContain("On their screen: alice's post");
      expect(request.messages.at(-1)!.text!.match(/On their screen as they said this/g)).toHaveLength(1);
      expect(request.messages.at(-1)!.text).toContain("alice's post");
    });

    it("takes a reply picked on the page in place of the page, and lets go of it when the page changes", async () => {
      const { rerender } = over(POST);
      const user = userEvent.setup();
      await screen.findByTestId("add-by-asking-open");
      await user.click(screen.getByRole("button", { name: "Ask about bo's" }));
      expect(await screen.findByTestId("assistant-screen")).toHaveTextContent("bo's post");
      rerender(tree(PERSON));
      await waitFor(() => expect(screen.getByTestId("assistant-screen")).toHaveTextContent("alice's profile"));
    });

    it("with no AI set up still answers, in the box under the post, over the way to set one up", async () => {
      state.house = { status: "off" };
      over(POST);
      const user = await open();
      expect(offered()).toEqual(["Reply", "Quote"]);
      expect(screen.getByTestId("assistant-own-model")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Reply" }));
      expect(screen.getByTestId("answering")).toHaveTextContent(`reply ${trams.id}`);
      await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());
    });

    it("on a list's page offers to add to it, and to say what it holds", async () => {
      onListPage();
      const user = await open();
      expect(screen.getByTestId("assistant-screen")).toHaveTextContent("GitHub accounts");
      expect(offered()).toEqual(["Add to this list", "What's on it?"]);
      state.items = [listedItem("fiatjaf")] as never;
      state.replies = [
        { text: null, toolCalls: [{ id: "c1", name: "read_screen", input: {} }] } as ModelReply,
        says("One account."),
      ];
      await user.click(screen.getByRole("button", { name: "What's on it?" }));
      await screen.findByText("One account.");
      expect(JSON.stringify((state.asked[1] as { messages: unknown }).messages)).toContain('"holds":["fiatjaf"]');
    });
  });

  describe("for an answer being written where its post is read", () => {
    const helped = vi.fn();
    function PostPage() {
      const assistant = useAssistant();
      const on = { event: trams, author: "alice" };
      return (
        <>
          <button
            onClick={() =>
              void assistant
                ?.help({ how: "shorter", as: "reply", text: "until one, mostly", on }, new AbortController().signal)
                .then(helped, helped)
            }
          >
            Help
          </button>
          <button onClick={() => assistant?.open({ text: "until one", on: { as: "reply", post: on } })}>Chat</button>
        </>
      );
    }
    const page = () =>
      renderWithProviders(
        <AssistantProvider>
          <PostPage />
        </AssistantProvider>,
      );
    beforeEach(() => void helped.mockReset());

    it("asks Brainstorm AI's quick model for the words, and its model with tools for the chat", async () => {
      state.house = {
        status: "ready",
        model: "brainstorm-observer",
        agent: "brainstorm-chat-agent",
        quick: "brainstorm-chat",
      };
      page();
      await screen.findByTestId("add-by-asking-open");
      state.replies = [says("Until one."), says("They stop at one.")];
      await userEvent.click(screen.getByRole("button", { name: "Help" }));
      await waitFor(() => expect(helped).toHaveBeenCalledWith({ text: "Until one." }));
      expect(state.keys.at(-1)).toMatchObject({ model: "brainstorm-chat" });
      const user = await open();
      await say(user, "when do trams stop?");
      await screen.findByText("They stop at one.");
      expect(state.keys.at(-1)).toMatchObject({ model: "brainstorm-chat-agent" });
    });

    it("thinks longer when asked to, in the chat alone, until it's asked not to", async () => {
      state.house = {
        status: "ready",
        model: "brainstorm-observer",
        agent: "brainstorm-chat-agent",
        quick: "brainstorm-chat",
        reasoning: "brainstorm-chat-reasoning",
      };
      page();
      const user = await open();
      state.replies = [says("One."), says("Two."), says("Three.")];
      const toggle = screen.getByRole("button", { name: "Think longer" });
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      await user.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      await say(user, "why do trams stop?");
      await screen.findByText("One.");
      expect(state.keys.at(-1)).toMatchObject({ model: "brainstorm-chat-reasoning", instead: "brainstorm-observer" });
      await user.click(screen.getByRole("button", { name: "Think longer" }));
      await say(user, "and when?");
      await screen.findByText("Two.");
      expect(state.keys.at(-1)).toMatchObject({ model: "brainstorm-chat-agent" });
    });

    it("helps with the words from the person's own model, with the chat left shut", async () => {
      page();
      await screen.findByTestId("add-by-asking-open");
      expect(state.savedReads).toBe(0);
      state.replies = [says("Until one.")];
      await userEvent.click(screen.getByRole("button", { name: "Help" }));
      await waitFor(() => expect(helped).toHaveBeenCalledWith({ text: "Until one." }));
      expect(state.asked).toHaveLength(1);
      expect(screen.queryByTestId("assistant")).toBeNull();
      expect(listChats(ME)).toEqual([]);
    });

    it("waits to know which model is theirs, then says there is none", async () => {
      state.house = { status: "checking" };
      const { rerender } = page();
      await screen.findByTestId("add-by-asking-open");
      await userEvent.click(screen.getByRole("button", { name: "Help" }));
      expect(helped).not.toHaveBeenCalled();
      state.house = { status: "off" };
      rerender(
        <AssistantProvider>
          <PostPage />
        </AssistantProvider>,
      );
      await waitFor(() => expect(helped).toHaveBeenCalledWith({ setup: true }));
      expect(state.asked).toHaveLength(0);
    });

    it("goes on in the chat with the words so far in its box", async () => {
      page();
      await screen.findByTestId("add-by-asking-open");
      await userEvent.click(screen.getByRole("button", { name: "Chat" }));
      expect(await screen.findByTestId("assistant-attached")).toHaveTextContent("Replying to alice");
      expect(screen.getByTestId("add-by-asking-input")).toHaveValue("until one");
    });

    it("has its unfinished ones in the drafts tray, each opening at its post", async () => {
      keepAnswerDraft(ME, { as: "reply", on: { event: trams, author: "alice" }, text: "until one", people: [] });
      page();
      const launcher = await screen.findByTestId("add-by-asking-open");
      expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");
      await userEvent.click(launcher);
      await userEvent.click(await screen.findByTestId("assistant-drafts-open"));
      const row = screen.getByTestId("assistant-draft-open");
      expect(row).toHaveTextContent("Reply · alice");
      expect(row).toHaveTextContent("until one");
      await userEvent.click(row);
      expect(window.location.pathname).toMatch(/^\/e\//);
      await waitFor(() => expect(screen.queryByTestId("assistant")).toBeNull());
      expect(renderHook(() => useOpenAnswer()).result.current).toEqual({ on: trams.id, as: "reply" });
      act(() => closeAnswer());
    });
  });

  it("starts what is picked on the opening screen as a skill in the box, for the person to say the rest", async () => {
    anywhere();
    const user = await open();
    const box = screen.getByTestId("add-by-asking-input");
    await user.click(screen.getByRole("button", { name: /^Post/ }));
    expect(screen.getByTestId("assistant-skill")).toHaveTextContent("Post");
    expect(box).toHaveValue("");
    expect(box).toHaveAttribute("placeholder", "What is it about?");
    expect(box).toHaveFocus();
    // Which list, asked only of whoever wants one.
    expect(screen.queryByTestId("assistant-way")).toBeNull();
    await pickList(user);
    expect(screen.getAllByTestId("assistant-way")).toHaveLength(1);
    expect(state.asked).toHaveLength(0);
  });

  describe("a skill picked", () => {
    const pick = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
      await user.click(screen.getByRole("button", { name: "What I can do" }));
      await user.click(within(screen.getByTestId("assistant-slash")).getByText(name));
    };
    const box = () => screen.getByTestId("add-by-asking-input");
    const tag = () => screen.queryByTestId("assistant-skill");
    const askedAt = (n: number) => state.asked.at(n) as { system: string; messages: unknown };
    const sent = (n = 0) => JSON.stringify(askedAt(n).messages);

    it("goes with what is said, stays on it, and leaves the box clear for the next thing", async () => {
      state.replies = [says("Which day?"), says("Friday it is.")];
      anywhere();
      const user = await open();
      await pick(user, "Event");
      expect(tag()).toHaveTextContent("Event");
      expect(box()).toHaveAccessibleDescription(/Event/);
      await say(user, "a photo walk");
      await screen.findByText("Which day?");
      // The model has the skill whole, though nothing said would have found it.
      expect(sent()).toContain("a photo walk");
      expect(sent()).toMatch(/picked the skill .*Event/);
      expect(askedAt(0).system).toContain("An event is one draft_event");
      expect(screen.getByTestId("assistant-said-skill")).toHaveTextContent("Event");
      expect(tag()).toBeNull();
      expect(box()).toHaveAttribute("placeholder", "Ask or make anything");

      await say(user, "friday");
      await screen.findByText("Friday it is.");
      expect(screen.getAllByTestId("assistant-said-skill")).toHaveLength(1);
    });

    it("that needs nothing added is sent as it is", async () => {
      state.replies = [says("Trams.")];
      anywhere();
      const user = await open();
      expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();
      await pick(user, "Trending");
      expect(box()).toHaveAttribute("placeholder", "Ready to send");
      await user.keyboard("{Enter}");
      await screen.findByText("Trams.");
      expect(sent()).toContain("What's trending on Nostr today?");
      expect(screen.getByText("What's trending on Nostr today?")).toBeInTheDocument();
    });

    it("gives way to another, with what was typed kept", async () => {
      anywhere();
      const user = await open();
      await user.type(box(), "night trams");
      await pick(user, "Poll");
      await pick(user, "Event");
      expect(screen.getAllByTestId("assistant-skill")).toHaveLength(1);
      expect(tag()).toHaveTextContent("Event");
      expect(box()).toHaveValue("night trams");
    });

    it("comes off at its x, or at a second Backspace before the words, and never by clearing them", async () => {
      anywhere();
      const user = await open();
      await pick(user, "Event");
      await user.type(box(), "ab{Backspace}{Backspace}");
      expect(box()).toHaveValue("");
      expect(tag()).not.toHaveAttribute("data-going");
      await user.keyboard("{Backspace}");
      expect(tag()).toHaveAttribute("data-going");
      // Anything else is a change of mind.
      await user.keyboard("a");
      expect(tag()).not.toHaveAttribute("data-going");
      await user.keyboard("{Backspace}{Backspace}{Backspace}");
      expect(tag()).toBeNull();
      expect(box()).toHaveFocus();

      await pick(user, "Event");
      await user.click(screen.getByRole("button", { name: "Take off Event" }));
      expect(tag()).toBeNull();
      expect(box()).toHaveFocus();
    });

    it("is not lost where the box is cleared by holding Backspace down", async () => {
      anywhere();
      const user = await open();
      await pick(user, "Event");
      for (let i = 0; i < 5; i++) fireEvent.keyDown(box(), { key: "Backspace", repeat: true });
      expect(tag()).toHaveTextContent("Event");
    });

    it("goes again with what is tried again", async () => {
      state.replies = [
        () => {
          throw new Error("The model is busy.");
        },
        says("Which day?"),
      ];
      anywhere();
      const user = await open();
      await pick(user, "Event");
      await say(user, "a photo walk");
      await user.click(await screen.findByRole("button", { name: /try again/i }));
      await screen.findByText("Which day?");
      expect(askedAt(-1).system).toContain("An event is one draft_event");
    });
  });

  it("offers what it can do at a /, and starts it as a skill in the box", async () => {
    anywhere();
    const user = await open();
    const box = screen.getByTestId("add-by-asking-input");
    await user.type(box, "/");
    const menu = within(screen.getByTestId("assistant-slash"));
    expect(menu.getAllByRole("option").map((o) => o.getAttribute("data-slash"))).toEqual(
      expect.arrayContaining(["post", "reply", "comment", "quote", "search", "feed"]),
    );
    // Escape puts the menu away, and not the chat.
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("assistant-slash")).toBeNull();
    expect(screen.getByTestId("assistant")).toBeInTheDocument();
    await user.type(box, "/po{Enter}");
    expect(screen.getByTestId("assistant-skill")).toHaveTextContent("Post");
    expect(box).toHaveValue("");
    expect(state.asked).toHaveLength(0);
  });

  it("keeps every waiting draft in one tray, each opening at its card in its own chat", async () => {
    state.replies = [
      drafting({ text: "first words" }),
      says("One."),
      drafting({ text: "second words" }, "p2"),
      says("Two."),
    ];
    anywhere();
    const user = await ask("post one");
    await screen.findByText("One.");
    await user.click(screen.getByTestId("assistant-new-chat"));
    await say(user, "post two");
    await screen.findByText("Two.");
    await user.click(screen.getByTestId("assistant-drafts-open"));
    const rows = screen.getAllByTestId("assistant-draft-open");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("second words"),
      expect.stringContaining("first words"),
    ]);
    await user.click(rows[1]);
    expect(screen.queryByTestId("assistant-drafts")).toBeNull();
    expect(screen.getByTestId("assistant-post-says")).toHaveTextContent("first words");
  });

  it("takes a post it drafted to the Create page, and stops counting it", async () => {
    state.replies = [drafting({ text: "first words" }), says("One.")];
    anywhere();
    const user = await ask("post one");
    await screen.findByText("One.");
    await user.click(screen.getByRole("button", { name: "Open in Create" }));
    const [draft] = postDrafts(ME);
    expect(draft.text).toBe("first words");
    expect(window.location.pathname).toBe(`/create/${draft.id}`);
    const [chat] = listChats(ME);
    expect(loadConversation(ME, chat.id).posts ?? []).toEqual([]);
  });

  it("opens at a draft asked for from elsewhere, in the chat it is in", async () => {
    saveConversation(ME, "older", {
      entries: [
        { kind: "you", text: "say hi" },
        { kind: "post", key: "p9" },
      ],
      messages: [],
      drafts: [],
      posts: [{ key: "p9", text: "waiting words" }],
      added: {},
    });
    const Ask = () => {
      const assistant = useAssistant();
      return <button onClick={() => assistant?.open({ draft: { chat: "older", key: "p9" } })}>there</button>;
    };
    anywhere(<Ask />);
    await userEvent.click(await screen.findByRole("button", { name: "there" }));
    expect(await screen.findByTestId("assistant-post-says")).toHaveTextContent("waiting words");
  });

  it("has what was begun on the Create page in the tray too, each opening there", async () => {
    keepPostDraft(ME, { id: "one", text: "until one", then: ["and why"], people: [] });
    anywhere();
    await userEvent.click(await screen.findByTestId("add-by-asking-open"));
    await userEvent.click(await screen.findByTestId("assistant-drafts-open"));
    const row = screen.getByTestId("assistant-draft-open");
    expect(row).toHaveTextContent("Thread");
    expect(row).toHaveTextContent("until one");
    await userEvent.click(row);
    expect(window.location.pathname).toBe("/create/one");
  });

  describe("finding something to do", () => {
    const song = {
      id: "wavlake:1",
      title: "Swamp",
      by: "Abel Marlow",
      href: "https://wavlake.com/track/1",
      act: { do: "play", src: "https://a.test/1.mp3" },
      at: 0,
    };
    const finds = (things: unknown[]) =>
      thingsFound.mockImplementation(async (ask: unknown) => ({
        ask,
        things,
        feeds: [],
        more: false,
        href: "/?t=music",
      }));
    beforeEach(() => {
      thingsFound.mockReset();
    });

    it("shows what was asked for as cards to act on, beside the reply", async () => {
      finds([song]);
      state.replies = [
        { text: null, toolCalls: [{ id: "f1", name: "find_things", input: { what: "listen", words: "abel marlow" } }] },
        says("Here's Abel Marlow."),
      ];
      anywhere();
      await ask("I want to listen to Abel Marlow");
      await screen.findByText("Here's Abel Marlow.");
      expect(thingsFound).toHaveBeenCalledWith(
        { what: "listen", words: "abel marlow", fresh: false },
        expect.objectContaining({ userPubkey: ME }),
      );
      expect(screen.getByRole("button", { name: "Play Swamp" })).toBeInTheDocument();
    });

    it("looks for a book or a place on its list, as the Dictionary defines it", async () => {
      finds([song]);
      state.replies = [
        { text: null, toolCalls: [{ id: "f1", name: "find_things", input: { what: "books", words: "night trams" } }] },
        says("Here it is."),
      ];
      onListPage(booksList);
      await ask("find me the book night trams");
      await screen.findByText("Here it is.");
      const { listed } = thingsFound.mock.calls[0][1] as { listed: (what: string) => { headers: string[] } | null };
      expect(listed("books")?.headers).toContain(BOOKS);
    });

    it("browses from the opening screen without asking a model, which hears of it with the next thing said", async () => {
      finds([song]);
      state.replies = [says("It's his newest.")];
      anywhere();
      const user = await open();
      const row = within(screen.getByRole("group", { name: "Find" }));
      expect(row.getAllByRole("button").map((b) => b.textContent)).toEqual(["Listen", "Watch", "Read", "Shop", "Apps"]);
      await user.click(row.getByRole("button", { name: "Listen" }));
      expect(await screen.findByRole("button", { name: "Play Swamp" })).toBeInTheDocument();
      expect(screen.getByText("Something to listen to")).toBeInTheDocument();
      expect(state.asked).toHaveLength(0);

      await say(user, "tell me about it");
      await screen.findByText("It's his newest.");
      expect(JSON.stringify(state.asked[0])).toContain("Swamp");
    });

    it("says there is nothing where there is nothing, and that it couldn't look where it couldn't", async () => {
      finds([]);
      anywhere();
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Watch" }));
      expect(await screen.findByText("Nobody is live just now.")).toBeInTheDocument();
      await user.click(screen.getByTestId("assistant-new-chat"));
      thingsFound.mockImplementation(async () => {
        throw new Error("the search relay didn't answer");
      });
      await user.click(screen.getByRole("button", { name: "Shop" }));
      expect(await screen.findByText(/couldn't look just now/)).toBeInTheDocument();
    });

    it("has the rest of what it can do under More", async () => {
      anywhere();
      const user = await open();
      await user.click(within(screen.getByTestId("assistant-welcome")).getByRole("button", { name: "More" }));
      expect(within(screen.getByTestId("assistant-slash")).getByText("My feed")).toBeInTheDocument();
    });
  });

  it("reads the feed in the browser and shows its posts beside the reply", async () => {
    feedRead.mockResolvedValue({
      notes: [
        { event: feedNote("1", "Shipped a relay today"), author: "alice" },
        { event: feedNote("2", "Coffee time"), author: "bob" },
      ],
      follows: 2,
    });
    state.replies = [
      { text: null, toolCalls: [{ id: "f1", name: "read_feed", input: {} }] },
      says("Alice shipped a relay; Bob's having coffee."),
    ];
    anywhere();
    await ask("what's new?");
    await screen.findByText("Alice shipped a relay; Bob's having coffee.");
    expect(feedRead).toHaveBeenCalledWith(ME, { limit: 10 });
    expect(screen.getAllByTestId("feed-note-card").map((n) => n.textContent)).toEqual([
      "Shipped a relay today",
      "Coffee time",
    ]);
  });

  it("takes the person to the page a question is about, and stays open to say what to do there", async () => {
    state.replies = [
      { text: null, toolCalls: [{ id: "o1", name: "open_page", input: { page: "settings-messages" } }] },
      says("Your DM settings are under Messages: pick who goes straight to your chats."),
    ];
    anywhere();
    await ask("how do I change my DM settings?");
    await screen.findByText(/Your DM settings are under Messages/);
    await waitFor(() => expect(window.location.pathname + window.location.search).toBe("/settings?tab=messages"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("assistant-page")).toHaveTextContent("Opened Settings › Messages");
  });

  it("tells the model it may help with code, and shows code as code", async () => {
    state.replies = [says("Like this:\n```js\nconsole.log(1);\n```\nThat logs 1.")];
    anywhere();
    await ask("how do I log in js?");
    expect(await screen.findByTestId("assistant-reply-code")).toHaveTextContent("console.log(1);");
    const { system } = state.asked[0] as { system: string };
    expect(system).toContain("code in any language");
  });
});

describe("the Brainstorm Assistant, as it writes and when it's stopped", () => {
  type Live = { signal: AbortSignal; saying: (text: string) => void; waiting: (seconds: number | null) => void };
  beforeEach(() => {
    settingNow.mockReset();
    settingApply.mockReset();
    window.history.replaceState({}, "", "/");
  });

  /** A model that says this much, then goes on until it's stopped. */
  const writing = (text: string) => (live: Live) =>
    new Promise((_, reject) => {
      live.saying(text);
      live.signal.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")));
    });

  it("shows the reply as it's written, and keeps what was written when it's stopped", async () => {
    state.replies = [writing("Once upon a time")];
    anywhere();
    const user = await ask("tell me a story");
    expect(await screen.findByTestId("assistant-writing")).toHaveTextContent("Once upon a time");
    expect(screen.getByTestId("add-by-asking-working")).toHaveTextContent("Writing…");
    await user.click(screen.getByTestId("assistant-stop"));
    await waitFor(() => expect(screen.queryByTestId("add-by-asking-working")).toBeNull());
    expect(screen.queryByTestId("assistant-writing")).toBeNull();
    expect(screen.getByText("Once upon a time")).toBeInTheDocument();
    // Stopped is not failed: there is nothing to try again.
    expect(screen.queryByTestId("add-by-asking-error")).toBeNull();
  });

  it("changes no setting on its own once it's stopped: the change waits to be confirmed", async () => {
    settingNow.mockResolvedValue({ kind: "choice", value: "light" });
    state.replies = [
      {
        text: null,
        toolCalls: [{ id: "c", name: "change_setting", input: { setting: "theme", value: "dark" } }],
      },
      writing("It's"),
    ];
    anywhere();
    const user = await ask("dark mode please");
    await screen.findByTestId("assistant-writing");
    await user.click(screen.getByTestId("assistant-stop"));
    await waitFor(() => expect(screen.queryByTestId("add-by-asking-working")).toBeNull());
    expect(settingApply).not.toHaveBeenCalled();
    expect(screen.getByTestId("assistant-setting-confirm")).toBeInTheDocument();
  });

  it("stops the turn of a conversation that's deleted, and nothing of it comes back", async () => {
    let stopped = false;
    state.replies = [
      says("Hi."),
      (live: Live) => {
        live.signal.addEventListener("abort", () => (stopped = true));
        return writing("Once upon a time")(live);
      },
    ];
    anywhere();
    const user = await ask("hello");
    await screen.findByText("Hi.");
    await say(user, "tell me a story");
    await screen.findByTestId("assistant-writing");
    await user.click(screen.getByTestId("assistant-chats"));
    await user.click(await screen.findByTestId("assistant-chat-delete"));
    await user.click(screen.getByTestId("assistant-chat-delete"));
    expect(stopped).toBe(true);
    await waitFor(() => expect(screen.queryByTestId("add-by-asking-working")).toBeNull());
    expect(screen.queryByText("Once upon a time")).toBeNull();
    expect(Object.values({ ...localStorage }).some((kept) => String(kept).includes("tell me a story"))).toBe(false);
  });

  it("says it's waiting for a busy Brainstorm AI", async () => {
    state.replies = [
      (live: Live) => {
        live.waiting(30);
        return new Promise(() => {});
      },
    ];
    anywhere();
    await ask("hello");
    await waitFor(() =>
      expect(screen.getByTestId("add-by-asking-working")).toHaveTextContent(
        "Brainstorm AI is busy. Trying again in 30 seconds…",
      ),
    );
  });
});

describe("the Brainstorm Assistant, changing settings", () => {
  beforeEach(() => {
    settingNow.mockReset();
    settingApply.mockReset();
    settingApply.mockResolvedValue({ ok: true });
    window.history.replaceState({}, "", "/");
  });

  it("makes a device change as the reply is shown, and undoes it", async () => {
    settingNow.mockResolvedValue({ kind: "choice", value: "light" });
    state.replies = [
      { text: null, toolCalls: [{ id: "s1", name: "change_setting", input: { setting: "theme", value: "dark" } }] },
      says("Dark it is."),
    ];
    anywhere();
    const user = await ask("dark mode please");
    await screen.findByText("Dark it is.");
    await waitFor(() => expect(settingApply).toHaveBeenCalledTimes(1));
    expect(settingApply.mock.calls[0][0]).toMatchObject({ setting: "theme", from: "light", to: "dark" });
    const card = within(screen.getByTestId("assistant-setting"));
    expect(card.getByTestId("assistant-setting-choice")).toHaveTextContent("Light → Dark");
    await user.click(card.getByTestId("assistant-setting-undo"));
    await waitFor(() => expect(settingApply).toHaveBeenCalledTimes(2));
    expect(settingApply.mock.calls[1][0]).toMatchObject({ setting: "theme", from: "dark", to: "light" });
    expect(await card.findByText("Undone.")).toBeInTheDocument();
  });

  it("holds a signed list's change for the person, shows it before and after, and signs it once confirmed", async () => {
    settingNow.mockResolvedValue({ kind: "list", values: ["wss://nos.lol/"] });
    state.replies = [
      {
        text: null,
        toolCalls: [
          { id: "s1", name: "change_setting", input: { setting: "dm-inbox-relays", add: ["wss://auth.nostr1.com"] } },
        ],
      },
      says("Confirm it on the card."),
      says("Noted."),
    ];
    anywhere();
    const user = await ask("add auth.nostr1.com to my inbox relays");
    await screen.findByText("Confirm it on the card.");
    // Nothing is signed until the person says so.
    expect(settingApply).not.toHaveBeenCalled();
    expect(screen.getByTestId("assistant-waiting")).toHaveTextContent("1");
    const card = within(screen.getByTestId("assistant-setting"));
    expect(card.getByTestId("assistant-setting-after")).toHaveTextContent(
      "Afterwards: wss://nos.lol/, wss://auth.nostr1.com/",
    );
    settingApply.mockResolvedValue({ ok: true, after: ["wss://nos.lol/", "wss://auth.nostr1.com/"] });
    await user.click(card.getByTestId("assistant-setting-confirm"));
    expect(settingApply.mock.calls[0][0]).toMatchObject({
      setting: "dm-inbox-relays",
      add: ["wss://auth.nostr1.com/"],
    });
    expect(await card.findByText("Changed.")).toBeInTheDocument();

    // The model hears it was made with the next thing said.
    await user.type(screen.getByLabelText("Message the assistant"), "thanks{Enter}");
    await screen.findByText("Noted.");
    const last = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
    expect(last.text).toContain("these settings changes stand otherwise than you were told");
    expect(last.text).toContain('"now":"made"');
  });

  it("leaves it as it was when the person declines", async () => {
    settingNow.mockResolvedValue({ kind: "choice", value: "default" });
    state.replies = [
      {
        text: null,
        toolCalls: [{ id: "s1", name: "change_setting", input: { setting: "trust-preset", value: "strict" } }],
      },
      says("Confirm to switch to Strict."),
    ];
    anywhere();
    const user = await ask("make my trust strict");
    await screen.findByText("Confirm to switch to Strict.");
    await user.click(screen.getByTestId("assistant-setting-decline"));
    expect(await screen.findByText("Nothing changed.")).toBeInTheDocument();
    expect(settingApply).not.toHaveBeenCalled();
  });
});
