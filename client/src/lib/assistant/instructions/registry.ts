/**
 * The Assistant's instructions as the app holds them (docs/agents/assistant-instructions.md): every
 * one's front matter, the bodies told on every call, and the rest loaded by area the first time
 * one of them is read. Served by ./plugin from the markdown files beside this one.
 */
import { AREAS, BODIES, INDEX } from "virtual:assistant-instructions";
import type { Instruction, InstructionMeta, SlashItem } from "./format";
import { libraryOf, type Library } from "./find";

export type { Instruction, InstructionMeta, SlashItem } from "./format";

/** Every instruction's front matter, in id order. */
export const INSTRUCTIONS: readonly InstructionMeta[] = INDEX;

const byId = new Map(INSTRUCTIONS.map((i) => [i.id, i]));

export const instructionOf = (id: string): InstructionMeta | undefined => byId.get(id.trim());

/** Whether all of an instruction's tools are among those offered. */
export const toolsOffered = (meta: InstructionMeta, offered: ReadonlySet<string>): boolean =>
  meta.tools.every((t) => offered.has(t));

const inOrder = (a: InstructionMeta, b: InstructionMeta) => a.order - b.order || a.id.localeCompare(b.id);

/** The bodies of an area told on every call where its tools are: `always`, and `offered` where they are. */
export function toldOf(area: string, offered: ReadonlySet<string>): string[] {
  return INSTRUCTIONS.filter(
    (i) =>
      i.area === area &&
      (i.load === "always" || (i.load === "offered" && toolsOffered(i, offered))) &&
      BODIES[i.id] !== undefined,
  )
    .sort(inOrder)
    .map((i) => BODIES[i.id]);
}

/** The / menu's areas, in the order a person meets them: writing, adding, finding, then the rest. */
const MENU_AREAS = ["posts", "articles", "making", "lists", "find", "search", "feed", "notices", "health", "settings"];
const menuPlace = (i: InstructionMeta) => {
  // Reading one thing is finding, whichever capability reads it.
  const area = i.area === "posts" && !i.tools.includes("draft_post") ? "feed" : i.area;
  const at = MENU_AREAS.indexOf(area);
  return at < 0 ? MENU_AREAS.length : at;
};

/** The chat's / menu: what a person can pick to do, from the skills whose tools are all offered. */
export function slashMenu(offered: ReadonlySet<string>): SlashItem[] {
  return INSTRUCTIONS.filter((i) => i.menu && toolsOffered(i, offered))
    .sort((a, b) => menuPlace(a) - menuPlace(b) || inOrder(a, b))
    .map((i) => i.menu!);
}

/** The skill a name in the / menu is of. */
export const skillNamed = (slash: string): InstructionMeta | undefined =>
  INSTRUCTIONS.find((i) => i.menu?.slash === slash);

const areas = new Map<string, Promise<Record<string, string>>>();

/** An instruction whole, its body loaded where it hasn't been. Undefined for an id that is none. */
export async function readInstruction(id: string): Promise<Instruction | undefined> {
  const meta = instructionOf(id);
  if (!meta) return undefined;
  const told = BODIES[meta.id];
  if (told !== undefined) return { ...meta, body: told };
  const load = AREAS[meta.area];
  if (!load) return undefined;
  let bodies = areas.get(meta.area);
  if (!bodies) {
    bodies = load().then((m) => m.default);
    // One that fails to load is asked for again next time, not held as failed.
    bodies.catch(() => areas.delete(meta.area));
    areas.set(meta.area, bodies);
  }
  const body = (await bodies)[meta.id];
  return body === undefined ? undefined : { ...meta, body };
}

/**
 * What can be found for a turn (./find): the instructions read when asked about whose tools are all
 * offered, and those the capabilities made of what they hold (`Capability` `instructions`).
 */
export function libraryFor(offered: ReadonlySet<string>, made: readonly Instruction[] = []): Library {
  const madeById = new Map(made.map((i) => [i.id, i]));
  const files = INSTRUCTIONS.filter((i) => i.load === "asked" && toolsOffered(i, offered));
  const theirs = made.filter((i) => i.load === "asked" && toolsOffered(i, offered));
  return libraryOf(
    [...files, ...theirs.map(({ body: _body, ...meta }) => meta)].sort((a, b) => a.id.localeCompare(b.id)),
    async (id) => madeById.get(id) ?? readInstruction(id),
  );
}
