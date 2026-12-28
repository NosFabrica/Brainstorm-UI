/**
 * A photo in the story as it is written: shown as it will be read, with its caption typed under it, and
 * what it shows and taking it out a press away. And one still on its way, in the place it will stand in.
 */
import { TextSelection } from "prosemirror-state";
import type { NodeViewConstructor } from "prosemirror-view";
import { holdPlace, type Size, type StoryPhoto } from "@/lib/articles/photos";
import { storySchema } from "@/lib/articles/markdown";
import { photoOut } from "./storyState";

const CAPTION_MOST = 200;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, says = ""): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  made.className = className;
  made.textContent = says;
  return made;
}

function button(says: string, press: () => void): HTMLButtonElement {
  const made = el("button", "", says);
  made.type = "button";
  made.onclick = press;
  return made;
}

export const photoView =
  ({
    sizeOf,
    describe,
  }: {
    sizeOf: (url: string) => Size | undefined;
    /** Asks the writer what it shows. */
    describe: (photo: StoryPhoto, keep: (alt: string) => void) => void;
  }): NodeViewConstructor =>
  (first, view, getPos) => {
    let node = first;
    // Spans: it stands in a paragraph.
    const dom = el("span", "story-photo not-prose");
    dom.contentEditable = "false";
    const picture = el("img", "");
    const caption = el("input", "story-caption");
    caption.placeholder = "Add a caption";
    caption.maxLength = CAPTION_MOST;
    caption.setAttribute("aria-label", "Caption");
    const row = el("span", "story-choice");
    const set = (attrs: { title?: string | null; alt?: string }) => {
      const pos = getPos();
      if (pos !== undefined) view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...node.attrs, ...attrs }));
    };
    const shows = button("", () =>
      describe({ url: node.attrs.src, alt: node.attrs.alt ?? "", caption: node.attrs.title ?? "" }, (alt) =>
        set({ alt }),
      ),
    );
    const remove = button("Remove", () => {
      const pos = getPos();
      if (pos === undefined) return;
      view.dispatch(photoOut(view.state, pos));
      view.focus();
    });
    remove.setAttribute("aria-label", "Remove photo");
    caption.oninput = () => set({ title: caption.value || null });
    caption.onkeydown = (e) => {
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const pos = getPos();
      if (pos === undefined) return;
      // On to the line under it, made where there is none.
      const after = view.state.doc.resolve(pos).after(1);
      const tr = view.state.tr;
      if (!view.state.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, storySchema.nodes.paragraph.create());
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
      view.focus();
    };
    const show = () => {
      const { src, alt, title } = node.attrs as { src: string; alt: string | null; title: string | null };
      if (picture.getAttribute("src") !== src) picture.src = src;
      const size = sizeOf(src);
      if (size) {
        picture.width = size.w;
        picture.height = size.h;
        Object.assign(picture.style, holdPlace(size));
      }
      picture.alt = alt ?? "";
      if (caption.value !== (title ?? "")) caption.value = title ?? "";
      shows.textContent = alt ? "Description added" : "Add a description";
    };
    show();
    row.append(shows, remove);
    dom.append(picture, caption, row);
    return {
      dom,
      update: (next) => {
        if (next.type !== node.type) return false;
        node = next;
        show();
        return true;
      },
      // What is pressed or typed in its own parts is theirs; the photo itself can be picked and moved.
      stopEvent: (e) => e.target !== picture,
      ignoreMutation: () => true,
    };
  };

/** A photo on its way: itself, faded, with what is happening under it. */
export function drawComing(file: File, again: () => void, drop: () => void) {
  const url = URL.createObjectURL(file);
  const box = el("div", "story-photo story-coming not-prose");
  box.contentEditable = "false";
  const picture = el("img", "");
  picture.src = url;
  picture.alt = "";
  picture.onerror = () => picture.remove();
  const says = el("p", "story-says");
  const row = el("div", "story-choice");
  box.append(picture, says, row);
  return {
    box,
    close: () => URL.revokeObjectURL(url),
    sending: () => {
      box.removeAttribute("data-failed");
      says.setAttribute("role", "status");
      says.textContent = "Adding your photo…";
      row.replaceChildren();
    },
    failed: (why: string) => {
      box.dataset.failed = "";
      says.setAttribute("role", "alert");
      says.textContent = why;
      row.replaceChildren(button("Try again", again), button("Remove", drop));
    },
  };
}
