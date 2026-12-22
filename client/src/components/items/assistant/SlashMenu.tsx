/**
 * The / menu of the chat's message box: what can be done here, by name, from the skills themselves
 * (brainstorm-assistant-skills, the `slash` line of each). Picking one puts plain words in the box
 * for the person to finish, so what is sent reads as something said, and no model is taught a /.
 */
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import {
  BarChart3,
  ListPlus,
  MessageCircle,
  PenLine,
  Quote,
  Reply,
  Rss,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import type { SlashItem } from "@/lib/assistant/instructions/format";
import { cn } from "@/lib/utils";

/** A picture for those that have one here; a skill added later has the plain one until it's given its own. */
const ICONS: Record<string, LucideIcon> = {
  post: PenLine,
  reply: Reply,
  comment: MessageCircle,
  quote: Quote,
  list: ListPlus,
  search: Search,
  trending: BarChart3,
  feed: Rss,
  summarize: ScrollText,
  setting: Settings,
};

export interface SlashMenuState {
  open: boolean;
  found: SlashItem[];
  at: number;
  id: string;
  pick: (item: SlashItem) => void;
  /** What was typed in the box: a whole name and a space picks it. */
  type: (text: string) => void;
  /** A key in the box. True where the menu took it. */
  key: (e: KeyboardEvent) => boolean;
  close: () => void;
  /** For the box, so a screen reader hears which is picked. */
  box: { "aria-controls"?: string; "aria-activedescendant"?: string; "aria-autocomplete": "list" };
}

export function useSlashMenu(items: SlashItem[], said: string, setSaid: (text: string) => void): SlashMenuState {
  const id = useId();
  const [at, setAt] = useState(0);
  const typed = items.length ? /^\/(\S*)$/.exec(said)?.[1].toLowerCase() : undefined;
  const open = typed !== undefined;
  const found = open ? items.filter((i) => i.slash.startsWith(typed) || i.title.toLowerCase().includes(typed)) : [];
  // What was picked out was of another list: each letter starts at the top.
  const [was, setWas] = useState(typed);
  if (was !== typed) {
    setWas(typed);
    setAt(0);
  }
  const pick = (item: SlashItem) => setSaid(item.starts);
  return {
    open,
    found,
    at,
    id,
    pick,
    close: () => setSaid(""),
    type: (text) => {
      const named = /^\/(\S+)\s$/.exec(text)?.[1].toLowerCase();
      const item = named && items.find((i) => i.slash === named);
      setSaid(item ? item.starts : text);
    },
    key: (e) => {
      if (!open || e.nativeEvent.isComposing) return false;
      const move = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (move && found.length) setAt((at + move + found.length) % found.length);
      else if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && found.length) pick(found[at]);
      else if (e.key === "Escape") setSaid("");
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
  const { open, found, at, id, pick } = menu;
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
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
            const Icon = ICONS[item.slash] ?? Sparkles;
            return (
              <div
                key={item.slash}
                id={`${id}-${item.slash}`}
                role="option"
                aria-selected={i === at}
                data-slash={item.slash}
                // The box keeps the cursor: what is picked is there to be finished.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(item)}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-2 hover:bg-slate-100 dark:hover:bg-slate-800",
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
