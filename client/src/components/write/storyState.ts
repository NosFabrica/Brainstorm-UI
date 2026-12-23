/**
 * The story editor's state (ProseMirror): what can be typed, how words put in from outside join it,
 * and where the chat's suggestions show. A suggestion is drawn over the document and is no part of
 * it, so what is kept and published is the writer's words until they say otherwise.
 */
import { baseKeymap, setBlockType, toggleMark, wrapIn } from "prosemirror-commands";
import { closeHistory, history, redo, undo } from "prosemirror-history";
import { inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice, type Node, type NodeType } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, Plugin, PluginKey, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import type { StoryChange } from "@/lib/articles/article";
import { storySchema, toDoc, toMarkdown } from "@/lib/articles/markdown";

const { nodes, marks } = storySchema;

/** Each block of the document as its Markdown: read once a block, as most stay the same while one is typed in. */
const written = new WeakMap<Node, string>();
function markdownOf(block: Node): string {
  let text = written.get(block);
  if (text === undefined) written.set(block, (text = toMarkdown(nodes.doc.create(null, block))));
  return text;
}

/** The part of the document a suggestion is for: empty, where it only adds. Null where its words are gone. */
export function placeOf(doc: Node, { was, after }: StoryChange): { from: number; to: number } | null {
  const blocks = doc.content.content;
  const starts = blocks.reduce<number[]>((at, block) => [...at, at[at.length - 1] + block.nodeSize], [0]);
  if (was.length) {
    const i = blocks.findIndex((_, n) => was.every((text, k) => blocks[n + k] && markdownOf(blocks[n + k]) === text));
    return i < 0 ? null : { from: starts[i], to: starts[i + was.length] };
  }
  const before = after === null ? -1 : blocks.findIndex((block) => markdownOf(block) === after);
  const at = after !== null && before < 0 ? doc.content.size : starts[before + 1];
  return { from: at, to: at };
}

/** What puts the document at `story`, touching only the blocks that differ; null where none does. */
export function withStory(state: EditorState, story: string): Transaction | null {
  const next = toDoc(story);
  const start = state.doc.content.findDiffStart(next.content);
  if (start === null) return null;
  const [was, now] = [state.doc.content.content, next.content.content];
  let head = 0;
  while (head < was.length && head < now.length && was[head].eq(now[head])) head++;
  let tail = 0;
  while (
    tail < was.length - head &&
    tail < now.length - head &&
    was[was.length - 1 - tail].eq(now[now.length - 1 - tail])
  )
    tail++;
  const size = (blocks: readonly Node[]) => blocks.reduce((n, block) => n + block.nodeSize, 0);
  return state.tr.replaceWith(
    size(was.slice(0, head)),
    state.doc.content.size - size(was.slice(was.length - tail)),
    now.slice(head, now.length - tail),
  );
}

/** Whether the cursor is on a line with nothing on it: where / asks what to put there. */
export const onEmptyLine = ({ selection: { empty, $from } }: EditorState): boolean =>
  empty && $from.depth === 1 && $from.parent.type === nodes.paragraph && !$from.parent.content.size;

/** Which block the cursor is in, from none. */
export const blockAt = (state: EditorState): number => state.selection.$from.index(0);

/** A link as a person types one; null for what isn't an address on the web or on Nostr. */
export function linkOf(said: string): string | null {
  const text = said.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^nostr:[a-z0-9]+$/i.test(text)) return text;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    return ["http:", "https:"].includes(url.protocol) && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

/** Whether what is selected has a mark, or is in a block of a kind. */
export function isOn(
  state: EditorState,
  what: "strong" | "em" | "link" | "blockquote" | "bullet_list" | "ordered_list",
): boolean {
  const { from, to, $from, empty } = state.selection;
  if (what === "blockquote" || what === "bullet_list" || what === "ordered_list")
    return Array.from({ length: $from.depth }, (_, d) => $from.node(d).type).includes(nodes[what]);
  const mark = marks[what];
  return empty ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark);
}

export const bold = toggleMark(marks.strong);
export const italic = toggleMark(marks.em);
/** A heading of a level, or plain words again where it already is one. */
export const heading =
  (level: 2 | 3): Command =>
  (state, dispatch, view) =>
    (headingLevel(state) === level ? setBlockType(nodes.paragraph) : setBlockType(nodes.heading, { level }))(
      state,
      dispatch,
      view,
    );
export const headingLevel = ({ selection: { $from } }: EditorState): number =>
  $from.parent.type === nodes.heading ? ($from.parent.attrs.level as number) : 0;
/** A line across, after the block the cursor is in, and somewhere to go on writing under it. */
export const divider: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const empty = $from.depth === 1 && !$from.parent.content.size;
  const [from, to] = $from.depth ? [empty ? $from.before(1) : $from.after(1), $from.after(1)] : [0, 0];
  const tr = state.tr.replaceWith(from, to, [nodes.horizontal_rule.create(), nodes.paragraph.create()]);
  dispatch?.(tr.setSelection(TextSelection.near(tr.doc.resolve(from + 2))).scrollIntoView());
  return true;
};
/** Takes the block out of the quote or the list it is in. */
const outOf =
  (type: NodeType): Command =>
  (state, dispatch) => {
    if (type !== nodes.blockquote) return liftListItem(nodes.list_item)(state, dispatch);
    const { $from, $to } = state.selection;
    const range = $from.blockRange($to, (node) => node.type === type);
    if (range) dispatch?.(state.tr.lift(range, range.depth - 1).scrollIntoView());
    return !!range;
  };
const inOrOut =
  (what: "blockquote" | "bullet_list" | "ordered_list", put: Command): Command =>
  (state, dispatch, view) =>
    isOn(state, what) ? outOf(nodes[what])(state, dispatch) : put(state, dispatch, view);
export const quote = inOrOut("blockquote", wrapIn(nodes.blockquote));
export const bullets = inOrOut("bullet_list", wrapInList(nodes.bullet_list));
export const numbers = inOrOut("ordered_list", wrapInList(nodes.ordered_list));
/** Links what is selected, or with no address takes the link off. */
export const link =
  (href: string | null): Command =>
  (state, dispatch) => {
    const { from, to, empty } = state.selection;
    // With nothing selected, the address is what it says.
    if (empty) {
      if (href) dispatch?.(state.tr.replaceSelectionWith(storySchema.text(href, [marks.link.create({ href })]), false));
      return !!href;
    }
    const off = state.tr.removeMark(from, to, marks.link);
    dispatch?.(href ? off.addMark(from, to, marks.link.create({ href })) : off);
    return true;
  };

const hardBreak: Command = (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
  return true;
};

/** What a suggestion is drawn with: made by the component, which has its buttons. */
export type DrawChange = (change: StoryChange) => HTMLElement;
const suggested = new PluginKey<{ changes: StoryChange[]; shown: DecorationSet }>("suggested");

function drawn(doc: Node, changes: StoryChange[], draw: DrawChange): DecorationSet {
  return DecorationSet.create(
    doc,
    changes.flatMap((change) => {
      const place = placeOf(doc, change);
      if (!place) return [];
      const old: Decoration[] = [];
      doc.nodesBetween(place.from, place.to, (node, pos, parent) => {
        if (parent === doc && pos >= place.from && pos < place.to)
          old.push(Decoration.node(pos, pos + node.nodeSize, { class: "story-old" }));
        return false;
      });
      return [
        ...old,
        Decoration.widget(place.to, () => draw(change), { key: change.id, side: 1, stopEvent: () => true }),
      ];
    }),
  );
}

const suggestions = (draw: DrawChange) =>
  new Plugin<{ changes: StoryChange[]; shown: DecorationSet }>({
    key: suggested,
    state: {
      init: () => ({ changes: [], shown: DecorationSet.empty }),
      apply: (tr, was) => {
        const changes = (tr.getMeta(suggested) as StoryChange[] | undefined) ?? was.changes;
        if (changes === was.changes && !tr.docChanged) return was;
        return { changes, shown: changes.length ? drawn(tr.doc, changes, draw) : DecorationSet.empty };
      },
    },
    props: { decorations: (state) => suggested.getState(state)?.shown },
  });

/** What shows the suggestions there are now. */
export const showChanges = (state: EditorState, changes: StoryChange[]): Transaction =>
  state.tr.setMeta(suggested, changes).setMeta("addToHistory", false);

const arriving = new PluginKey<DecorationSet>("arriving");
/** Photos being sent: each drawn where it will stand, and no part of the document until it is there. */
const arrivals = new Plugin<DecorationSet>({
  key: arriving,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, was) => {
      const said = tr.getMeta(arriving) as { add?: Decoration; drop?: string } | undefined;
      const now = was.map(tr.mapping, tr.doc);
      if (said?.add) return now.add(tr.doc, [said.add]);
      return said?.drop ? now.remove(now.find(undefined, undefined, (spec) => spec.key === said.drop)) : now;
    },
  },
  props: { decorations: (state) => arriving.getState(state) },
});

/** Holds a photo's place, drawn as `box`: under the block `at` is in, or the cursor. */
export function photoComing(state: EditorState, id: string, box: HTMLElement, at?: number): Transaction {
  const spot = at === undefined ? state.selection.$to : state.doc.resolve(at);
  const pos = spot.depth ? spot.after(1) : spot.pos;
  const add = Decoration.widget(pos, () => box, { key: id, side: 1, stopEvent: () => true });
  return state.tr.setMeta(arriving, { add }).setMeta("addToHistory", false);
}

export const photoGone = (state: EditorState, id: string): Transaction =>
  state.tr.setMeta(arriving, { drop: id }).setMeta("addToHistory", false);

/** Puts the photo in the place held for it, over an empty line there; null where that place is gone. */
export function photoArrived(
  state: EditorState,
  id: string,
  photo: { src: string; alt: string; title: string | null },
): Transaction | null {
  const [held] = arriving.getState(state)?.find(undefined, undefined, (spec) => spec.key === id) ?? [];
  if (!held) return null;
  const spot = state.doc.resolve(held.from);
  if (spot.depth) return null;
  const before = spot.nodeBefore;
  const blank = before?.type === nodes.paragraph && !before.content.size;
  const block = nodes.paragraph.create(null, nodes.image.create(photo));
  // Somewhere to go on writing under it.
  const next = spot.nodeAfter?.isTextblock ? [] : [nodes.paragraph.create()];
  return closeHistory(
    state.tr
      .replaceWith(held.from - (blank ? before.nodeSize : 0), held.from, [block, ...next])
      .setMeta(arriving, { drop: id }),
  );
}

/** Takes out the photo at `pos`, and its line where it is alone on it. Undone on its own, however soon after. */
export function photoOut(state: EditorState, pos: number): Transaction {
  const spot = state.doc.resolve(pos);
  const alone = spot.depth === 1 && spot.parent.childCount === 1 && state.doc.childCount > 1;
  const [from, to] = alone ? [spot.before(), spot.after()] : [pos, pos + (spot.nodeAfter?.nodeSize ?? 0)];
  return closeHistory(state.tr.delete(from, to));
}

/** What is pasted, without pictures that are only in the clipboard or on this computer: nobody else could load them. */
export function onTheWeb(slice: Slice): Slice {
  const keep = (content: Fragment): Fragment => {
    const kept: Node[] = [];
    content.forEach((node) => {
      if (node.type === nodes.image && !/^https?:\/\//i.test(node.attrs.src as string)) return;
      kept.push(node.isText || node.isLeaf ? node : node.copy(keep(node.content)));
    });
    return Fragment.from(kept);
  };
  return new Slice(keep(slice.content), slice.openStart, slice.openEnd);
}

const invitation = (words: string) =>
  new Plugin({
    props: {
      decorations: ({ doc }) =>
        doc.childCount === 1 && doc.firstChild!.isTextblock && !doc.firstChild!.content.size
          ? DecorationSet.create(doc, [
              Decoration.node(0, doc.firstChild!.nodeSize, { class: "story-empty", "data-invite": words }),
            ])
          : null,
    },
  });

/** Words pasted without a format may be Markdown: read as it, as that is what they are kept as. */
const pastedText = new Plugin({
  props: { clipboardTextParser: (text) => Slice.maxOpen(toDoc(text).content), transformPasted: onTheWeb },
});

export function startState(
  story: string,
  { draw = () => document.createElement("div"), invite = "" }: { draw?: DrawChange; invite?: string } = {},
): EditorState {
  return EditorState.create({
    doc: toDoc(story),
    plugins: [
      inputRules({
        rules: [
          textblockTypeInputRule(/^#{1,3}\s$/, nodes.heading, { level: 2 }),
          wrappingInputRule(/^\s*>\s$/, nodes.blockquote),
          wrappingInputRule(/^\s*[-+*]\s$/, nodes.bullet_list),
          wrappingInputRule(/^(\d+)\.\s$/, nodes.ordered_list, (match) => ({ order: Number(match[1]) })),
        ],
      }),
      keymap({
        "Mod-z": undo,
        "Shift-Mod-z": redo,
        "Mod-y": redo,
        "Mod-b": bold,
        "Mod-i": italic,
        Backspace: undoInputRule,
        Enter: splitListItem(nodes.list_item),
        "Shift-Enter": hardBreak,
        // Tab stays the way out of the editor, for whoever has only a keyboard.
        "Mod-[": liftListItem(nodes.list_item),
        "Mod-]": sinkListItem(nodes.list_item),
      }),
      keymap(baseKeymap),
      history(),
      suggestions(draw),
      invitation(invite),
      arrivals,
      pastedText,
    ],
  });
}
