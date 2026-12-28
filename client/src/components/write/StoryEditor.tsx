/**
 * The story of an article, written where it is read: set as the article reader sets it, with its
 * tools at the cursor (a + beside the line, a bar over what is selected) and in the page's own bar
 * (`bar`): along the top, or over the keyboard on a phone. What it holds is Markdown (lib/articles/markdown). The chat's suggestions
 * are drawn over it, each with Keep and a way back; it says which was pressed and changes nothing itself.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DOMSerializer } from "prosemirror-model";
import type { Command, EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";
import { useIsMobile } from "@/hooks/use-mobile";
import { ARTICLE_PROSE_CLASS } from "@/lib/articleProse";
import type { StoryChange } from "@/lib/articles/article";
import type { Size, StoryPhoto } from "@/lib/articles/photos";
import { storySchema, toDoc, toMarkdown } from "@/lib/articles/markdown";
import { cn } from "@/lib/utils";
import { DescribePhoto } from "./DescribePhoto";
import { drawComing, photoView } from "./storyPhoto";
import {
  blockAt,
  isOn,
  link,
  onEmptyLine,
  photoArrived,
  photoComing,
  photoGone,
  showChanges,
  startState,
  withStory,
} from "./storyState";
import { LineMenu, LinkForm, StoryTools } from "./StoryTools";
import "./story.css";

/** Where the cursor's line and what is selected are, in the editor's own box. */
interface Spot {
  line: number;
  selected: { x: number; y: number } | null;
}

function spotOf(view: EditorView, box: HTMLElement): Spot {
  const { state } = view;
  const at = box.getBoundingClientRect();
  const { from, to, empty } = state.selection;
  const line = view.coordsAtPos(state.selection.head);
  const ends = [view.coordsAtPos(from), view.coordsAtPos(to, -1)];
  const across = ends[0].top === ends[1].top ? (ends[0].left + ends[1].right) / 2 : (at.left + at.right) / 2;
  return {
    line: (line.top + line.bottom) / 2 - at.top,
    selected: empty ? null : { x: across - at.left, y: ends[0].top - at.top },
  };
}

function drawChange(change: StoryChange, onKeep: () => void, onDrop: () => void): HTMLElement {
  const box = document.createElement("div");
  box.className = "story-new";
  box.contentEditable = "false";
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "A suggestion from Brainstorm");
  const words = document.createElement("div");
  words.append(DOMSerializer.fromSchema(storySchema).serializeFragment(toDoc(change.text).content));
  const row = document.createElement("div");
  row.className = "story-choice not-prose";
  const button = (says: string, main: boolean, press: () => void) => {
    const made = document.createElement("button");
    made.type = "button";
    made.textContent = says;
    if (main) made.dataset.main = "";
    made.onclick = press;
    row.append(made);
  };
  button("Keep", true, onKeep);
  button(change.was.length ? "Put mine back" : "Remove", false, onDrop);
  box.append(words, row);
  return box;
}

/** The photos in what was pasted or dropped. Words copied from a page or a document may bring a picture of themselves. */
const photosFrom = (data: DataTransfer | null): File[] =>
  data && !data.getData("text/plain") ? [...data.files].filter((f) => f.type.startsWith("image/")) : [];

export default function StoryEditor({
  story,
  changes,
  focus,
  bar,
  onChange,
  onKeep,
  onDrop,
  onBlock,
  onAsk,
  photos,
}: {
  /** Markdown. Changed from outside, the editor takes what is different, and it can be undone there. */
  story: string;
  changes: StoryChange[];
  /** Whether it takes the cursor as it opens. */
  focus: boolean;
  /** Where the page keeps the tools: over the story, or on a phone under it. */
  bar: HTMLElement | null;
  onChange: (story: string) => void;
  onKeep: (change: StoryChange) => void;
  onDrop: (change: StoryChange) => void;
  /** Told which block the cursor is in. */
  onBlock?: (block: number) => void;
  onAsk?: () => void;
  /** Photos in the story, where there can be any. */
  photos?: {
    /** Sends one, and says where it is. Throws, in words for the writer. */
    send: (file: File) => Promise<string>;
    /** Told how many are on their way: published now, the story would go without them. */
    onSending: (sending: number) => void;
    sizeOf: (url: string) => Size | undefined;
    title: string;
  };
}) {
  const phone = useIsMobile();
  const box = useRef<HTMLDivElement>(null);
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [state, setState] = useState<EditorState | null>(null);
  const [focused, setFocused] = useState(false);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [menu, setMenu] = useState(false);
  const [linking, setLinking] = useState(false);
  // A phone has its tools over the keyboard: there / is only a character.
  const phoneNow = useRef(phone);
  useEffect(() => void (phoneNow.current = phone), [phone]);
  // What it last said it holds: the same words back are no news.
  const said = useRef(story);
  const start = useRef({ story, focus });
  const told = useRef({ onChange, onKeep, onDrop, onBlock, photos });
  useEffect(() => {
    told.current = { onChange, onKeep, onDrop, onBlock, photos };
  });

  const look = useCallback(() => {
    if (view.current && box.current) setSpot(spotOf(view.current, box.current));
  }, []);

  const picker = useRef<HTMLInputElement>(null);
  const sending = useRef(0);
  // One after another: a signer that asks is asked for one at a time.
  const turn = useRef(Promise.resolve());
  /** The photo whose description is being written, and what keeps it. */
  const [describing, setDescribing] = useState<{ photo: StoryPhoto; keep: (alt: string) => void } | null>(null);
  const addPhotos = useCallback((files: File[], at?: number) => {
    for (const file of files) {
      const id = crypto.randomUUID();
      const count = (by: number) => told.current.photos?.onSending((sending.current += by));
      const coming = drawComing(
        file,
        () => queue(),
        () => {
          coming.close();
          view.current?.dispatch(photoGone(view.current.state, id));
        },
      );
      const send = async () => {
        try {
          if (!view.current || !told.current.photos) return;
          const src = await told.current.photos.send(file);
          const now = view.current;
          const tr = now && photoArrived(now.state, id, { src, alt: "", title: null });
          if (tr) now.dispatch(tr);
          coming.close();
        } catch (e) {
          coming.failed(e instanceof Error && e.message ? e.message : "The photo wasn't added.");
        } finally {
          count(-1);
        }
      };
      const queue = () => {
        count(1);
        coming.sending();
        turn.current = turn.current.then(send);
      };
      const v = view.current;
      if (!v) return;
      v.dispatch(photoComing(v.state, id, coming.box, at));
      queue();
    }
  }, []);

  useLayoutEffect(() => {
    const made: EditorView = new EditorView(place.current, {
      state: startState(start.current.story, {
        invite: phoneNow.current
          ? "Write your story here."
          : "Write your story here. Type / for headings, lists and more.",
        draw: (change) =>
          drawChange(
            change,
            () => told.current.onKeep(change),
            () => told.current.onDrop(change),
          ),
      }),
      attributes: { role: "textbox", "aria-multiline": "true", "aria-label": "Your story", class: "story" },
      dispatchTransaction: (tr) => {
        const next = made.state.apply(tr);
        made.updateState(next);
        setState(next);
        if (tr.docChanged) {
          said.current = toMarkdown(next.doc);
          told.current.onChange(said.current);
        }
        if (tr.selectionSet || tr.docChanged) {
          told.current.onBlock?.(blockAt(next));
          setLinking(false);
          look();
        }
      },
      handleKeyDown: (v, e) => {
        if (phoneNow.current || e.key !== "/" || e.metaKey || e.ctrlKey || !onEmptyLine(v.state)) return false;
        look();
        setMenu(true);
        return true;
      },
      ...(told.current.photos && {
        nodeViews: {
          image: photoView({
            sizeOf: (url) => told.current.photos?.sizeOf(url),
            describe: (photo, keep) => setDescribing({ photo, keep }),
          }),
        },
        handlePaste: (_, e) => {
          const files = photosFrom(e.clipboardData);
          addPhotos(files);
          return files.length > 0;
        },
        handleDrop: (v, e, _slice, moved) => {
          const files = moved ? [] : photosFrom(e.dataTransfer);
          if (!files.length) return false;
          e.preventDefault();
          addPhotos(files, v.posAtCoords({ left: e.clientX, top: e.clientY })?.pos);
          return true;
        },
      }),
      handleDOMEvents: {
        focus: () => (setFocused(true), look(), false),
        blur: () => (setFocused(false), false),
      },
    });
    view.current = made;
    setState(made.state);
    if (start.current.focus) made.focus();
    return () => {
      view.current = null;
      made.destroy();
    };
  }, [look, addPhotos]);

  // Changed from outside: a suggestion kept, or the same article written in another tab.
  useEffect(() => {
    const v = view.current;
    if (!v || story === said.current) return;
    said.current = story;
    const tr = withStory(v.state, story);
    if (tr) v.dispatch(tr);
  }, [story]);
  useEffect(() => {
    const v = view.current;
    if (v) v.dispatch(showChanges(v.state, changes));
  }, [changes]);
  useEffect(() => {
    window.addEventListener("resize", look);
    return () => window.removeEventListener("resize", look);
  }, [look]);

  const run = (command: Command) => {
    const v = view.current;
    if (!v) return;
    command(v.state, v.dispatch, v);
    v.focus();
  };
  const linkTo = (href: string | null) => {
    setLinking(false);
    run(link(href));
  };
  const stopLinking = () => {
    setLinking(false);
    view.current?.focus();
  };
  const form = linking && state && <LinkForm linked={isOn(state, "link")} onDone={linkTo} onClose={stopLinking} />;
  const tools = (few = false) =>
    state && (
      <StoryTools
        state={state}
        run={run}
        few={few}
        named={!phone}
        onLink={() => setLinking(true)}
        onPhoto={pickPhoto}
      />
    );
  const pickPhoto = photos && (() => picker.current?.click());
  const near = "absolute z-20 rounded-xl border border-border bg-popover text-popover-foreground shadow-lg";

  return (
    <>
      {bar &&
        createPortal(
          phone && form ? (
            form
          ) : (
            <div className="flex overflow-x-auto px-2 py-1">
              <div className="mx-auto">{tools()}</div>
            </div>
          ),
          bar,
        )}
      <div ref={box} className="relative">
        <div ref={place} className={cn(ARTICLE_PROSE_CLASS, "story-place")} />
        {!phone && state && spot && (focused || menu) && (
          <div className="absolute -left-11 -translate-y-1/2" style={{ top: spot.line }}>
            <LineMenu
              state={state}
              run={run}
              open={menu}
              onOpenChange={setMenu}
              onClosed={() => view.current?.focus()}
              onAsk={onAsk}
              onPhoto={pickPhoto}
            />
          </div>
        )}
        {!phone && spot && (form || (focused && spot.selected && !menu)) && (
          <div
            className={cn(near, "-translate-x-1/2 -translate-y-full")}
            style={{
              left: `clamp(8.5rem, ${spot.selected?.x ?? 0}px, calc(100% - 8.5rem))`,
              top: (spot.selected?.y ?? spot.line - 16) - 8,
            }}
          >
            {form || <div className="p-1">{tools(true)}</div>}
          </div>
        )}
      </div>
      {photos && (
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          aria-label="Photos to add"
          onChange={(e) => {
            addPhotos([...(e.target.files ?? [])]);
            // The same one can be picked again.
            e.target.value = "";
          }}
        />
      )}
      {photos && describing && (
        <DescribePhoto
          photo={describing.photo}
          title={photos.title}
          onKeep={(alt) => {
            describing.keep(alt);
            setDescribing(null);
          }}
          onClose={() => setDescribing(null)}
        />
      )}
    </>
  );
}
