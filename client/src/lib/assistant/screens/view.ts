/**
 * A screen as it is laid out: blocks our own components draw (components/screens). A program in the
 * sandbox hands back a description, never markup, and what it hands back is checked here as anything
 * from outside is: each block kept to its shape and size, and each post to one the run itself read,
 * so a program can't show words no one posted as someone's post.
 */
import type { NostrEvent } from "nostr-tools";
import type { ControlValue } from "./program";

export type LeafBlock =
  | { type: "heading"; text: string }
  | { type: "text"; text: string }
  | { type: "stats"; items: { label: string; value: string }[] }
  | { type: "posts"; items: { id: string; note: string }[] }
  | { type: "people"; items: { pubkey: string; note: string }[] }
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
const CONTROLS_MOST = 12;
const LINE_MOST = 200;
const TEXT_MOST = 6000;

type Raw = Record<string, unknown>;
const rawOf = (value: unknown): Raw => (value && typeof value === "object" ? (value as Raw) : {});
const listOf = (value: unknown, most: number): unknown[] => (Array.isArray(value) ? value.slice(0, most) : []);
const words = (value: unknown, most = LINE_MOST): string => {
  const text =
    typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : "";
  return text.length > most ? `${text.slice(0, most - 1)}…` : text;
};
const numberOf = (value: unknown, or: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : or;
const HEX64 = /^[0-9a-f]{64}$/;

function leafOf(value: unknown, read: (id: string) => boolean): LeafBlock | null {
  const raw = rawOf(value);
  const items = (most: number) => listOf(raw.items, most).map(rawOf);
  switch (raw.type) {
    case "heading": {
      const text = words(raw.text).trim();
      return text ? { type: "heading", text } : null;
    }
    case "text": {
      const text = words(raw.text, TEXT_MOST).trim();
      return text ? { type: "text", text } : null;
    }
    case "stats": {
      const stats = items(12).map((s) => ({ label: words(s.label, 60), value: words(s.value, 60) }));
      return stats.length ? { type: "stats", items: stats } : null;
    }
    case "posts": {
      const seen = new Set<string>();
      const posts = items(POSTS_MOST).flatMap((p) => {
        if (typeof p.id !== "string" || !read(p.id) || seen.has(p.id)) return [];
        seen.add(p.id);
        return [{ id: p.id, note: words(p.note) }];
      });
      return posts.length ? { type: "posts", items: posts } : null;
    }
    case "people": {
      const people = items(PEOPLE_MOST).flatMap((p) =>
        typeof p.pubkey === "string" && HEX64.test(p.pubkey) ? [{ pubkey: p.pubkey, note: words(p.note) }] : [],
      );
      return people.length ? { type: "people", items: people } : null;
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
      const rows = listOf(raw.rows, ROWS_MOST).map((row) => {
        const cells = listOf(row, columns.length);
        return columns.map((_, i) => words(cells[i]));
      });
      return columns.length ? { type: "table", columns, rows } : null;
    }
    default:
      return null;
  }
}

/** The blocks a program handed back, as they may be drawn. `read` says whether the run read a post. */
export function blocksOf(value: unknown, read: (id: string) => boolean): Block[] {
  const leaves = (list: unknown) => listOf(list, BLOCKS_MOST).flatMap((b) => leafOf(b, read) ?? []);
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
