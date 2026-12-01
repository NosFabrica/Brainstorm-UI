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
  /** The fields an item may carry, the required ones first: a draft carries no others. */
  fields: FieldDecl[];
}

/** The brief for the list a header was opened on: its community list's. Null when that list can't be found. */
export function listBrief(
  opened: HeaderEvent,
  options: Pick<DraftOptions, "headerAt" | "governing"> = {},
): ListBrief | null {
  const community = communityOf(opened, options.headerAt);
  if ("why" in community) return null;
  const filedUnder = definitionOf(community.header);
  const list = options.governing ?? filedUnder;
  return {
    list: headerReference(filedUnder.event) ?? filedUnder.coordinate,
    singular: list.singular,
    plural: list.plural,
    description: list.description || null,
    title: titleFieldOf(list),
    identifies: filedUnder.fields.find((f) => f.requirement === "required")?.name ?? titleFieldOf(filedUnder),
    fields: list.fields,
  };
}

/**
 * The items already on the list that name the same thing as a draft would:
 * the same value in the field that says which thing an item is (`identifies`),
 * whatever its capitals or the space around it. Finding one means there's nothing to add: the thing to do
 * is vouch for the item that's there.
 */
export function alreadyListed<T extends { tags: string[][] }>(brief: ListBrief, values: ItemValues, items: T[]): T[] {
  const named = (value: string | undefined) => value?.trim().toLowerCase() || null;
  const name = brief.identifies ? named(values[brief.identifies]) : null;
  if (!name) return [];
  return items.filter((item) => named(item.tags.find((t) => t[0] === brief.identifies)?.[1]) === name);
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
  const list = options.governing ?? filedUnder;
  // The reader's definition says what an item carries; the community list is where it goes.
  const written = itemTemplate(list, values, options.tail);
  const item = {
    ...written,
    tags: written.tags.map((t) =>
      t[0] === "z" ? ["z", headerReference(filedUnder.event) ?? filedUnder.coordinate] : t,
    ),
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
  const { resolved } = check;
  return {
    filedUnder: item.tags.find((t) => t[0] === "z")?.[1] ?? null,
    item: problems.some((p) => p.blocking) ? null : item,
    problems,
    resolved,
  };
}
