/**
 * A screen as it is laid out: blocks our own components draw (components/screens). A program in the
 * sandbox hands back a description, never markup, and what it hands back is checked here as anything
 * from outside is: each block kept to its shape and size, and each post to one the run itself read,
 * so a program can't show words no one posted as someone's post.
 */
import type { NostrEvent } from "nostr-tools";
import { isDoes, isOnPeople, type Does } from "@/lib/assistant/actions/act";
import type { ControlValue } from "./program";

export type LeafBlock =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "stats"; items: { label: string; value: string }[] }
  /** `offer`: what the person can do to all of them, from a button under the list (components/acts/ScreenOffers). */
  | { type: "posts"; items: { id: string; note: string }[]; offer?: Does[] }
  | { type: "people"; items: { pubkey: string; note: string }[]; offer?: Does[] }
  | { type: "chart"; title: string; layout: "rows" | "columns"; points: { label: string; value: number }[] }
  | { type: "table"; columns: string[]; rows: string[][] };
export type Block = LeafBlock | { type: "tabs"; tabs: { title: string; blocks: LeafBlock[] }[] };

/** Something the person can set: what it is set to, and what its program starts it at. */
export type Control = { name: string; label: string } & (
  | { type: "number"; start: number; value: number; min: number; max: number; step: number }
  | { type: "choice"; start: string; value: string; options: string[] }
  | { type: "toggle"; start: boolean; value: boolean }
  | { type: "text"; start: string; value: string }
);

/** What a run came to. */
export interface ScreenRun {
  blocks: Block[];
  controls: Control[];
  /** The posts it shows, as the relays have them. */
  posts: NostrEvent[];
  /** What its authors and people go by, for the model to speak of them. */
  names: Record<string, string>;
  logs: string[];
  /** When it was run, in milliseconds. */
  at: number;
}

const BLOCKS_MOST = 40;
const TABS_MOST = 8;
const POSTS_MOST = 100;
const PEOPLE_MOST = 100;
const POINTS_MOST = 60;
const ROWS_MOST = 200;
const COLUMNS_MOST = 8;
export const CONTROLS_MOST = 12;
const LINE_MOST = 200;
const TEXT_MOST = 6000;
/**
 * And over the whole screen, whatever it is split into: posts, the size of them, a table's cells and
 * words. A screen is saved with its conversation, and the browser has room for 5 MB of everything.
 */
const POSTS_ALL = 200;
const POSTS_SIZE_ALL = 400_000;
const CELLS_ALL = 2000;
const TEXT_ALL = 40_000;
interface Room {
  posts: Set<string>;
  size: number;
  cells: number;
  text: number;
}
const sizeOf = (event: NostrEvent) => event.content.length + event.tags.flat().join().length;

type Raw = Record<string, unknown>;
const rawOf = (value: unknown): Raw => (value && typeof value === "object" ? (value as Raw) : {});
const listOf = (value: unknown, most: number): unknown[] => (Array.isArray(value) ? value.slice(0, most) : []);
const words = (value: unknown, most = LINE_MOST): string => {
  const text =
    typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  return text.length > most ? (most > 0 ? `${text.slice(0, most - 1)}…` : "") : text;
};
const numberOf = (value: unknown, or: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : or;
const HEX64 = /^[0-9a-f]{64}$/;
const OFFERS_MOST = 4;

/**
 * What a list offers: acts by name, each once. A post's list can offer what is done to its authors
 * too. A program only names an act: whose it is, how many and what the button says are the app's.
 */
function offerOf(value: unknown, on: "posts" | "people", allows: readonly Does[]): { offer?: Does[] } {
  const named = (Array.isArray(value) ? value : [value]).filter(isDoes);
  const offer = [...new Set(named)].filter((does) => allows.includes(does) && (on === "posts" || isOnPeople(does)));
  return offer.length ? { offer: offer.slice(0, OFFERS_MOST) } : {};
}

/** Whether there is room for this post too. One shown already takes none. */
function fits(event: NostrEvent, room: Room): boolean {
  if (room.posts.has(event.id)) return true;
  if (room.posts.size >= POSTS_ALL) return false;
  const size = sizeOf(event);
  // A first one is shown however long: a screen of one article is a screen.
  if (room.posts.size && room.size + size > POSTS_SIZE_ALL) return false;
  room.posts.add(event.id);
  room.size += size;
  return true;
}

function leafOf(
  value: unknown,
  read: (id: string) => NostrEvent | undefined,
  room: Room,
  allows: readonly Does[],
): LeafBlock | null {
  const raw = rawOf(value);
  const items = (most: number) => listOf(raw.items, most).map(rawOf);
  switch (raw.type) {
    case "heading": {
      const text = words(raw.text).trim();
      return text ? { type: "heading", text } : null;
    }
    case "text": {
      const text = words(raw.text, Math.min(TEXT_MOST, TEXT_ALL - room.text)).trim();
      room.text += text.length;
      return text ? { type: "text", text } : null;
    }
    case "stats": {
      const stats = items(12).map((s) => ({ label: words(s.label, 60), value: words(s.value, 60) }));
      return stats.length ? { type: "stats", items: stats } : null;
    }
    case "posts": {
      const seen = new Set<string>();
      const posts = items(POSTS_MOST).flatMap((p) => {
        const event = typeof p.id === "string" ? read(p.id) : undefined;
        if (!event || typeof p.id !== "string" || seen.has(p.id) || !fits(event, room)) return [];
        seen.add(p.id);
        return [{ id: p.id, note: words(p.note) }];
      });
      return posts.length ? { type: "posts", items: posts, ...offerOf(raw.offer, "posts", allows) } : null;
    }
    case "people": {
      const people = items(PEOPLE_MOST).flatMap((p) =>
        typeof p.pubkey === "string" && HEX64.test(p.pubkey) ? [{ pubkey: p.pubkey, note: words(p.note) }] : [],
      );
      return people.length ? { type: "people", items: people, ...offerOf(raw.offer, "people", allows) } : null;
    }
    case "chart": {
      const points = listOf(raw.points, POINTS_MOST)
        .map(rawOf)
        .map((p) => ({ label: words(p.label, 80), value: Math.max(0, numberOf(p.value, 0)) }));
      return points.length
        ? { type: "chart", title: words(raw.title), layout: raw.layout === "columns" ? "columns" : "rows", points }
        : null;
    }
    case "table": {
      const columns = listOf(raw.columns, COLUMNS_MOST).map((c) => words(c, 80));
      const most = Math.min(ROWS_MOST, Math.floor((CELLS_ALL - room.cells) / Math.max(1, columns.length)));
      const rows = listOf(raw.rows, most).map((row) => {
        const cells = listOf(row, columns.length);
        return columns.map((_, i) => words(cells[i]));
      });
      room.cells += rows.length * columns.length;
      return columns.length ? { type: "table", columns, rows } : null;
    }
    default:
      return null;
  }
}

/**
 * The blocks a program handed back, as they may be drawn. `read` is the post of an id, where the run
 * read it; `allows`, the acts a list may offer.
 */
export function blocksOf(
  value: unknown,
  read: (id: string) => NostrEvent | undefined,
  allows: readonly Does[] = [],
): Block[] {
  const room: Room = { posts: new Set(), size: 0, cells: 0, text: 0 };
  const leaves = (list: unknown) => listOf(list, BLOCKS_MOST).flatMap((b) => leafOf(b, read, room, allows) ?? []);
  return listOf(value, BLOCKS_MOST).flatMap((block): Block[] => {
    const raw = rawOf(block);
    if (raw.type !== "tabs") return leaves([block]);
    const tabs = listOf(raw.tabs, TABS_MOST)
      .map(rawOf)
      .map((t, i) => ({ title: words(t.title, 40).trim() || `Tab ${i + 1}`, blocks: leaves(t.blocks) }));
    // One tab alone switches nothing: it is a heading, and what is under it.
    if (tabs.length === 1) return [{ type: "heading", text: tabs[0].title }, ...tabs[0].blocks];
    return tabs.length ? [{ type: "tabs", tabs }] : [];
  });
}

export function controlsOf(value: unknown): Control[] {
  const names = new Set<string>();
  return listOf(value, CONTROLS_MOST).flatMap((control): Control[] => {
    const raw = rawOf(control);
    const name = words(raw.name, 60);
    if (!name || names.has(name)) return [];
    names.add(name);
    const base = { name, label: words(raw.label, 80) || name };
    switch (raw.type) {
      case "number": {
        const min = numberOf(raw.min, 0);
        const max = Math.max(min, numberOf(raw.max, 100));
        const step = numberOf(raw.step, 1);
        const within = (value: unknown, or: number) => Math.min(max, Math.max(min, numberOf(value, or)));
        const start = within(raw.start, min);
        return [
          {
            ...base,
            type: "number",
            min,
            max,
            step: step > 0 ? step : 1,
            start,
            value: within(raw.value, start),
          },
        ];
      }
      case "choice": {
        const options = [...new Set(listOf(raw.options, 20).map((o) => words(o, 60)))].filter(Boolean);
        if (!options.length) return [];
        const among = (value: unknown, or: string) => (options.includes(words(value, 60)) ? words(value, 60) : or);
        const start = among(raw.start, options[0]);
        return [{ ...base, type: "choice", options, start, value: among(raw.value, start) }];
      }
      case "toggle":
        return [{ ...base, type: "toggle", start: raw.start === true, value: raw.value === true }];
      case "text":
        return [{ ...base, type: "text", start: words(raw.start), value: words(raw.value) }];
      default:
        return [];
    }
  });
}

/** The leaves of a screen, those in its tabs among them. */
export const leavesOf = (blocks: Block[]): LeafBlock[] =>
  blocks.flatMap((b) => (b.type === "tabs" ? b.tabs.flatMap((t) => t.blocks) : [b]));

/** The ids of the posts a screen shows, each once, in the order shown. */
export const postIdsOf = (blocks: Block[]): string[] => [
  ...new Set(leavesOf(blocks).flatMap((b) => (b.type === "posts" ? b.items.map((i) => i.id) : []))),
];
/** The people a screen shows by name, posts' authors aside. */
export const peopleOf = (blocks: Block[]): string[] => [
  ...new Set(leavesOf(blocks).flatMap((b) => (b.type === "people" ? b.items.map((i) => i.pubkey) : []))),
];

/**
 * What was set on a screen, by the control's name, as its program is handed it: only what isn't as
 * the program starts it, so a program changed to start a control elsewhere does.
 */
export const valuesOf = (controls: Control[]): Record<string, ControlValue> =>
  Object.fromEntries(controls.filter((c) => c.value !== c.start).map((c) => [c.name, c.value]));
