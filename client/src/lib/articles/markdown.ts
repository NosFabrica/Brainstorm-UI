/**
 * An article's story between Markdown, which is how it is kept, published (NIP-23) and read by the
 * chat, and the document the editor holds. Loaded with the editor, never before.
 *
 * What the editor has no way to write (a table, page code, a footnote) is `kept`: a block shown as it
 * is and given back letter for letter, so an article made in another app loses nothing here.
 */
import {
  defaultMarkdownParser,
  defaultMarkdownSerializer,
  MarkdownParser,
  MarkdownSerializer,
  schema,
} from "prosemirror-markdown";
import { Fragment, Schema, type Node } from "prosemirror-model";
import { blocksOf } from "@/lib/articles/article";

/** A list made here has its items together: apart, it is read as so many blocks. One that came apart stays so. */
const together = (list: "bullet_list" | "ordered_list") => {
  const spec = schema.spec.nodes.get(list)!;
  return { ...spec, attrs: { ...spec.attrs, tight: { default: true } } };
};

export const storySchema = new Schema({
  nodes: schema.spec.nodes
    .update("bullet_list", together("bullet_list"))
    .update("ordered_list", together("ordered_list"))
    .addToEnd("kept", {
      group: "block",
      atom: true,
      selectable: true,
      attrs: { markdown: {} },
      toDOM: (node) => ["pre", { class: "story-kept", contenteditable: "false" }, node.attrs.markdown as string],
      parseDOM: [{ tag: "pre.story-kept", getAttrs: (dom) => ({ markdown: dom.textContent ?? "" }), priority: 60 }],
    }),
  marks: schema.spec.marks,
});

const parser = new MarkdownParser(storySchema, defaultMarkdownParser.tokenizer, {
  ...defaultMarkdownParser.tokens,
  // The title is the page's only first-level heading.
  heading: { block: "heading", getAttrs: (token) => ({ level: Math.max(2, Number(token.tag.slice(1))) }) },
});

const serializer = new MarkdownSerializer(
  {
    ...defaultMarkdownSerializer.nodes,
    kept: (state, node) => {
      // Straight to the page: `text` would escape it.
      state.write(node.attrs.markdown as string);
      state.closeBlock(node);
    },
  },
  defaultMarkdownSerializer.marks,
);

/** A block the editor can't write: a table's row of dashes, page code, a footnote, words struck through. */
const CANT_WRITE = [/^\s*\|?\s*:?-{2,}:?\s*\|/m, /<\/?[a-z][^>]*>/i, /\[\^[^\]]+\]/, /~~[^~]+~~/];
const cantWrite = (block: string) => !/^\s*(?:```|~~~)/.test(block) && CANT_WRITE.some((mark) => mark.test(block));

export function toDoc(markdown: string): Node {
  // The rest is parsed together: a list's items may stand apart, and a link's address may be further down.
  const parts: (string | Node)[] = [];
  let words: string[] = [];
  const said = () => {
    if (words.length) parts.push(words.join("\n\n"));
    words = [];
  };
  for (const block of blocksOf(markdown)) {
    if (!cantWrite(block)) {
      words.push(block);
      continue;
    }
    said();
    parts.push(storySchema.nodes.kept.create({ markdown: block }));
  }
  said();
  const blocks = parts.flatMap((part) => (typeof part === "string" ? [...parser.parse(part).content.content] : [part]));
  return storySchema.nodes.doc.create(
    null,
    blocks.length ? Fragment.from(blocks) : storySchema.nodes.paragraph.create(),
  );
}

export const toMarkdown = (doc: Node): string => serializer.serialize(doc, { tightLists: true });

/** As the editor would write it: what the chat drafts is kept the same way as what is typed. */
export const tidy = (markdown: string): string => toMarkdown(toDoc(markdown));
