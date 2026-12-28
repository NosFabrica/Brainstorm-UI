/**
 * The events capability: Nostr itself, with no kind or relay ruled out. `read_nostr_events` reads any
 * event by filters (./read), and `propose_nostr_event` puts one of any kind on a card for the person to
 * sign (./propose). The tools made for one thing (a post, a follow, a setting) do more for that thing;
 * these are for all the rest, and for checking what is really on relays.
 *
 * Nothing here signs or publishes (docs/adr/0018). What may never be signed is in ./kinds.
 */
import type { NostrEvent } from "nostr-tools";
import type { CapabilityModule, ToolSpec } from "@/lib/assistant/types";
import { aimOf, calledOf, eventFrom, sameAsBefore, type EventProposal, type Given, type HeldEvent } from "./propose";
import { isReplaced } from "./kinds";
import { whoTold, type Who } from "./who";
import { Problem, READ_EVENTS, readEvents, readShort, readTool, type EventReading } from "./read";

export const PROPOSE_EVENT = "propose_nostr_event";

export interface EventBench {
  /** The person's pubkey. */
  me: string;
  /** Their profile, as the app holds it: who the model is told it talks with. */
  who?: Who;
  read: EventReading;
  /** Where the person may be asked to sign one. */
  write?: {
    /** Their newest version of a replaceable event, null where relays say there is none. Throws where that can't be told. */
    newest: (kind: number, d?: string) => Promise<NostrEvent | null>;
    /** A relay's address as it is sent to. Throws, saying why, for one it isn't. */
    relay: (url: string) => string;
    /** One proposed in an earlier turn, as it stands. */
    held: (id: string) => HeldEvent | undefined;
  };
}

const MAX_RELAYS = 5;
/** Kinds whose content is prose in the person's name: held to what they said, as any draft is. */
const PROSE = new Set([1, 11, 24, 1111, 1622, 9802, 30023, 30024, 30818]);

const tags = (description: string) => ({
  type: "array",
  items: { type: "array", items: { type: "string" } },
  description,
});

const proposeTool: ToolSpec = {
  name: PROPOSE_EVENT,
  description:
    "Propose a Nostr event of any kind, for the person to sign and publish as themselves. They see all of it on a card, and what it replaces or takes away, and press it: calling this signs nothing. A replaceable kind (0, 3, 10000 to 19999, 30000 to 39999) is made from their newest version, whatever you leave out staying as it is. Never signs messages, payments or logins.",
  inputSchema: {
    type: "object",
    properties: {
      kind: { type: "integer" },
      d: { type: "string", description: "For kinds 30000 to 39999: its identifier." },
      content: { type: "string", description: "The whole content. Left out, a replaceable event keeps its own." },
      content_fields: {
        type: "object",
        description: "Where the content is JSON, as a profile's is: only the fields to change. null takes one out.",
      },
      add_tags: tags("Tags to add."),
      remove_tags: tags('Tags to take off, each by how it starts: ["r", "wss://old.example"].'),
      tags: tags("Or all of its tags, in place of any it has."),
      relays: {
        type: "array",
        items: { type: "string" },
        description: `Relays to send it to besides their own: at most ${MAX_RELAYS}. Only where asked.`,
      },
      replaces: {
        type: "string",
        description:
          "The id of a waiting proposal this one takes the place of. Give all of the change again: nothing is kept of that one.",
      },
    },
    required: ["kind"],
    additionalProperties: false,
  },
};

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const events: CapabilityModule = {
  id: "events",
  short: { [READ_EVENTS]: readShort },
  open: (deps, turn) => {
    const bench = deps.events;
    if (!bench) return null;
    const { write } = bench;
    const proposed: EventProposal[] = [];

    const propose = async (input: Record<string, unknown>) => {
      const given = input as Given;
      const aim = aimOf(given);
      const relays = (Array.isArray(input.relays) ? input.relays : []).map((r) => write!.relay(String(r)));
      if (relays.length > MAX_RELAYS) throw new Problem(`at most ${MAX_RELAYS} relays.`);
      const base = isReplaced(aim.kind) ? await write!.newest(aim.kind, aim.d) : null;
      const made = eventFrom(given, aim, base);
      if (sameAsBefore(made))
        return { status: "unchanged", message: "Their newest version says exactly that already." };
      const named = typeof input.replaces === "string" ? input.replaces.trim() : "";
      // Only one there is: an id made up would pass for a draft already looked over.
      const replaces = proposed.some((p) => p.id === named) || write!.held(named)?.state === "waiting" ? named : "";
      const prose = PROSE.has(aim.kind) && made.content !== base?.content;
      if (prose && !replaces) {
        const toAsk = turn.toAsk([made.content]);
        if (toAsk) return { status: "problems", message: toAsk };
      }
      const event: EventProposal = {
        id: `event-${turn.tail()}`,
        ...made,
        relays: [...new Set(relays)],
        ...(replaces && { replaces }),
      };
      const at = proposed.findIndex((p) => p.id === replaces);
      if (at >= 0) {
        // The one before it was never shown: this takes the place of whatever that would have.
        const [before] = proposed.splice(at, 1);
        if (before.replaces) event.replaces = before.replaces;
        else delete event.replaces;
      }
      proposed.push(event);
      const looked = prose
        ? turn.desk.look({
            id: event.id,
            texts: [event.content],
            said: [base?.content ?? "", write!.held(replaces)?.content ?? ""],
            put: ([content]) => {
              event.content = content;
              return true;
            },
          })
        : {};
      const { was } = event;
      return {
        status: "waiting",
        id: event.id,
        kind: event.kind,
        is: calledOf(event),
        ...(was
          ? {
              replaces_version_of: new Date(was.created_at * 1000).toISOString(),
              adds: was.added.length,
              takes_away: was.removed.length,
              ...(was.removed.length && { taken_away: was.removed.slice(0, 20) }),
              ...(was.content !== event.content && { changes_content: true }),
            }
          : isReplaced(event.kind) && { first_of_its_kind: true }),
        message: "Shown to the person on a card, whole. Nothing is signed or published until they press it there.",
        ...looked,
      };
    };

    return {
      id: "events",
      tools: write ? [readTool, proposeTool] : [readTool],
      rules: [],
      context: [whoTold(bench.me, bench.who)],
      // Checking something takes a read or two more than most turns do.
      steps: 3,
      // A proposal put right in the same reply is the one made before it.
      queue: (call) => (call.name === PROPOSE_EVENT ? "propose" : null),
      run: async (call) => {
        turn.doing({ at: "relays" });
        const input = (call.input ?? {}) as Record<string, unknown>;
        if (call.name === READ_EVENTS)
          return readEvents(input, bench.me, bench.read).catch((e: unknown) => ({
            status: "problems",
            message: `Nothing was read: ${why(e)}`,
          }));
        return propose(input).catch((e: unknown) => ({
          status: "problems",
          message: `Nothing was proposed: ${why(e)}`,
        }));
      },
      ending: () => (proposed.length ? "Look it over on its card: nothing is signed until you press it." : null),
      parts: () => ({ proposals: proposed }),
    };
  },
};
