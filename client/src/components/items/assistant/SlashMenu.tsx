/**
 * The / menu of the chat's message box: what can be done here, by name, from the skills themselves
 * (brainstorm-assistant-skills, the `slash` line of each). Opened by a / or by the + beside the box,
 * for whoever wouldn't think to type one. Picking puts plain words in the box for the person to
 * finish, so what is sent reads as something said, and no model is taught a /.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import {
  BarChart3,
  Bell,
  CalendarDays,
  Compass,
  LayoutDashboard,
  FileText,
  ListPlus,
  MessageCircle,
  PenLine,
  Plus,
  Quote,
  Rows3,
  Reply,
  Rss,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Vote,
  type LucideIcon,
} from "lucide-react";
import type { SlashItem } from "@/lib/assistant/instructions/format";
import { cn } from "@/lib/utils";
import { isTouchScreen } from "@/lib/touchScreen";

/** A picture for those that have one here; a skill added later has the plain one until it's given its own. */
const ICONS: Record<string, LucideIcon> = {
  post: PenLine,
  article: FileText,
  reply: Reply,
  answer: Reply,
  comment: MessageCircle,
  quote: Quote,
  thread: Rows3,
  event: CalendarDays,
  poll: Vote,
  list: ListPlus,
  find: Compass,
  search: Search,
  trending: BarChart3,
  feed: Rss,
  replies: Bell,
  summarize: ScrollText,
  setting: Settings,
  screen: LayoutDashboard,
};
export const slashIcon = (slash: string): LucideIcon => ICONS[slash] ?? Sparkles;

export interface SlashMenuState {
  open: boolean;
  found: SlashItem[];
  at: number;
  id: string;
  /** Its words go in the box, before anything already typed there, with the cursor after them. */
  pick: (item: SlashItem) => void;
  /** The mouse moved onto one: it is the one picked out, as if by the keys. */
  over: (i: number) => void;
  /** The + pressed: opened with the box as it is, and put away at a second press. */
  toggle: () => void;
  /** What was typed in the box: a whole name and a space picks it. */
  type: (text: string) => void;
  /** A key in the box. True where the menu took it. */
  key: (e: KeyboardEvent) => boolean;
  close: () => void;
  /** For the box, so a screen reader hears which is picked. */
  box: { "aria-controls"?: string; "aria-activedescendant"?: string; "aria-autocomplete": "list" };
}

export function useSlashMenu(
  items: SlashItem[],
  said: string,
  setSaid: (text: string) => void,
  box?: RefObject<HTMLTextAreaElement | null>,
  /** Does what one is for there and then, in place of its words in the box; false for those it leaves. */
  take?: (item: SlashItem) => boolean,
): SlashMenuState {
  const id = useId();
  // What the box held when the + was pressed. Any change to it, typed, picked or sent, is done with the menu.
  const [pressedOn, setPressedOn] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const typed = items.length ? /^\/(\S*)$/.exec(said)?.[1].toLowerCase() : undefined;
  const pressed = pressedOn === said && items.length > 0;
  const open = typed !== undefined || pressed;
  const name = typed ?? "";
  const found = open ? items.filter((i) => i.slash.startsWith(name) || i.title.toLowerCase().includes(name)) : [];
  // What was picked out was of another list: each letter starts at the top.
  const [was, setWas] = useState(typed);
  if (was !== typed) {
    setWas(typed);
    setAt(0);
  }
  const pick = (item: SlashItem) => {
    if (take?.(item)) {
      if (typed !== undefined) setSaid("");
      setPressedOn(null);
      return;
    }
    // What another pick put there goes with it; the person's own words stay.
    const other = items.find((i) => said.startsWith(i.starts));
    const own = typed !== undefined ? "" : said.slice(other?.starts.length ?? 0).trim();
    setSaid(own ? `${item.starts.trimEnd()} ${own}` : item.starts);
    setPressedOn(null);
    box?.current?.focus();
  };
  const close = () => {
    if (typed !== undefined) setSaid("");
    setPressedOn(null);
  };
  return {
    open,
    found,
    at,
    id,
    pick,
    close,
    over: setAt,
    toggle: () => {
      if (open) return close();
      setAt(0);
      setPressedOn(said);
      // At a desk its keys work from the box. On a phone that would bring the keyboard up over the menu.
      if (!isTouchScreen()) box?.current?.focus();
    },
    type: (text) => {
      const named = /^\/(\S+)\s$/.exec(text)?.[1].toLowerCase();
      const item = named && items.find((i) => i.slash === named);
      if (item && take?.(item)) setSaid("");
      else setSaid(item ? item.starts : text);
    },
    key: (e) => {
      if (!open || e.nativeEvent.isComposing) return false;
      const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (move && found.length) setAt((at + move + found.length) % found.length);
      else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && found.length) pick(found[at]);
      else if (e.key === "Escape") close();
      else return false;
      e.preventDefault();
      return true;
    },
    box: {
      "aria-autocomplete": "list",
      ...(open && found.length && { "aria-controls": id, "aria-activedescendant": `${id}-${found[at].slash}` }),
    },
  };
}

export function SlashMenu({ menu }: { menu: SlashMenuState }) {
  const { open, found, at, id, pick, over } = menu;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = list.current?.querySelector('[aria-selected="true"]');
    // One under the mouse is in sight: moved, the next would come under it.
    if (!row?.matches(":hover")) row?.scrollIntoView({ block: "nearest" });
  }, [at, found.length]);
  if (!open) return null;
  return (
    <div className="mb-2 overflow-hidden rounded-2xl border border-border bg-popover shadow-lg">
      {found.length ? (
        <div
          ref={list}
          id={id}
          role="listbox"
          aria-label="What I can do"
          className="max-h-[min(24rem,45dvh)] overflow-y-auto p-1.5"
          data-testid="assistant-slash"
        >
          {found.map((item, i) => {
            const Icon = slashIcon(item.slash);
            return (
              <div
                key={item.slash}
                id={`${id}-${item.slash}`}
                role="option"
                aria-selected={i === at}
                data-slash={item.slash}
                // The box keeps the cursor: what is picked is there to be finished.
                onMouseDown={(e) => e.preventDefault()}
                // As it moves, not as it lies there: a list scrolled by the keys passes under a still mouse.
                onPointerMove={(e) => e.pointerType !== "touch" && i !== at && over(i)}
                onClick={() => pick(item)}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-2",
                  i === at && "bg-slate-100 dark:bg-slate-800",
                )}
              >
                <Icon className="h-4 w-4 shrink-0 text-slate-600 dark:text-slate-300" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">{item.title}</span>
                  <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{item.hint}</span>
                </span>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400" aria-hidden>
                  /{item.slash}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="px-3 py-3 text-sm text-slate-600 dark:text-slate-300" data-testid="assistant-slash-none">
          Nothing here goes by that name. Say it in your own words and I&apos;ll work it out.
        </p>
      )}
    </div>
  );
}

/** The + beside the message box: the same menu, in sight. */
export function SlashButton({ menu, disabled }: { menu: SlashMenuState; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={menu.toggle}
      disabled={disabled}
      aria-label="What I can do"
      aria-haspopup="listbox"
      aria-expanded={menu.open}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/40 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
      data-testid="assistant-plus"
    >
      <Plus className={cn("h-5 w-5 transition-transform", menu.open && "rotate-45")} aria-hidden />
    </button>
  );
}
