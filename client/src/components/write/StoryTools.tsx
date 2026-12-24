/**
 * The story's tools, wherever they stand: along the top of the page, over words that are selected,
 * and on a phone just over the keyboard. The + beside the line being written has the same ones by
 * name (`LineMenu`). A press leaves the cursor where it is.
 */
import { useState, type ReactNode } from "react";
import type { Command, EditorState } from "prosemirror-state";
import {
  Bold,
  Check,
  ChevronDown,
  Heading2,
  Heading3,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Redo2,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import { redo, undo } from "prosemirror-history";
import { BrainLogo } from "@/components/BrainLogo";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { bold, bullets, divider, heading, headingLevel, isOn, italic, linkOf, numbers, quote } from "./storyState";

interface Tool {
  name: string;
  icon: LucideIcon;
  run: Command;
  on?: (state: EditorState) => boolean;
}

const STYLES: Tool[] = [
  { name: "Heading", icon: Heading2, run: heading(2), on: (s) => headingLevel(s) === 2 },
  { name: "Small heading", icon: Heading3, run: heading(3), on: (s) => headingLevel(s) > 2 },
  { name: "Bulleted list", icon: List, run: bullets, on: (s) => isOn(s, "bullet_list") },
  { name: "Numbered list", icon: ListOrdered, run: numbers, on: (s) => isOn(s, "ordered_list") },
  { name: "Quote", icon: Quote, run: quote, on: (s) => isOn(s, "blockquote") },
];
const WORDS: Tool[] = [
  { name: "Bold", icon: Bold, run: bold, on: (s) => isOn(s, "strong") },
  { name: "Italic", icon: Italic, run: italic, on: (s) => isOn(s, "em") },
];
const STEPS: Tool[] = [
  { name: "Undo", icon: Undo2, run: undo },
  { name: "Redo", icon: Redo2, run: redo },
];
const DIVIDER: Tool = { name: "Divider", icon: Minus, run: divider };

/** Pressed with the cursor, and a phone's keyboard, left where they are. */
const stay = (e: { preventDefault: () => void }) => e.preventDefault();

function ToolButton({ tool, state, run }: { tool: Tool; state: EditorState; run: (command: Command) => void }) {
  const { name, icon: Icon, on } = tool;
  const pressed = on?.(state);
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={pressed}
      disabled={!tool.run(state)}
      onMouseDown={stay}
      onClick={() => run(tool.run)}
      className={cn(
        "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 disabled:opacity-35 dark:text-slate-300 sm:h-9 sm:w-9 sm:hover:bg-slate-500/10 sm:hover:text-slate-900",
        pressed && "bg-brand-primary/10 text-brand-link dark:text-brand-link",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}

const Rule = () => <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden />;

/** What the line is, by name, and what else it could be. */
function StyleMenu({ state, run }: { state: EditorState; run: (command: Command) => void }) {
  const level = headingLevel(state);
  const styles = [
    { name: "Text", on: !level, run: level ? heading(level > 2 ? 3 : 2) : null, look: "" },
    { name: "Heading", on: level === 2, run: heading(2), look: "text-lg font-bold" },
    { name: "Small heading", on: level > 2, run: heading(3), look: "font-bold" },
  ];
  const now = styles.find((style) => style.on)!.name;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Text style: ${now}`}
          className="flex h-9 w-36 items-center justify-between rounded-lg px-3 text-sm font-medium text-slate-700 hover:bg-slate-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 dark:text-slate-200"
        >
          {now} <ChevronDown className="h-4 w-4 opacity-60" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-48" onCloseAutoFocus={(e) => e.preventDefault()}>
        {styles.map(({ name, on, run: command, look }) => (
          <DropdownMenuItem key={name} onSelect={() => command && !on && setTimeout(() => run(command), 0)}>
            <span className={look}>{name}</span>
            {on && <Check className="ml-auto h-4 w-4" aria-label="Chosen" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function StoryTools({
  state,
  run,
  few = false,
  named = false,
  onLink,
  onPhoto,
  className,
}: {
  state: EditorState;
  run: (command: Command) => void;
  /** Only those for words that are selected. */
  few?: boolean;
  /** What the line is said in words, in a menu, where there is room and no keyboard to lose. */
  named?: boolean;
  /** Asks for an address to link to. */
  onLink: () => void;
  /** Asks for photos to add, where there can be any. */
  onPhoto?: () => void;
  className?: string;
}) {
  const buttons = (tools: Tool[]): ReactNode =>
    tools.map((tool) => <ToolButton key={tool.name} tool={tool} state={state} run={run} />);
  const link = (
    <ToolButton
      tool={{ name: "Link", icon: Link2, run: () => true, on: (s) => isOn(s, "link") }}
      state={state}
      run={onLink}
    />
  );
  return (
    <div role="toolbar" aria-label="Format" className={cn("flex items-center gap-0.5", className)}>
      {few ? (
        <>
          {buttons(WORDS)}
          {link}
          <Rule />
          {buttons([STYLES[0], STYLES[4]])}
        </>
      ) : (
        <>
          {buttons(WORDS)}
          {link}
          <Rule />
          {named && <StyleMenu state={state} run={run} />}
          {buttons(named ? STYLES.slice(2) : STYLES)}
          {onPhoto && (
            <ToolButton
              tool={{ name: "Photo", icon: ImageIcon, run: () => true }}
              state={state}
              // Not once the story has the cursor back: the browser opens its files only on the press itself.
              run={onPhoto}
            />
          )}
          {buttons([DIVIDER])}
          <Rule />
          {buttons(STEPS)}
        </>
      )}
    </div>
  );
}

/** Asks where to link to, in the tools' place. An address already there can be taken off. */
export function LinkForm({
  linked,
  onDone,
  onClose,
}: {
  linked: boolean;
  onDone: (href: string | null) => void;
  onClose: () => void;
}) {
  const [said, setSaid] = useState("");
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="flex items-center gap-1 p-1"
      onSubmit={(e) => {
        e.preventDefault();
        const href = linkOf(said);
        if (href) onDone(href);
        else setWrong(true);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <input
        autoFocus
        value={said}
        onChange={(e) => {
          setSaid(e.target.value);
          setWrong(false);
        }}
        inputMode="url"
        autoCapitalize="none"
        placeholder="Paste a link"
        aria-label="Link address"
        aria-invalid={wrong}
        className={cn(
          "h-9 w-56 min-w-0 flex-1 rounded-md bg-transparent px-2 text-base outline-none sm:text-sm",
          wrong && "text-red-600 dark:text-red-400",
        )}
      />
      <Button type="submit" size="sm" className="h-9">
        Link
      </Button>
      {linked && (
        <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => onDone(null)}>
          Remove
        </Button>
      )}
    </form>
  );
}

/** The + beside the line being written: what that line can be, and what can go after it. */
export function LineMenu({
  state,
  run,
  open,
  onOpenChange,
  onClosed,
  onAsk,
  onPhoto,
}: {
  state: EditorState;
  run: (command: Command) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Puts the cursor back in the story. */
  onClosed: () => void;
  /** Opens the assistant beside the article, where there is one. */
  onAsk?: () => void;
  onPhoto?: () => void;
}) {
  const item = ({ name, icon: Icon, run: command, on }: Tool) => (
    <DropdownMenuItem key={name} className="gap-2.5" onSelect={() => run(command)}>
      <Icon className="h-4 w-4" aria-hidden />
      {on?.(state) ? `${name}: back to text` : name}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="Format or insert"
          title="Format or insert"
          className="relative flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-slate-500 shadow-sm after:absolute after:-inset-1.5 after:content-[''] hover:border-brand-primary/50 hover:text-brand-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary/50 data-[state=open]:text-brand-link dark:text-slate-300"
        >
          <Plus className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", open && "rotate-45")} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-56"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
      >
        <DropdownMenuLabel className="text-xs font-medium text-slate-500 dark:text-slate-400">
          This line
        </DropdownMenuLabel>
        {STYLES.map(item)}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-medium text-slate-500 dark:text-slate-400">Insert</DropdownMenuLabel>
        {item(DIVIDER)}
        <DropdownMenuItem disabled={!onPhoto} className="gap-2.5" onSelect={onPhoto}>
          <ImageIcon className="h-4 w-4" aria-hidden />
          Photo <span className="ml-auto text-xs">{onPhoto ? "Public once added" : "Soon"}</span>
        </DropdownMenuItem>
        {onAsk && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2.5" onSelect={onAsk}>
              <span aria-hidden className="flex">
                <BrainLogo size={16} mono />
              </span>
              Ask Brainstorm
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
