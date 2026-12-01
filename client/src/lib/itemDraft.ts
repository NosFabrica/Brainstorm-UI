/**
 * An item drafted for a list by something other than List Management's form:
 * an agent, or a tool outside the app. The list it was opened on and a value
 * per field go in; the unsigned item comes out with what's wrong with it, by
 * the rules the form and the renderers hold an item to (lib/listItem,
 * lib/listCheck). Nothing here signs or publishes.
 */
import type { EventTemplate } from "@/lib/conceptCopy";
import { definitionOf, versionOf, type ConceptDefinition, type HeaderEvent } from "@/lib/conceptResolution";
import { checkItemUnder, type ItemCheck, type Problem, type ProblemCode } from "@/lib/listCheck";
import { headerReference, type FieldDecl } from "@/lib/dlistFields";
import { itemTemplate, titleFieldOf, type ItemValues } from "@/lib/listItem";
import type { UrlTemplate } from "@/lib/linkTemplates";

export type DraftProblemCode = ProblemCode | "list-unreachable";

export interface DraftProblem extends Omit<Problem, "code"> {
  code: DraftProblemCode;
}

export interface ItemDraft {
  /** The list the item is filed under, its `z`: null when there is none to file it under. */
  filedUnder: string | null;
  /** The unsigned item: null while a blocking problem stands. */
  item: EventTemplate | null;
  problems: DraftProblem[];
  /** The item as the renderers would draw it. */
  resolved: ItemCheck["resolved"] | null;
}

export interface DraftOptions {
  /** The random tail of the item's `d` (listItem `randomTail`). */
  tail: string;
  /** The URL templates the list's links pin, by id. */
  templates?: ReadonlyMap<string, UrlTemplate>;
  /** The header at a coordinate, for a list that is a version of another. */
  headerAt?: (coordinate: string) => HeaderEvent | undefined;
  /**
   * The definition the reader's app draws the list's items with: their own
   * copy, their Assistant's or the house's (ADR 0004). An item carries its
   * fields, as the form's does; the community list's own when there is none.
   * Where the item is filed never follows it: that is the community list.
   */
  governing?: ConceptDefinition;
  /**
   * Every other definition the app holds for the list: the house's copy, the
   * reader's Assistant's. An item may carry a field any of them declares,
   * since everyone reads the item and not only whoever wrote it. It is held
   * to what `governing` and the community list require, and to no other
   * copy's rule.
   */
  known?: readonly ConceptDefinition[];
  /**
   * Tags the list's items carry beside one per field: a place's wider geohash
   * cells, which a map asking by area finds it by. Written after the fields.
   */
  also?: (values: ItemValues) => string[][];
  /**
   * The item's `d`, for a list whose things have an address of their own (a place, by the map's
   * id for it): everyone who adds the thing puts it at the same `d`, so the list can be asked for
   * it. Null leaves the item at its title and a random tail, as the form puts one.
   */
  address?: (values: ItemValues) => string | null;
}

/**
 * The definition an item is written by: the reader's own (else the community
 * list's), with the fields the community list and the other known definitions
 * declare beside its own. The community's keep what it requires of them;
 * another copy's are optional here.
 */
function writtenBy(
  filedUnder: ConceptDefinition,
  options: Pick<DraftOptions, "governing" | "known">,
): ConceptDefinition {
  const list = options.governing ?? filedUnder;
  const fields = [...list.fields];
  const add = (from: ConceptDefinition, optional: boolean) => {
    for (const f of from.fields) {
      if (!fields.some((own) => own.name === f.name)) fields.push(optional ? { ...f, requirement: "optional" } : f);
    }
  };
  add(filedUnder, false);
  for (const other of options.known ?? []) add(other, true);
  return fields.length === list.fields.length ? list : { ...list, fields };
}

/**
 * The list everyone's items are filed under: the header itself, or, for
 * someone's version of a list, the list at the far end of what it points at.
 * An item filed under a version is read by that version's holder alone.
 * `why` when there is no such list: a header on the way wasn't found, or the
 * versions point at each other.
 */
function communityOf(
  opened: HeaderEvent,
  headerAt: DraftOptions["headerAt"],
): { header: HeaderEvent } | { why: string } {
  const seen = new Set<HeaderEvent>([opened]);
  let header = opened;
  for (let target = versionOf(header); target; target = versionOf(header)) {
    const next = headerAt?.(target);
    if (!next) return { why: `This is a version of ${target}, which couldn't be found` };
    if (seen.has(next)) return { why: "This list's versions point at each other" };
    seen.add(next);
    header = next;
  }
  return { header };
}

/**
 * Tags that are the event's own and never a field a draft fills: where the item sits and is filed,
 * who and what it points at, what it is called to an app that can't draw it, who wrote it with
 * what, and when it lapses.
 */
const RESERVED = new Set(["d", "z", "e", "a", "p", "alt", "client", "expiration"]);

/** What whoever drafts an item needs to know of the list: what it is, and what an item of it records. */
export interface ListBrief {
  /** The list an item is filed under: its `z`. */
  list: string;
  singular: string;
  plural: string;
  description: string | null;
  /** The field an item is named by. */
  title: string | null;
  /**
   * The field that says which thing an item is: the first the community list
   * requires. Not the title: a reader's copy may title an account by its
   * description, which two accounts can share and one can lack.
   */
  identifies: string | null;
  /**
   * The field by which two items are the same thing. `identifies`, unless the
   * list's things share names and are told apart by something else: two places
   * called the same are two places, and the map's id says which.
   */
  sameBy: string | null;
  /** The fields an item may carry, the required ones first: a draft carries no others. */
  fields: FieldDecl[];
}

/** The brief for the list a header was opened on: its community list's. Null when that list can't be found. */
export function listBrief(
  opened: HeaderEvent,
  options: Pick<DraftOptions, "headerAt" | "governing" | "known"> & { sameBy?: string } = {},
): ListBrief | null {
  const community = communityOf(opened, options.headerAt);
  if ("why" in community) return null;
  const filedUnder = definitionOf(community.header);
  const list = writtenBy(filedUnder, options);
  const identifies = filedUnder.fields.find((f) => f.requirement === "required")?.name ?? titleFieldOf(filedUnder);
  return {
    list: headerReference(filedUnder.event) ?? filedUnder.coordinate,
    singular: list.singular,
    plural: list.plural,
    description: list.description || null,
    title: titleFieldOf(list),
    identifies,
    sameBy: options.sameBy ?? identifies,
    fields: list.fields,
  };
}

/**
 * The items already on the list that name the same thing as a draft would:
 * the same value in the field two items are the same thing by (`sameBy`),
 * whatever its capitals or the space around it. Finding one means there's nothing to add: the thing to do
 * is vouch for the item that's there.
 */
export function alreadyListed<T extends { tags: string[][] }>(brief: ListBrief, values: ItemValues, items: T[]): T[] {
  const named = (value: string | undefined) => value?.trim().toLowerCase() || null;
  const name = brief.sameBy ? named(values[brief.sameBy]) : null;
  if (!name) return [];
  return items.filter((item) => named(item.tags.find((t) => t[0] === brief.sameBy)?.[1]) === name);
}

export function draftItem(opened: HeaderEvent, values: ItemValues, options: DraftOptions): ItemDraft {
  const community = communityOf(opened, options.headerAt);
  if ("why" in community) {
    const message = `${community.why}, so there is no list to file the item under.`;
    return {
      filedUnder: null,
      item: null,
      problems: [{ code: "list-unreachable", field: null, message, blocking: true }],
      resolved: null,
    };
  }
  const filedUnder = definitionOf(community.header);
  const list = writtenBy(filedUnder, options);
  // The definitions say what an item carries; the community list is where it goes.
  const written = itemTemplate(list, values, options.tail);
  const at = options.address?.(values) ?? null;
  const filed = written.tags.map((t) =>
    t[0] === "z"
      ? ["z", headerReference(filedUnder.event) ?? filedUnder.coordinate]
      : t[0] === "d" && at
        ? ["d", at]
        : t,
  );
  // `alt` stays last, as the form writes it.
  const last = filed.findIndex((t) => t[0] === "alt");
  const beside = options.also?.(values) ?? [];
  const item = {
    ...written,
    tags: last < 0 ? [...filed, ...beside] : [...filed.slice(0, last), ...beside, ...filed.slice(last)],
  };
  const check = checkItemUnder(list, item.tags, options.templates ?? new Map());
  // The form lets its author add a field of their own, shown apart from the list's. A draft may not:
  // a field the list doesn't declare is one its writer made up.
  const problems = check.problems.map((p): DraftProblem =>
    p.code === "undeclared"
      ? {
          ...p,
          message: `${list.plural} don't declare "${p.field}": a drafted item carries the list's own fields only.`,
          blocking: true,
        }
      : p,
  );
  // The check lets the protocol's own tags through (a mention, a reference, when the event lapses,
  // its address): on an item somebody published they aren't fields at all. A draft's values are
  // fields and nothing else, so one named for such a tag is a field the list doesn't declare too.
  // Without this, whoever drafts could have the person sign a mention or an expiry they never saw.
  for (const name of Object.keys(values)) {
    if (!values[name]?.trim()) continue;
    // Never a draft's to set, even where some copy of the list declares one as a field.
    if (!RESERVED.has(name) && list.fields.some((f) => f.name === name)) continue;
    if (problems.some((p) => p.code === "undeclared" && p.field === name)) continue;
    problems.push({
      code: "undeclared",
      field: name,
      message: `${list.plural} don't declare "${name}": a drafted item carries the list's own fields only.`,
      blocking: true,
    });
  }
  const { resolved } = check;
  return {
    filedUnder: item.tags.find((t) => t[0] === "z")?.[1] ?? null,
    item: problems.some((p) => p.blocking) ? null : item,
    problems,
    resolved,
  };
}
