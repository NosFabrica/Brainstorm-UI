/**
 * The writing capability: looks over what the chat drafts for the person to publish, before they
 * see it, and lets the model put right only the sentences something was seen in (`mend_draft`).
 *
 * A drafting tool hands its draft to `desk.look` and adds what comes back to its answer.
 * That is all a new one has to do. What is looked for is ./check; what may change is ./mend.
 *
 * Each draft is looked at once a turn, and there is one try: whatever comes of it, the draft stands
 * and the person reads it over. Nothing here asks a model anything.
 */
import { heardIn } from "@/lib/assistant/writing/heard";
import { openMend, type Asked, type Mend } from "@/lib/assistant/writing/mend";
import type { AgentMessage, CapabilityModule, OwnWords, ToolSpec } from "@/lib/assistant/types";

export const MEND_DRAFT = "mend_draft";

/** A draft as its tool hands it over to be looked at. */
export interface Draft {
  id: string;
  /** Its texts: a post, or each of a thread's, or an event's title and what it says. */
  texts: string[];
  /** What else they gave for it: the draft it replaces, as it stood, its day and hour. */
  said?: string[];
  /** People it tags, by the names it says them by. */
  names?: string[];
  /** It is an article: held to how they write one. */
  article?: boolean;
  /** What else was read for it: the post it answers. */
  read?: string[];
  /** Puts the texts back, changed. False where they can't be: the person has been at them since. */
  put: (texts: string[]) => boolean;
}

/** What a drafting tool adds to its answer: nothing, where nothing was seen. */
export type Looked = { look_again?: Asked[]; message?: string };

const mendTool: ToolSpec = {
  name: MEND_DRAFT,
  description:
    "Put right the sentences a drafting tool named in look_again, before the person sees the draft. Everything else in it stays as it is. Reports mended.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", description: "The draft's id." },
      changes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            n: { type: "integer", description: "Which sentence, by its n." },
            say: { type: "string", description: "The words to put in its place. Empty to leave it out." },
          },
          required: ["n", "say"],
          additionalProperties: false,
        },
      },
    },
    required: ["id", "changes"],
    additionalProperties: false,
  },
};

const LOOK_AGAIN = `Call ${MEND_DRAFT} with this id and new words for these sentences only: plainer, with nothing in them they didn't tell you, or empty to leave one out. Skip one that is right as it stands, such as a number they did give. Then answer them, and say nothing of this.`;

/** One turn's drafts as they are looked at: what `TurnContext.desk` is, and what `mend_draft` works on. */
export interface Desk {
  look: (draft: Draft) => Looked;
  mend: (id: string, changes: unknown) => Record<string, unknown>;
  /** Whether something was flagged this turn. */
  readonly flagged: boolean;
}

/** `heard`: the conversation; `told`: what the screen and the day say; `mine`: what they published before, as the model has it. */
export function openDesk(heard: () => AgentMessage[], told: () => string[], mine: () => OwnWords): Desk {
  const looked = new Set<string>();
  const open = new Map<string, { mend: Mend; put: Draft["put"] }>();
  let flagged = false;
  return {
    get flagged() {
      return flagged;
    },
    look({ id, texts, said = [], read = [], names, article, put }) {
      // Drafted again: what was seen in it before is of words that are gone.
      open.delete(id);
      if (looked.has(id)) return {};
      looked.add(id);
      const all = heardIn(heard());
      const { posts, articles } = mine();
      const mend = openMend(
        texts,
        {
          said: [all.said, ...said].join("\n"),
          read: [all.read, ...told(), ...read].join("\n"),
          mine: [...posts, ...all.mine],
          articles,
          article,
        },
        names,
      );
      if (!mend) return {};
      flagged = true;
      open.set(id, { mend, put });
      return { look_again: mend.asked, message: LOOK_AGAIN };
    },
    mend(id, changes) {
      // The one draft there is to mend is the one meant.
      const key = open.has(id) || looked.has(id) ? id : open.size === 1 ? [...open.keys()][0] : "";
      const at = open.get(key);
      if (!at) return { status: "none", message: "There is nothing of that draft to put right. It stands as it is." };
      const wanted = (Array.isArray(changes) ? (changes as { n?: unknown; say?: unknown }[]) : []).flatMap((c) =>
        Number.isInteger(c?.n) && typeof c?.say === "string" ? [{ n: c.n as number, say: c.say }] : [],
      );
      if (!wanted.length) return { status: "problems", message: "Give changes: each with its n and say." };
      open.delete(key);
      const { texts, kept } = at.mend.put(wanted);
      if (!at.put(texts))
        return { status: "none", message: "They have changed that draft themselves since. It stands as they have it." };
      return {
        status: "mended",
        id: key,
        ...(kept.length && { left_as_they_were: kept }),
        message: "That is all there is to do on it. Answer them now, and say nothing of this.",
      };
    },
  };
}

export const writing: CapabilityModule = {
  id: "writing",
  open: (_deps, { desk }) => ({
    id: "writing",
    // Offered once there is something to put right.
    get tools() {
      return desk.flagged ? [mendTool] : [];
    },
    accepts: [MEND_DRAFT],
    rules: [],
    get steps() {
      return desk.flagged ? 1 : 0;
    },
    queue: () => "mend",
    run: (call) => {
      const { id, changes } = (call.input ?? {}) as { id?: unknown; changes?: unknown };
      return desk.mend(typeof id === "string" ? id.trim() : "", changes);
    },
  }),
};
