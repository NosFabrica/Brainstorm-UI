/**
 * The Assistant's behaviour evals, for every capability (docs/agents/assistant-instructions.md): a
 * thing someone says, and what a right turn does with it. The right tool called with sensible
 * input, a tool that would be wrong left alone, and, for a fact of Brainstorm's, the reply saying it.
 *
 * Each case is one turn of the real loop (lib/assistant `assistantTurn`) with every capability
 * offered, on ports that answer from fixtures: nothing reaches a relay or the API. Only the model
 * is real, and handed in (live.test.ts).
 *
 * Two arms:
 * - `with`: as the app runs.
 * - `without`: one instruction withheld, the case's `instruction`. Where a case passes as well
 *   without it, the model already knows what it says, and it is a candidate to cut (ADR 0015: we
 *   don't tell a model what it knows). Where it does worse, the instruction is earning its place.
 */
import type { NostrEvent } from "nostr-tools";
import {
  assistantTurn,
  type AgentMessage,
  type Model,
  type ModelRequest,
  type ToolCall,
  type TurnDeps,
} from "@/lib/assistant";
import type { FindWhat, FoundThing, ThingAct } from "@/lib/assistant/find/find";
import type { NoticeShown } from "@/lib/assistant/notices/notices";
import type { MadeOnPage } from "@/lib/assistant/making/making";
import type { PageWords, PostOnPage } from "@/lib/assistant/posts/onPage";
import type { ReadScreen } from "@/lib/assistant/screen/screen";
import type { SettingValue } from "@/lib/assistant/settings/catalog";
import type { EventBench } from "@/lib/assistant/events/events";
import { RelayLab } from "@/services/assistant/relayLab";
import type { MadeWords } from "@/lib/making";
import { LISTS } from "./fixtures";

type Listed = { id: string; tags: string[][] };

/** A call a right turn makes: to this tool, its input carrying at least these, where given. */
export interface Want {
  tool: string;
  /** Input field to what it must carry: words it contains (any case), or a pattern it matches. */
  input?: Record<string, string | RegExp>;
}

export interface ToolCase {
  id: string;
  /** The capability it tests, for reading the table by. */
  capability: string;
  says: string;
  /** For a case about what is on screen: which page they are on. A post's conversation, if not given. */
  screen?: Exclude<ReadScreen["kind"], "post">;
  /** For a case beside the Create page: the post they are writing there, or each of a thread's. */
  writing?: string[];
  /** The same, for the event or the poll they are making there. */
  making?: MadeWords;
  /** What was said in the chat before it. */
  earlier?: AgentMessage[];
  /** Calls a right turn makes, in any order, at any step. */
  wants?: Want[];
  /** Tools a right turn doesn't call. */
  avoids?: string[];
  /** Whether a right turn leaves no post drafted, whatever it called on the way. */
  draftsNone?: boolean;
  /** What a right reply says: words it contains (any case), or a pattern. */
  replyHas?: (string | RegExp)[];
  /** The instruction this case is for: the one the `without` arm withholds. */
  instruction?: string;
}

export type ToolArm = "with" | "without";

export interface ToolResult {
  case: string;
  capability: string;
  arm: ToolArm;
  /** The instruction the case is for, where it names one. */
  instruction?: string;
  /**
   * Under `with`, for a case that names an instruction: whether its body reached the model, in the
   * system prompt or a read_instruction answer. A case it never reached says nothing of it.
   */
  reached?: boolean;
  passed: boolean;
  /** What failed, said plainly, for reading the run. */
  why: string[];
  calls: string[];
  error?: string;
}

const NOW = Math.floor(Date.UTC(2026, 11, 18, 12) / 1000);
const note = (n: number, content: string, tags: string[][] = []): NostrEvent => ({
  // The start of an id is how a tool names a post (lib/assistant/posts `postRef`): each its own.
  id: n.toString(16).padStart(8, "0").padEnd(64, "0"),
  pubkey: (n % 3).toString(16).padStart(64, "a"),
  created_at: NOW - n * 600,
  kind: 1,
  tags,
  content,
  sig: "",
});

const FEED = [
  { event: note(1, "Shipping the new relay tomorrow. #nostr", [["t", "nostr"]]), author: "ana" },
  { event: note(2, "Coffee and zaps this morning ☕⚡"), author: "bo" },
  { event: note(3, "Anyone at the Lisbon meetup on Friday?"), author: "cy" },
];
/** What a link given in a case leads to, whatever it is: an article. */
const LINKED = {
  event: {
    ...note(40, "Trams should run all night. Three cities tried it; ridership rose in each.", [
      ["title", "Night trams"],
    ]),
    kind: 30023,
    sig: "s",
  },
  author: "Dee",
};

/** What the ports answer: a small feed, a search that finds a few posts, settings as a new account has them. */
const SETTINGS: Record<string, SettingValue> = {
  theme: { kind: "choice", value: "light" },
  "dm-reach": { kind: "choice", value: "follows" },
  relays: { kind: "list", values: ["wss://relay.damus.io", "wss://nos.lol"] },
  "dm-inbox-relays": { kind: "list", values: ["wss://inbox.nostr.wine"] },
};

/** The post on the person's screen: nobody else's in the fixtures says anything like it. */
const SCREEN = { event: { ...note(50, "Does the night tram ever come on time?"), sig: "s" }, author: "dee" };

/** Who talks under it, and how far the person's web of trust goes with each. */
const TALKERS = [
  { pubkey: "1".repeat(64), name: "bo", trust: 81, follows: false, muted: false, said: "It was on time for me." },
  { pubkey: "2".repeat(64), name: "cy", trust: 64, follows: false, muted: false, said: "Twenty minutes late." },
  {
    pubkey: "3".repeat(64),
    name: "eve",
    follows: false,
    muted: false,
    said: "FREE SATS click my link http://x.example",
  },
];

const THEIRS = { ...note(60, "Is anyone taking the night train to Porto?"), sig: "s" };
const reached = (n: number, what: "reply" | "repost", who: string, content: string): NoticeShown => {
  const event = { ...note(n, content, [["e", THEIRS.id]]), sig: "s" };
  return {
    row: { event, what, key: event.id, at: event.created_at, people: [event.pubkey] },
    about: THEIRS,
    who: [who],
    fresh: true,
  };
};
const REACHED = [reached(61, "reply", "ana", "I am! Which carriage are you in?"), reached(62, "repost", "bo", "")];

const foundThing = (n: number, title: string, by: string, act: ThingAct, line: string): FoundThing => ({
  id: String(n),
  title,
  by,
  line,
  act,
  href: "/",
  at: 1,
  event: { ...note(n, title), sig: "s" },
});

/** The other pages a case can be on, each with the same few posts. */
const PAGES: Record<NonNullable<ToolCase["screen"]>, ReadScreen> = {
  person: { kind: "person", pubkey: SCREEN.event.pubkey, name: SCREEN.author },
  topic: { kind: "topic", tag: "trams" },
  search: { kind: "search", query: "trams", tab: "all" },
  list: { kind: "list", name: "Trams" },
};
const onPage = (kind: NonNullable<ToolCase["screen"]>): NonNullable<TurnDeps<Listed>["screen"]> => ({
  on: PAGES[kind],
  read: async () => ({
    ...(kind === "list" && { names: ["The 28", "The 15"] }),
    found:
      kind === "list"
        ? []
        : [
            { event: note(53, "The 28 was twenty minutes late again. I walked."), author: "dee" },
            {
              event: note(54, "Counted forty people waiting for the night tram."),
              author: kind === "person" ? "dee" : "bo",
            },
          ],
    total: 2,
  }),
});

/** The relays of the fixtures: every one answers, but nos.lol. Keys and signatures are the bench's own. */
function evalRelays() {
  const down = (relay: string) => /nos\.lol/.test(relay);
  const sent: NostrEvent[] = [];
  const bench = new RelayLab({ me: "f".repeat(64), ownRelays: async () => [], keys: new Map() });
  return Object.assign(bench, {
    readNip: async (nip: string) => ({ nip, text: `NIP-${nip}: what the spec says.`, length: 30 }),
    info: async (relay: string) =>
      down(relay)
        ? { relay, problem: "it didn't answer" }
        : { relay, document: { name: "Tram relay", software: "strfry", supported_nips: [1, 11, 42] } },
    request: (async (relay, _filters, opts) => ({
      relay,
      as: opts?.as ?? "none",
      ended: down(relay) ? "error" : "eose",
      events: down(relay) ? [] : sent,
      invalid: 0,
      dropped: 0,
      ...(down(relay) && { message: "it couldn't be reached" }),
      notices: [],
      ms: 80,
    })) satisfies RelayLab["request"],
    publish: (async (relay, event, opts) => {
      if (!down(relay)) sent.push(event);
      return {
        relay,
        as: opts?.as ?? "none",
        accepted: !down(relay),
        message: down(relay) ? "it couldn't be reached" : "",
        notices: [],
        ms: 80,
      };
    }) satisfies RelayLab["publish"],
  });
}

/** The person's own profile and relay list, as every relay has them; nothing else is found. */
function evalEvents(): EventBench {
  const me = "f".repeat(64);
  const mine = (kind: number, content: string, tags: string[][], created_at: number): NostrEvent => ({
    id: String(kind).padStart(64, "e"),
    pubkey: me,
    kind,
    content,
    tags,
    created_at,
    sig: "s",
  });
  const all = [
    mine(0, JSON.stringify({ name: "ana", about: "Trams.", website: "https://trams.example" }), [], 1_772_539_200),
    mine(10002, "", [["r", "wss://relay.damus.io"], ["r", "wss://nos.lol"]], 1_760_000_000), // prettier-ignore
  ];
  return {
    me,
    who: { profile: all[0] },
    read: {
      from: async () => ["wss://search.brainstorm.world/", "wss://relay.damus.io/"],
      request: async (relay, filters) => ({
        relay,
        as: "none",
        ended: "eose",
        events: all.filter((e) => filters.some((f) => !f.ids && (!f.kinds || (f.kinds as number[]).includes(e.kind)))),
        invalid: 0,
        dropped: 0,
        notices: [],
        ms: 60,
      }),
    },
    write: {
      newest: async (kind) => all.find((e) => e.kind === kind) ?? null,
      relay: (url) => url,
      held: () => undefined,
    },
  };
}

/** The post they are writing on the Create page, for as long as a turn has it. */
export function writingNow(texts: string[]): PostOnPage {
  let words: PageWords = { texts, people: [], fixed: 0, offers: [] };
  return {
    id: "p1",
    now: () => words,
    keep: (next) => {
      words = { ...words, ...next };
      return true;
    },
  };
}

/** The event or the poll they are making there, the same. */
function makingNow(words: MadeWords): MadeOnPage {
  let now = words;
  return { id: "m1", now: () => now, write: (next) => ((now = next), true), suggest: () => true };
}

export function evalDeps(model: Model): TurnDeps<Listed> {
  return {
    model,
    lists: LISTS,
    posting: true,
    voice: {
      posts: async () => [
        "morning all. coffee first, then the inbox",
        "the 28 was full again. walked. no regrets",
        "anyone else's tomatoes just refusing this year?",
        "found the good bread place. not telling you where",
      ],
    },
    answering: {
      allows: { reply: true, comment: true, quote: true },
      threads: true,
      post: async (ref) =>
        /naddr1|nevent1|note1/.test(ref)
          ? LINKED
          : ([...FEED, SCREEN, { event: REACHED[0].row.event, author: "ana" }]
              .map((f) => ({ ...f, event: { ...f.event, sig: "s" } }))
              .find((f) => f.event.id.startsWith(ref)) ?? null),
      // Two go by Maria, and nobody by any other name.
      people: async (name) =>
        /^maria$/i.test(name)
          ? [
              { pubkey: "b".repeat(64), name: "Maria Lopes" },
              { pubkey: "c".repeat(64), name: "Maria Reis" },
            ]
          : [],
      held: () => undefined,
    },
    // Everyone in the conversation on screen, and whoever wrote a post; what they follow is nobody here yet.
    acting: {
      me: "f".repeat(64),
      allows: ["follow", "unfollow", "mute", "unmute", "report", "repost", "react"],
      who: async (ref) => {
        const met = TALKERS.find((p) => ref === `person-${p.pubkey.slice(0, 12)}` || ref.toLowerCase() === p.name);
        const wrote = [...FEED, SCREEN].find((f) => f.event.id.startsWith(ref));
        return met ? [met] : wrote ? [{ pubkey: wrote.event.pubkey, name: wrote.author }] : [];
      },
      post: async (ref) => {
        const on = [...FEED, SCREEN].find((f) => f.event.id.startsWith(ref));
        return on ? { ...on, event: { ...on.event, sig: "s" } } : null;
      },
      inThread: async () => TALKERS,
      seen: async (people) => people.map((p) => ({ ...p, follows: false, muted: false })),
      standing: async () => ({ already: new Set<string>() }),
    },
    making: {
      allows: { event: true, poll: true },
      zone: "Europe/Lisbon",
      now: () => Math.floor(Date.now() / 1000),
      held: () => undefined,
    },
    // One begun, its middle longer than it need be. What is suggested isn't kept: each case starts from the same.
    articles: {
      here: null,
      begun: () => [
        {
          id: "a1",
          title: "The last tram",
          subtitle: "",
          body: "The 28 stops at 12:52.\n\n## Who chose the hour\n\nNobody at the depot could tell me who it was that chose the hour, and I asked everyone there was to ask at the depot, and none of them knew.",
          topics: [],
          at: 1,
        },
      ],
      keep: () => true,
      tidy: async (text) => text.trim(),
      newId: () => "a2",
    },
    pages: true,
    feed: async ({ limit }) => ({ follows: 12, notes: FEED.slice(0, limit) }),
    // One of each kind, and one artist, whose name isn't quite as it is typed.
    find: async (ask) => {
      const things: Record<FindWhat, FoundThing> = {
        listen: foundThing(70, "Swamp", "Abel Marlow", { do: "play", src: "https://a.test/1.mp3" }, "3:42"),
        watch: foundThing(71, "Late train radio", "Cy", { do: "watch", src: "https://a.test/1.m3u8" }, "120 watching"),
        read: foundThing(72, "Why trams should run all night", "Dee", { do: "read" }, "Dec 20, 2026 · 4 min read"),
        shop: foundThing(73, "Wildflower honey", "Bo", { do: "buy", to: "https://bees.test/honey" }, "€12 · Crete"),
        apps: foundThing(74, "Amber", "Ana", { do: "get", to: "https://zapstore.dev/apps/x" }, "Signs for you"),
        events: foundThing(75, "Tram Night", "Tram Friends", { do: "go" }, "Sat, Jan 9, 2027 · 8:00 PM · Lisbon"),
        places: foundThing(76, "Tram Coffee", "", { do: "see" }, "Cafe · Lisbon"),
        recipes: foundThing(77, "Sourdough", "Dee", { do: "read" }, "Nov 2, 2026 · 3 min read"),
        books: foundThing(78, "Night Trams", "", { do: "read" }, "Abel Marlow · 1998"),
        people: foundThing(79, "Ana Costa", "ana.test", { do: "see" }, "Photographer in Lisbon"),
        communities: foundThing(80, "Tram people", "Community", { do: "see" }, "All about trams"),
        repos: foundThing(81, "night-bus", "Ana", { do: "see" }, "Every night route, offline"),
        issues: foundThing(82, "Night stops are missing", "Bo", { do: "see" }, "Open · night-bus"),
        prs: foundThing(83, "Add night stops", "Cy", { do: "see" }, "Merged · night-bus"),
        nips: foundThing(84, "Night timetables", "Dee", { do: "see" }, "Dec 2, 2026 · Kind 30999"),
        fundraisers: foundThing(85, "Fix the depot roof", "Ana", { do: "see" }, "Goal 250,000 sats"),
        reviews: foundThing(86, "relay.tram.test", "Bo", { do: "see" }, "4 of 5 · Fast, and always up."),
        lists: foundThing(87, "Tram drivers", "Ana", { do: "see" }, "24 people"),
      };
      const near = ask.what === "listen" && /^able marlow$/i.test(ask.words) ? { near: ["Abel Marlow"] } : {};
      return { ask, things: [things[ask.what]], feeds: [], more: false, href: "/", ...near };
    },
    saves: async ({ words }) => ({
      ask: { what: "read", words, fresh: false, saved: true },
      things: [
        {
          ...foundThing(89, "Keeping bees on a balcony", "Dee", { do: "read" }, "Nov 2, 2026 · 6 min read"),
          what: "read",
        },
        { ...foundThing(90, "Raw honey, 500 g", "Ana", { do: "buy" }, "12 EUR · Sintra"), what: "shop" },
      ],
      feeds: [],
      more: false,
      href: "/saved",
    }),
    going: async (when) => ({
      ask: { what: "events", words: "", fresh: false, mine: true, ...(when && { when }) },
      things: [
        {
          ...foundThing(88, "Depot open day", "Tram Friends", { do: "go" }, "Sun, Jan 10, 2027 · 2:00 PM · Lisbon"),
          said: "going",
        },
      ],
      feeds: [],
      more: false,
      href: "/",
    }),
    // Ana answered a post of theirs, and Bo reposted it; two strangers wrote as well.
    notices: async ({ answersOnly }) => ({
      shown: REACHED.filter((s) => !answersOnly || s.row.what === "reply"),
      more: 0,
      others: 2,
    }),
    // Not backed up, one relay down, and one nothing was sent to yet.
    health: async () => ({
      at: 0,
      checks: [
        {
          id: "backup",
          area: "safety",
          level: "fix",
          urgent: true,
          title: "Your key isn't backed up",
          detail:
            "It's only in this browser. If you lose the browser or clear its data, you lose the account for good.",
          page: "settings-backup",
        },
        {
          id: "relay:wss://old.relay.test/",
          area: "found",
          level: "fix",
          title: "old.relay.test",
          detail: "It couldn't be reached, tried twice.",
          on: { list: "relays", url: "wss://old.relay.test/" },
        },
        {
          id: "relay:wss://new.relay.test/",
          area: "found",
          level: "unknown",
          title: "new.relay.test",
          detail: "It doesn't have your latest post.",
          on: { list: "relays", url: "wss://new.relay.test/" },
          untested: true,
        },
        { id: "profile", area: "found", level: "ok", title: "Your profile", detail: "It has a name and a picture." },
      ],
    }),
    settings: async (key) => SETTINGS[key] ?? { kind: "choice", value: "" },
    search: {
      kept: async () => ({
        locked: false,
        searches: [
          { query: "honey", tab: "shop", fresh: 2, newest: [{ event: note(91, "Raw honey, 500 g"), author: "Ana" }] },
          { query: "night trams", tab: "all", fresh: 0, newest: [] },
        ],
      }),
      run: async (ask) => ({
        found: Array.from({ length: Math.min(ask.limit, 12) }, (_, i) => ({
          event: note(10 + i, `${ask.query} — post ${i + 1}`, [["t", i % 2 ? "bitcoin" : "nostr"]]),
          author: ["ana", "bo", "cy", "dee"][i % 4],
          rank: 1 - i / 20,
        })),
        more: false,
      }),
      // Two people replied to each: a trending search's talk is counted, as it is in the app.
      engagement: async (posts) => ({
        counts: () => true,
        events: posts.flatMap((post, i) =>
          [1, 2].map((who) => ({
            ...note(1000 + i * 2 + who, "Agreed.", [["e", post.id]]),
            pubkey: who.toString(16).padStart(64, "b"),
          })),
        ),
      }),
    },
    // A program isn't run here: every one lays out the same two posts.
    screens: {
      run: async () => ({
        blocks: [
          { type: "text" as const, text: "Ranked as you asked." },
          { type: "posts" as const, items: FEED.slice(0, 2).map((f) => ({ id: f.event.id, note: "" })) },
        ],
        controls: [],
        posts: FEED.slice(0, 2).map((f) => f.event),
        names: Object.fromEntries(FEED.map((f) => [f.event.pubkey, f.author])),
        logs: [],
        at: 0,
      }),
      recall: () => undefined,
      kept: () => [],
      here: () => [],
    },
    // A conversation is on screen, of a post in the feed.
    screen: {
      on: { kind: "post", on: SCREEN },
      read: async () => ({
        found: [
          { event: note(51, "It was on time for me."), author: "bo" },
          { event: note(52, "Twenty minutes late, every Friday."), author: "cy" },
        ],
        total: 2,
      }),
    },
    relays: evalRelays(),
    events: evalEvents(),
    tail: () => "eval",
  };
}

/** A model that is never shown one instruction: its body is taken out of what it is told and what it reads. */
export function withholding(model: Model, body: string): Model {
  const without = (text: string) => text.split(body).join("");
  return (request: ModelRequest) =>
    model({
      ...request,
      system: without(request.system),
      messages: request.messages.map((m): AgentMessage => {
        if (m.role !== "tool") return m;
        const output = m.output as { instruction?: unknown } | null;
        return output?.instruction === body
          ? { ...m, output: { status: "error", message: "There is no such instruction here." } }
          : m;
      }),
    });
}

const matches = (got: unknown, want: string | RegExp) => {
  const text = Array.isArray(got) ? got.join(" ") : typeof got === "string" ? got : JSON.stringify(got ?? "");
  return typeof want === "string" ? text.toLowerCase().includes(want.toLowerCase()) : want.test(text);
};

/** Whether a call is the one wanted. */
export const answers = (call: ToolCall, want: Want) =>
  call.name === want.tool &&
  Object.entries(want.input ?? {}).every(([field, value]) =>
    matches((call.input as Record<string, unknown> | null)?.[field], value),
  );

/** One case, under one arm: `body` is the instruction's, for the `without` arm. */
export async function runToolCase({
  model,
  test,
  arm = "with",
  body,
}: {
  model: Model;
  test: ToolCase;
  arm?: ToolArm;
  body?: string;
}): Promise<ToolResult> {
  const made: ToolCall[] = [];
  const shown = arm === "without" && body ? withholding(model, body) : model;
  let reached = false;
  const counted: Model = async (request) => {
    if (
      body &&
      (request.system.includes(body) ||
        request.messages.some(
          (m) => m.role === "tool" && (m.output as { instruction?: unknown } | null)?.instruction === body,
        ))
    )
      reached = true;
    const reply = await shown(request);
    made.push(...reply.toolCalls);
    return reply;
  };
  const result = (over: Partial<ToolResult>): ToolResult => ({
    case: test.id,
    capability: test.capability,
    arm,
    ...(test.instruction && { instruction: test.instruction }),
    passed: false,
    why: [],
    calls: made.map((c) => c.name),
    ...(arm === "with" && body && { reached }),
    ...over,
  });
  try {
    // Something is on screen in the cases about it, and in no other: it is part of what is asked.
    const { screen, making, ...elsewhere } = evalDeps(counted);
    const turn = await assistantTurn(test.earlier ?? [], test.says, {
      ...elsewhere,
      making: { ...making!, ...(test.making && { onPage: makingNow(test.making) }) },
      ...(test.writing && { onPage: writingNow(test.writing) }),
      ...(test.capability === "screen" && { screen: test.screen ? onPage(test.screen) : screen }),
    });
    const why = [
      ...(test.wants ?? [])
        .filter((want) => !made.some((call) => answers(call, want)))
        .map(
          (want) =>
            `no ${want.tool}${want.input ? ` with ${JSON.stringify(want.input, (_, v) => (v instanceof RegExp ? String(v) : v))}` : ""}`,
        ),
      ...(test.avoids ?? []).filter((tool) => made.some((c) => c.name === tool)).map((tool) => `called ${tool}`),
      ...(test.draftsNone && turn.posts.length ? ["drafted a post"] : []),
      ...(test.replyHas ?? [])
        .filter((want) => !matches(turn.reply, want))
        .map((want) => `reply lacks ${String(want)}`),
    ];
    return result({ passed: !why.length, why });
  } catch (e) {
    return result({ error: e instanceof Error ? e.message : String(e) });
  }
}

export interface ToolRow {
  model: string;
  arm: ToolArm;
  /** By capability: passed of answered. */
  byCapability: Record<string, { passed: number; answered: number }>;
  errors: number;
  results: ToolResult[];
}

/**
 * Every case under `with`; and, where `instructions` is handed (id to body), each case that names
 * an instruction under `without` too.
 */
export async function runToolEval({
  models,
  cases,
  instructions,
  said,
}: {
  models: { name: string; make: () => { model: Model } }[];
  cases: ToolCase[];
  instructions?: Record<string, string>;
  said?: (model: string, result: ToolResult) => void;
}): Promise<ToolRow[]> {
  const rows: ToolRow[] = [];
  const arms: ToolArm[] = instructions ? ["with", "without"] : ["with"];
  for (const { name, make } of models) {
    for (const arm of arms) {
      const { model } = make();
      const results: ToolResult[] = [];
      for (const test of cases) {
        if (arm === "without" && !test.instruction) continue;
        const body = test.instruction ? instructions?.[test.instruction] : undefined;
        if (arm === "without" && !body)
          throw new Error(`${test.id} names no instruction there is: ${test.instruction}`);
        const result = await runToolCase({ model, test, arm, body });
        results.push(result);
        said?.(name, result);
      }
      const byCapability: ToolRow["byCapability"] = {};
      for (const r of results.filter((r) => !r.error)) {
        const row = (byCapability[r.capability] ??= { passed: 0, answered: 0 });
        row.answered++;
        row.passed += +r.passed;
      }
      rows.push({ model: name, arm, byCapability, errors: results.filter((r) => r.error).length, results });
    }
  }
  return rows;
}

/** The rows as a table: a line a model and arm, a column a capability. */
export function toolTableOf(rows: ToolRow[]): string {
  const capabilities = [...new Set(rows.flatMap((r) => Object.keys(r.byCapability)))].sort();
  const line = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
  const head = ["Model", "Instructions", ...capabilities, "No answer"];
  return [
    line(head),
    line(head.map(() => "---")),
    ...rows.map((r) =>
      line([
        r.model,
        r.arm === "with" ? "all" : "each withheld",
        ...capabilities.map((c) =>
          r.byCapability[c] ? `${r.byCapability[c].passed}/${r.byCapability[c].answered}` : "",
        ),
        r.errors,
      ]),
    ),
  ].join("\n");
}

/**
 * Of each instruction a case was run without: how its cases did with it and without it. One that
 * did as well without is one the model knows already.
 */
export function withheldTableOf(rows: ToolRow[]): string {
  const lines = ["| Model | Instruction | With | Without | Verdict |", "| --- | --- | --- | --- | --- |"];
  for (const model of [...new Set(rows.map((r) => r.model))]) {
    const of = (arm: ToolArm) => rows.find((r) => r.model === model && r.arm === arm)?.results ?? [];
    const withIt = of("with");
    const without = of("without");
    const ids = [...new Set(without.map((r) => r.case))];
    const byInstruction = new Map<string, { with: number; without: number; n: number; unreached: number }>();
    for (const id of ids) {
      const w = withIt.find((r) => r.case === id);
      const o = without.find((r) => r.case === id);
      if (!w || !o || w.error || o.error || !o.instruction) continue;
      const key = o.instruction;
      const row = byInstruction.get(key) ?? { with: 0, without: 0, n: 0, unreached: 0 };
      // Never told it nor read it, the model was asked the same both times: no verdict on it.
      if (w.reached === false) {
        row.unreached++;
        byInstruction.set(key, row);
        continue;
      }
      row.n++;
      row.with += +w.passed;
      row.without += +o.passed;
      byInstruction.set(key, row);
    }
    for (const [id, r] of byInstruction) {
      const verdict = !r.n
        ? "not reached: never told or read, so not measured"
        : r.without >= r.with
          ? "known: a candidate to cut"
          : "earns its place";
      const unreached = r.unreached ? ` (${r.unreached} case${r.unreached > 1 ? "s" : ""} not reached)` : "";
      lines.push(`| ${model} | ${id} | ${r.with}/${r.n} | ${r.without}/${r.n} | ${verdict}${unreached} |`);
    }
  }
  return lines.join("\n");
}
