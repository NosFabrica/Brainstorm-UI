/**
 * The Assistant's instructions as the app holds them (docs/agents/assistant-instructions.md): every
 * one's front matter, the bodies told on every call, and the rest loaded by area the first time
 * one of them is read. Served by ./plugin from the markdown files beside this one.
 */
import { AREAS, BODIES, INDEX } from "virtual:assistant-instructions";
import type { Instruction, InstructionMeta } from "./format";

export type { Instruction, InstructionMeta } from "./format";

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
