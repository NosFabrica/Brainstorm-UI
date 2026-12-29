/**
 * One turn of the Assistant's chat: what the person said goes to a model with the tools of every
 * capability the caller offers (./capabilities) and what each is to be used for (./instructions);
 * a call is run by the capability its tool belongs to; what comes back is the model's reply and
 * what each capability made of the turn (`TurnParts`): items drafted, posts drafted, the feed read,
 * a page to open, settings changes, searches shown.
 *
 * The turn is the same whatever the capabilities are. It holds what is the same for all of them:
 * how many times the model may be asked, which calls run one after another, what a call to a tool
 * that isn't offered is told, and what the person reads when the model ends without a word. What
 * must hold for one capability is held by that capability's code, never only in what the model is
 * told (docs/adr/0015). Nothing a turn does publishes as the person.
 *
 * The model is a function: whoever calls this says how one is reached (services/assistant/model).
 */
import { CAPABILITIES, ENDINGS_FIRST } from "@/lib/assistant/capabilities";
import { libraryFor, toldOf, skillNamed } from "@/lib/assistant/instructions/registry";
import { guideFor } from "@/lib/assistant/instructions/guide";
import type { Library } from "@/lib/assistant/instructions/find";
import { correctionOf } from "@/lib/assistant/claims";
import { DRAFT_POST } from "@/lib/assistant/posts/posts";
import { postsDrafted, withRoom } from "@/lib/assistant/history";
import { openAsk } from "@/lib/assistant/writing/ask";
import { voice } from "@/lib/assistant/writing/voice";
import { events } from "@/lib/assistant/events/events";
import { openDesk } from "@/lib/assistant/writing/writing";
import { inTime } from "@/lib/inTime";
import type {
  AgentMessage,
  AssistantTurn,
  Capability,
  ModelReply,
  OwnWords,
  TurnContext,
  TurnDeps,
  TurnParts,
} from "@/lib/assistant/types";

/** How many times one turn may ask the model: a draft, a fix or two, an answer. Capabilities add their own. */
const MAX_STEPS = 6;
/** How long a turn waits for how the person writes before it goes on without. */
const VOICE_WAIT_MS = 1_000;
/** What the person reads where the model ended without a word, and nothing that was done says more. */
const NOTHING_DONE = "I couldn't get that drafted. Try saying what to add another way.";
/** What the person reads where they stopped a turn before it said anything. */
const STOPPED = "Stopped.";
/** What a turn with no capability to offer says. */
const NOTHING_OFFERED = "This list's community list couldn't be found, so there's nowhere to add to.";

/** Earlier tool answers, by tool, as later turns carry them (`CapabilityModule` `short`). */
const SHORTER = new Map(CAPABILITIES.flatMap((m) => Object.entries(m.short ?? {})));

/** The conversation with each earlier tool answer cut down to what the model still needs of it. */
export function withAnswersShort(history: AgentMessage[]): AgentMessage[] {
  // Before the answers are cut: what is taken out of a call can turn on how it was answered.
  const shorter = CAPABILITIES.reduce((h, m) => m.shorten?.(h) ?? h, history);
  return shorter.map((m) => {
    const short = m.role === "tool" ? SHORTER.get(m.name) : undefined;
    return short && m.role === "tool" ? { ...m, output: short(m.output) } : m;
  });
}

/**
 * What the model is told: the core's instructions, then each capability's and what it adds of its
 * own, in the registry's order, then what is of this person or this screen. What is the same for
 * everyone comes first, so a provider that caches a prompt's start can reuse it.
 */
export function systemPrompt<T>(open: Capability<T>[], offered: ReadonlySet<string>): string {
  return [
    ...toldOf("core", offered),
    ...open.flatMap((c) => [...toldOf(c.id, offered), ...c.rules]),
    ...open.flatMap((c) => c.context ?? []),
  ].join("\n\n");
}

export async function assistantTurn<T extends { tags: string[][] }>(
  history: AgentMessage[],
  said: string,
  deps: TurnDeps<T>,
): Promise<AssistantTurn<T>> {
  // What a long conversation let go of, no capability counts on: a list opened then is opened again.
  const kept = withRoom(withAnswersShort(history));
  const messages: AgentMessage[] = [...kept, { role: "user", text: said }];
  // A turn that ended on a failure says nothing more: whatever its other work was still doing
  // comes back to a turn the person has already been told failed.
  let ended = false;
  let mine: OwnWords = { posts: [], articles: [] };
  // What a draft is held to: all that was said, what a long conversation let go of too, and what the
  // screen says. What they published before is how they write, and nothing they said now.
  const heardNow = () => [...history, ...messages.slice(kept.length)];
  const toldNow = (less?: string) =>
    open.filter((c) => c.id !== voice.id && c.id !== less).flatMap((c) => c.context ?? []);
  const context: TurnContext = {
    history: kept,
    said,
    tail: deps.tail,
    doing: (step) => {
      if (!ended) deps.doing?.(step);
    },
    desk: openDesk(heardNow, toldNow, () => mine),
    // Their profile is no more to say about a subject: with it counted, one long enough would have a post written from it.
    toAsk: openAsk(heardNow, () => toldNow(events.id)),
    get mine() {
      return mine;
    },
    get ended() {
      return ended;
    },
  };
  const open: Capability<T>[] = CAPABILITIES.flatMap((m) => m.open(deps, context) ?? []);
  const parts = (): TurnParts<T> => ({
    outcomes: [],
    posts: [],
    onPage: null,
    acts: [],
    proposals: [],
    made: [],
    articles: [],
    plans: [],
    feed: null,
    notices: null,
    health: null,
    found: [],
    page: null,
    changes: [],
    searches: [],
    shown: [],
    screens: [],
    ...Object.assign({}, ...open.map((c) => c.parts?.() ?? {})),
  });
  const done = (reply: string): AssistantTurn<T> => {
    messages.push({ role: "assistant", text: reply, toolCalls: [] });
    return { messages, reply, ...parts() };
  };
  if (!open.some((c) => c.tools.length)) {
    return { messages, reply: NOTHING_OFFERED, ...parts() };
  }
  // What can be found of the instructions follows what is offered: worked out again when that changes.
  let library: { key: string; library: Library } | null = null;
  /** The tools instructions may speak of: those offered now, and those that will follow from them. */
  const spokenOf = (some: Capability<T>[]) =>
    new Set(some.flatMap((c) => [...c.tools.map((t) => t.name), ...(c.later ?? [])]));
  const libraryNow = () => {
    const offered = spokenOf(open);
    const key = [...offered].sort().join(" ");
    if (library?.key !== key)
      library = {
        key,
        library: libraryFor(
          offered,
          open.flatMap((c) => c.instructions ?? []),
        ),
      };
    return library.library;
  };
  const guide = guideFor<T>(libraryNow, context, deps.skill ? skillNamed(deps.skill)?.id : undefined);
  const all = [...open, guide];
  const own = async (read?: () => Promise<string[]>) => (read ? inTime(read(), () => [], VOICE_WAIT_MS) : []);
  const [posts, articles] = await Promise.all([own(deps.voice?.posts), own(deps.voice?.articles), guide.prepare()]);
  mine = { posts, articles };
  /** What a call to the model is offered and told, as the capabilities stand now. */
  const offer = () => {
    const tools = all.flatMap((c) => c.tools);
    const offered = new Set(tools.map((t) => t.name));
    const owner = new Map(
      all.flatMap((c) => [...c.tools.map((t) => t.name), ...(c.accepts ?? [])].map((name) => [name, c] as const)),
    );
    return { tools, offered, owner, system: systemPrompt(all, spokenOf(all)) };
  };
  /** What the person reads of what was done, where the model ended without a word. */
  const inPlainWords = () =>
    ENDINGS_FIRST.map((id) => open.find((c) => c.id === id)?.ending?.()).find((words) => !!words) ?? NOTHING_DONE;

  const { signal } = deps;
  const halted = signal && new Promise<void>((r) => signal.addEventListener("abort", () => r(), { once: true }));
  /** The turn as the person stopped it: what was done stays done, and what still runs says nothing more. */
  const stopped = (words: string): AssistantTurn<T> => {
    ended = true;
    return { ...done(words.trim() || STOPPED), stopped: true };
  };

  /** Whether the model was told that what it says it did wasn't done (./claims): once a turn. What it was told stays out of the conversation. */
  let corrected = false;
  const called = new Set<string>();
  let correction: AgentMessage[] = [];

  // Work that runs long once started gets its steps only in a turn that has started on it.
  const started = new Set<Capability<T>>();
  const steps = () =>
    MAX_STEPS +
    all.reduce((n, c) => n + (c.steps ?? 0), 0) +
    [...started].reduce((n, c) => n + (c.long?.steps ?? 0), 0);
  if (signal?.aborted) return stopped("");
  for (let step = 0; step < steps(); step++) {
    context.doing({ at: "model" });
    let words = "";
    deps.saying?.("");
    const { tools, offered, owner, system } = offer();
    // Long work's last step is the model's to report on, not a stop mid-way.
    const long = [...started].find((c) => c.long)?.long;
    const last = !!long && step === steps() - 1;
    let reply: ModelReply;
    try {
      reply = await deps.model(
        { system: last ? `${system}\n\n${long.lastStep}` : system, messages: [...messages, ...correction], tools },
        {
          signal,
          waiting: (seconds) => context.doing(seconds === null ? { at: "model" } : { at: "busy", seconds }),
          ...(deps.saying && {
            saying: (text: string) => {
              if (signal?.aborted) return;
              words = text;
              deps.saying?.(text);
            },
          }),
        },
      );
    } catch (e) {
      if (signal?.aborted) return stopped(words);
      throw e;
    }
    // Stopped as it answered: its words stand, and what it asked to have done isn't.
    if (signal?.aborted) return stopped(reply.text ?? "");
    if (last && reply.toolCalls.length) return done(reply.text?.trim() || long.stopped);
    correction = [];
    reply.toolCalls.forEach((call) => called.add(call.name));
    const text = reply.toolCalls.length ? "" : (reply.text ?? "");
    const claim = open
      .flatMap((c) => c.claims ?? [])
      .find((c) => c.said.test(text) && ![...called].some((name) => c.by.test(name)));
    if (claim && !corrected && step < steps() - 1) {
      corrected = true;
      correction = [
        { role: "assistant", text, toolCalls: [] },
        { role: "user", text: correctionOf(claim) },
      ];
      continue;
    }
    // Said again, with nothing in all the conversation it could mean.
    const before =
      claim &&
      (messages.some((m) => m.role === "tool" && claim.by.test(m.name)) ||
        // Posts of turns let go are known by the note of them alone.
        (claim.by.test(DRAFT_POST) && postsDrafted(messages).size > 0));
    if (claim?.instead && !before) return done(claim.instead);
    // What the person is shown is what the conversation holds: a model that ends without a word
    // would otherwise leave an empty message behind, which a provider refuses on every turn after.
    if (!reply.toolCalls.length) return done(reply.text?.trim() || inPlainWords());
    messages.push({ role: "assistant", text: reply.text, toolCalls: reply.toolCalls });

    for (const c of all) c.reply?.(reply.toolCalls);
    const results: unknown[] = reply.toolCalls.map(() => undefined);
    const running: Promise<void>[] = [];
    const queues = new Map<string, Promise<void>>();
    reply.toolCalls.forEach((call, i) => {
      const capability = owner.get(call.name);
      if (!capability) {
        results[i] = { status: "error", message: `There is no ${call.name}. You can ${[...offered].join(", ")}.` };
        return;
      }
      if (capability.long) started.add(capability);
      const go = async () => {
        if (ended) return;
        try {
          results[i] = await capability.run(call, i);
        } catch (e) {
          ended = true;
          throw e;
        }
      };
      const key = capability.queue?.(call);
      if (key == null) running.push(go());
      else {
        // Under the capability's name: two capabilities' queues are never one.
        const queue = `${capability.id}\u0000${key}`;
        queues.set(queue, (queues.get(queue) ?? Promise.resolve()).then(go));
      }
    });
    const ran = Promise.all([...running, ...queues.values()]);
    await (halted ? Promise.race([ran, halted]) : ran);
    // A provider refuses a conversation with a call that was never answered.
    if (signal?.aborted)
      reply.toolCalls.forEach((_, i) => (results[i] ??= { status: "stopped", message: "The person stopped this." }));
    for (const c of all) c.settled?.();
    reply.toolCalls.forEach((call, i) =>
      messages.push({ role: "tool", callId: call.id, name: call.name, output: results[i] }),
    );
    // Here and not as the next step begins: this may be the last.
    if (signal?.aborted) return stopped("");
    const asks = open.map((c) => c.asks?.()).find((words) => !!words);
    if (asks) return done(asks);
  }
  // Out of steps, not finished: what the person is told is kept in the conversation here too.
  return done(inPlainWords());
}
