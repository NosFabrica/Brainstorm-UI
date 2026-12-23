/**
 * An event of any kind, proposed for the person to sign (./events `propose_nostr_event`): how it is made
 * out of what the model gave, what it changes, and how it stands. Nothing here signs: only the press of
 * its card does (services/assistant/events, docs/adr/0018).
 *
 * A replaceable event is made from the version it takes the place of, by what to add and take away, so
 * that a long list is never copied out by a model. What goes is worked out in code and shown on the card.
 */
import type { NostrEvent } from "nostr-tools";
import { kindLabel } from "@/lib/kindLabel";
import { cantSign, dOf, isAddressable } from "./kinds";
import { Problem } from "./read";

/** The version an event takes the place of, and what of it changes. */
export interface Replaced {
  id: string;
  created_at: number;
  content: string;
  added: string[][];
  removed: string[][];
}

export interface EventProposal {
  id: string;
  kind: number;
  content: string;
  tags: string[][];
  /** Relays to send it to besides those the app sends it to. */
  relays: string[];
  /** Absent for one that takes no other's place. */
  was?: Replaced;
  /** The proposal this one takes the place of. */
  replaces?: string;
}

/** `unsure`: signed and sent, and no relay said whether it took it. */
export type EventState = "waiting" | "declined" | "failed" | "unsure" | "done" | "undone";

export interface HeldEvent extends EventProposal {
  state: EventState;
  heard: EventState;
  signed?: NostrEvent;
  error?: string;
}

export const MOST_TAGS = 5_000;
export const MOST_CONTENT = 100_000;

const isTags = (v: unknown): v is string[][] =>
  Array.isArray(v) &&
  v.every((t) => Array.isArray(t) && t.length > 0 && t.every((x) => typeof x === "string") && !!t[0]);
const tagsIn = (v: unknown, name: string): string[][] => {
  if (v === undefined) return [];
  if (!isTags(v)) throw new Problem(`${name} is a list of tags, each a list of text such as ["t", "trams"].`);
  return v;
};
/** The app that published it: signAs puts ours in its place, which is no change of the person's. */
const notClient = (t: string[]) => t[0] !== "client";
const keyed = (t: string[]) => JSON.stringify(t);

/** Those of `some` that `others` lacks, counting each as often as it stands there. */
function without(some: string[][], others: string[][]): string[][] {
  const left = new Map<string, number>();
  for (const t of others) left.set(keyed(t), (left.get(keyed(t)) ?? 0) + 1);
  return some.filter((t) => {
    const n = left.get(keyed(t)) ?? 0;
    if (n) left.set(keyed(t), n - 1);
    return !n;
  });
}

const jsonIn = (text: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** NIP-44, or NIP-04 with its iv: a list's private part, which only their signer opens. */
const isSealed = (content: string) =>
  /^(?:[A-Za-z0-9+/]{60,}={0,2}|[A-Za-z0-9+/]+={0,2}\?iv=[A-Za-z0-9+/=]+)$/.test(content.trim());

export interface Given {
  kind?: unknown;
  d?: unknown;
  content?: unknown;
  content_fields?: unknown;
  tags?: unknown;
  add_tags?: unknown;
  remove_tags?: unknown;
}

/** The kind and `d` a call is for, or why it can't be made. */
export function aimOf(given: Given): { kind: number; d?: string } {
  const { kind } = given;
  if (typeof kind !== "number" || !Number.isInteger(kind) || kind < 0 || kind > 65535)
    throw new Problem("give the event's kind: a whole number from 0 to 65535.");
  const why = cantSign(kind);
  if (why) throw new Problem(`${why}. Say so, and don't try another way.`);
  if (!isAddressable(kind)) return { kind };
  const d = typeof given.d === "string" ? given.d : dOf([...tagsIn(given.tags, "tags"), ...tagsIn(given.add_tags, "add_tags")]); // prettier-ignore
  if (!d) throw new Problem(`a kind ${kind} is known by its d: give d.`);
  return { kind, d };
}

/** The event a call makes, over the version it replaces where there is one. */
export function eventFrom(
  given: Given,
  { kind, d }: { kind: number; d?: string },
  base: NostrEvent | null,
): Pick<EventProposal, "kind" | "content" | "tags" | "was"> {
  const whole = given.tags === undefined ? null : tagsIn(given.tags, "tags");
  const more = tagsIn(given.add_tags, "add_tags");
  const less = tagsIn(given.remove_tags, "remove_tags");
  if (whole && (more.length || less.length)) throw new Problem("give tags, or add_tags and remove_tags, not both.");
  if (less.length && !base) throw new Problem("there is nothing of theirs to take tags from.");
  const had = (base?.tags ?? []).filter(notClient);
  const starts = (t: string[], with_: string[]) => with_.every((v, i) => t[i] === v);
  const missed = less.filter((l) => !had.some((t) => starts(t, l)));
  if (missed.length) throw new Problem(`these aren't on it: ${JSON.stringify(missed)}. Read it again first.`);
  const kept = had.filter((t) => !less.some((l) => starts(t, l)));
  const fresh = more.filter((m) => notClient(m) && !kept.some((t) => keyed(t) === keyed(m)));
  let tags = (whole ?? [...kept, ...fresh]).filter(notClient);
  if (d !== undefined) tags = [["d", d], ...tags.filter((t) => t[0] !== "d")];

  if (given.content !== undefined && typeof given.content !== "string") throw new Problem("content is text.");
  let content = given.content ?? base?.content ?? "";
  if (given.content_fields !== undefined) {
    if (given.content !== undefined) throw new Problem("give content or content_fields, not both.");
    const fields = given.content_fields;
    if (!fields || typeof fields !== "object" || Array.isArray(fields))
      throw new Problem("content_fields is an object: each field with its new value, or null to take it out.");
    const now = content.trim() ? jsonIn(content) : {};
    if (!now) throw new Problem("its content isn't JSON, so it has no fields to change.");
    const next = Object.entries({ ...now, ...fields }).filter(([, v]) => v !== null);
    content = JSON.stringify(Object.fromEntries(next));
  }
  // JSON over JSON is written out from what its fields are, which is what the card shows; the same fields are no change.
  const [before, after] = [jsonIn(base?.content ?? ""), jsonIn(content)];
  if (base && before && after)
    content = fieldsChanged({ content, was: { content: base.content } })!.length ? JSON.stringify(after) : base.content;
  if (kind === 0 && !jsonIn(content)) throw new Problem("a profile's content is a JSON object. Use content_fields.");
  if (base && content !== base.content && isSealed(base.content))
    throw new Problem("its content is its private part, encrypted, and would be lost. Leave content out to keep it.");
  if (content.length > MOST_CONTENT || tags.length > MOST_TAGS)
    throw new Problem("it is too long to be taken by relays.");
  if (!base) return { kind, content, tags };
  const [added, removed] = [without(tags, had), without(had, tags)];
  return {
    kind,
    content,
    tags,
    was: { id: base.id, created_at: base.created_at, content: base.content, added, removed },
  };
}

/** Whether it says exactly what the version it replaces does. */
export const sameAsBefore = (p: Pick<EventProposal, "content" | "was">) =>
  !!p.was && p.was.content === p.content && !p.was.added.length && !p.was.removed.length;

/** What an event is called on its card: never "Kind 1" for one with a name. */
export const calledOf = ({ kind, content, tags }: Pick<EventProposal, "kind" | "content" | "tags">): string =>
  kind === 0 ? "Profile" : kindLabel({ kind, content, tags, id: "", pubkey: "", created_at: 0 });

export interface FieldChange {
  field: string;
  from?: string;
  to?: string;
}
/** Text as it is, and anything else as JSON; text that reads as JSON of another type keeps its quotes. */
const said = (v: unknown) => {
  if (v === undefined) return undefined;
  if (typeof v !== "string") return JSON.stringify(v);
  return /^(?:-?\d+(?:\.\d+)?|true|false|null)$/.test(v) ? JSON.stringify(v) : v;
};

/** Of content that was and is JSON, the fields that change; null where it isn't. */
export function fieldsChanged(p: { content: string; was?: Pick<Replaced, "content"> }): FieldChange[] | null {
  const now = jsonIn(p.content);
  const before = p.was && jsonIn(p.was.content);
  if (!now || !before) return null;
  return [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(now[field]))
    .map((field) => ({ field, from: said(before[field]), to: said(now[field]) }));
}

export const heldEvent = (p: EventProposal): HeldEvent => ({ ...p, state: "waiting", heard: "waiting" });

/** An event read back from the browser, where it is one. */
export const isHeldEvent = (e: Partial<HeldEvent> | null): e is HeldEvent =>
  typeof e?.id === "string" &&
  typeof e.kind === "number" &&
  typeof e.content === "string" &&
  typeof e.state === "string" &&
  isTags(e.tags) &&
  Array.isArray(e.relays) &&
  e.relays.every((r) => typeof r === "string") &&
  (e.was === undefined ||
    (typeof e.was?.id === "string" &&
      typeof e.was.created_at === "number" &&
      typeof e.was.content === "string" &&
      isTags(e.was.added) &&
      isTags(e.was.removed)));

const KEPT_TAGS = 100;
const KEPT_CONTENT = 2_000;
const isOver = (e: HeldEvent) => e.state === "done" || e.state === "undone" || e.state === "declined";

/** The events as they are kept: one that is over, less the most of it. Its signed copy is only its id's to find. */
export const keepEvents = (all: HeldEvent[]): HeldEvent[] =>
  all.map((e) => {
    if (!isOver(e)) return e;
    const cut = (tags: string[][]) => tags.slice(0, KEPT_TAGS);
    return {
      ...e,
      content: e.content.slice(0, KEPT_CONTENT),
      tags: cut(e.tags),
      ...(e.was && {
        was: { ...e.was, content: e.was.content.slice(0, KEPT_CONTENT), added: cut(e.was.added), removed: cut(e.was.removed) }, // prettier-ignore
      }),
      ...(e.signed && { signed: { ...e.signed, content: "", tags: cut(e.signed.tags) } }),
    };
  });

/**
 * The events held, with those a turn proposed. One put right takes the place of the one it replaces, unless
 * that is being signed or was: then both stand, as one can't be put right once it is out.
 */
export const withEvents =
  (fresh: HeldEvent[], signing: string | null = null) =>
  (was: HeldEvent[]): HeldEvent[] => [
    ...was.filter((e) => e.id === signing || !(e.state === "waiting" && fresh.some((f) => f.replaces === e.id))),
    ...fresh,
  ];

export const withEventSettled =
  (event: HeldEvent) =>
  (was: HeldEvent[]): HeldEvent[] =>
    was.map((e) => (e.id === event.id ? { ...event, heard: e.heard } : e));

const NOW: Record<EventState, string> = {
  waiting: "waiting for the person to sign it on its card",
  declined: "declined by the person: nothing was signed",
  failed: "not published",
  unsure: "signed and sent, and no relay confirmed it: it may be out. Trying again from its card sends the same one",
  done: "signed by the person and published",
  undone: "published, and relays were then asked to delete it",
};

/** What the model is told of the events that stand otherwise than it last heard. */
export const eventsNote = (events: HeldEvent[]): string =>
  `[Brainstorm, not the person: since your last message, the events you proposed stand so: ${JSON.stringify(
    events.map((e) => ({
      id: e.id,
      kind: e.kind,
      now: `${NOW[e.state]}${e.state === "failed" && e.error ? `: ${e.error}` : ""}`,
      ...(e.signed && { event: e.signed.id }),
    })),
  )}.]`;
