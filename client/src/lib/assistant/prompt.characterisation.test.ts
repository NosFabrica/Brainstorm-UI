/**
 * What the Assistant's model is told before anything is said: the system prompt and every tool's
 * definition, for the ways the drawer offers them. Recorded in prompt.snapshot.md beside
 * this file before the chat's tools and rules moved into one registry
 * (docs/assistant/ASSISTANT-ARCHITECTURE.md): the file is the contract a move keeps. A change to
 * it is a change to what every model call carries, and what each call costs the reader's plan:
 * review the diff, then update it on purpose with `-u`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { assistantTurn, type TurnDeps, type ModelRequest } from "@/lib/assistant";
import type { RelayBench } from "@/lib/assistant/relays/tools";
import { BOOKS, LISTS } from "@/test/assistantEval/fixtures";

type Listed = { id: string; tags: string[][] };

/** What the model is asked first, for these deps: the turn ends on the model's first word. */
async function firstAsk(over: Partial<TurnDeps<Listed>>): Promise<ModelRequest> {
  let asked: ModelRequest | null = null;
  await assistantTurn([], "hi", {
    model: async (request) => {
      asked = request;
      return { text: "ok", toolCalls: [] };
    },
    lists: [],
    tail: () => "t",
    ...over,
  });
  return asked!;
}

/** The drawer's offer, as it is made today (components/items/assistant/AssistantDrawer). */
const EVERYTHING: Partial<TurnDeps<Listed>> = {
  lists: LISTS,
  posting: true,
  pages: true,
  feed: async () => ({ notes: [], follows: 0 }),
  settings: async () => ({ kind: "choice", value: "" }),
  search: { run: async () => ({ found: [], more: false }) },
  relays: { me: "a".repeat(64) } as RelayBench,
  events: {
    me: "a".repeat(64),
    read: { request: async () => Promise.reject(new Error("not here")), from: async () => [] },
  },
  voice: { posts: async () => ["gm, coffee first", "rain again"] },
};

const CONFIGS: [string, Partial<TurnDeps<Listed>>][] = [
  ["Everything the drawer offers, a list on screen", { ...EVERYTHING, here: BOOKS }],
  // Where replies, comments and quotes are on (config/featureFlags): staging, and not yet the public site.
  [
    "Everything the drawer offers, with answering switched on",
    {
      ...EVERYTHING,
      here: BOOKS,
      answering: {
        allows: { reply: true, comment: true, quote: true },
        threads: true,
        post: async () => null,
        people: async () => [],
        held: () => undefined,
      },
      making: {
        allows: { event: true, poll: true },
        zone: "Europe/Lisbon",
        now: () => Date.parse("2026-12-23T12:00:00Z") / 1000,
        held: () => undefined,
      },
      voice: { ...EVERYTHING.voice!, articles: async () => ["# Night trams\n\nI asked at the depot."] },
      articles: {
        here: null,
        begun: () => [{ id: "a1", title: "Night trams", subtitle: "", body: "One.", topics: [], at: 1 }],
        keep: () => true,
        tidy: async (text) => text,
        newId: () => "a2",
      },
      notices: async () => ({ shown: [], more: 0, others: 0 }),
      health: async () => ({ checks: [], at: 0 }),
      search: { ...EVERYTHING.search!, kept: async () => ({ locked: false, searches: [] }) },
      find: async (ask) => ({ ask, things: [], feeds: [], more: false, href: "/" }),
      saves: async () => ({
        ask: { what: "read", words: "", fresh: false, saved: true },
        things: [],
        feeds: [],
        more: false,
        href: "/saved",
      }),
      going: async () => ({
        ask: { what: "events", words: "", fresh: false, mine: true },
        things: [],
        feeds: [],
        more: false,
        href: "/",
      }),
    },
  ],
  // Where acting on people and posts is on (config/featureFlags): staging, and not yet the public site.
  [
    "Everything the drawer offers, with actions switched on",
    {
      ...EVERYTHING,
      here: BOOKS,
      acting: {
        me: "f".repeat(64),
        allows: ["follow", "unfollow", "mute", "unmute", "report", "repost", "react"],
        who: async () => [],
        post: async () => null,
        inThread: async () => [],
        seen: async () => [],
        standing: async () => ({ already: new Set<string>() }),
      },
    },
  ],
  // Where proposing any event is on (config/featureFlags): staging, and not yet the public site.
  [
    "Everything the drawer offers, with signing any event switched on",
    {
      ...EVERYTHING,
      here: BOOKS,
      events: {
        ...EVERYTHING.events!,
        write: { newest: async () => null, relay: (url) => url, held: () => undefined },
      },
    },
  ],
  // Where screens are on (config/featureFlags): staging, and not yet the public site.
  [
    "Everything the drawer offers, with screens switched on",
    {
      ...EVERYTHING,
      here: BOOKS,
      screens: {
        run: async () => Promise.reject(new Error("not here")),
        recall: () => undefined,
        here: () => [],
        kept: () => [],
      },
    },
  ],
  ["Everything but lists (the Dictionary holds none)", { ...EVERYTHING, lists: [] }],
  ["Lists alone", { lists: LISTS }],
  // Beside a post being written on the Create page (lib/assistant/posts/onPage).
  [
    "A post being written on screen, and posting",
    {
      posting: true,
      onPage: {
        id: "p1",
        now: () => ({ texts: ["The last tram left early."], people: [], fixed: 0, offers: [] }),
        keep: () => true,
      },
    },
  ],
  // Over a page that says what it shows (lib/assistant/screen): what every other offer gains by it.
  [
    "A topic's page on screen, and posting",
    {
      posting: true,
      screen: { on: { kind: "topic", tag: "trams" }, read: async () => ({ found: [], total: 0 }) },
    },
  ],
];

function recorded(name: string, request: ModelRequest): string {
  const tools = request.tools.map((t) => JSON.stringify(t));
  const size = request.system.length + tools.reduce((n, t) => n + t.length, 0);
  return [
    `## ${name}`,
    "",
    `${request.system.length} characters of system prompt, ${size - request.system.length} of tools (${request.tools.length}): ${size} in all.`,
    "",
    "### System prompt",
    "",
    "````text",
    request.system,
    "````",
    "",
    "### Tools",
    "",
    ...request.tools.map((t, i) => `- \`${t.name}\` (${tools[i].length} characters)`),
    "",
    "````json",
    JSON.stringify(request.tools, null, 2),
    "````",
    "",
  ].join("\n");
}

describe("what the Assistant's model is told before anything is said", () => {
  // The prompt says what day it is: recorded on one day, so the record holds on every other.
  beforeEach(() => vi.useFakeTimers({ now: new Date(2026, 0, 1, 12), toFake: ["Date"] }));
  afterEach(() => vi.useRealTimers());
  it("is as recorded, for each way the drawer offers its tools", async () => {
    const parts: string[] = [];
    for (const [name, over] of CONFIGS) parts.push(recorded(name, await firstAsk(over)));
    await expect(
      ["# What the Assistant's model is told", "", "Written by prompt.characterisation.test.ts.", "", ...parts].join(
        "\n",
      ),
    ).toMatchFileSnapshot("./prompt.snapshot.md");
  });
});
