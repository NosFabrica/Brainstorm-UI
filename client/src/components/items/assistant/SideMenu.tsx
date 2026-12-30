/**
 * The side menu of the chat's own page, from a tablet up: a new chat, the drafts that wait, and the
 * chats. Folded, it is a strip of the same icons, each where it was. A phone has the chats in it
 * alone, in place of the conversation, and its buttons in the bar over the page.
 */
import type { MouseEvent, ReactNode } from "react";
import { FilePen, PanelLeft, SquarePen, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { HeadMark } from "./HeadMark";
import { useChatsFolded } from "./useChatsFolded";

export function SideMenu({
  browsing,
  waiting,
  tray,
  onNew,
  onDrafts,
  children,
}: {
  /** On a phone: the chats are what is shown. */
  browsing: boolean;
  /** How many drafts wait, in every conversation. */
  waiting: number;
  /** The drafts are what is shown. */
  tray: boolean;
  onNew: () => void;
  onDrafts: () => void;
  /** The chats. */
  children: ReactNode;
}) {
  const [folded, turn] = useChatsFolded();
  const fades = cn(
    "transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none",
    folded && "md:invisible md:opacity-0",
  );
  return (
    <aside
      className={cn(
        browsing ? "flex" : "hidden",
        "min-h-0 w-full flex-1 flex-col overflow-hidden border-border motion-reduce:transition-none md:flex md:flex-none md:border-r md:transition-[width] md:duration-200 md:ease-out",
        // The strip: a button, the room either side of it, and the rule.
        folded ? "md:w-[57px]" : "md:w-72",
      )}
      aria-label="Your conversations"
      data-folded={folded || undefined}
      data-testid="assistant-side-menu"
    >
      <div className="hidden shrink-0 flex-col gap-0.5 px-2.5 pb-2 pt-2.5 md:flex">
        <div className="flex items-center gap-1.5">
          <HeadMark
            label={folded ? "Show chats" : "Hide chats"}
            icon={PanelLeft}
            onClick={turn}
            testId="assistant-fold-chats"
          />
          <h2 className={cn("text-sm font-semibold", fades)}>Chats</h2>
        </div>
        <Row
          label="New chat"
          icon={SquarePen}
          folded={folded}
          fades={fades}
          onClick={onNew}
          testId="assistant-menu-new"
        />
        {(waiting > 0 || tray) && (
          <Row
            label="Drafts"
            count={waiting}
            icon={FilePen}
            folded={folded}
            fades={fades}
            pressed={tray}
            onClick={onDrafts}
            testId="assistant-menu-drafts"
          />
        )}
      </div>
      {/* It keeps its width as the menu folds, so its titles don't wrap or shorten on the way. */}
      <div className={cn("flex min-h-0 w-full flex-1 flex-col border-border md:w-72 md:border-t", fades)}>
        {children}
      </div>
    </aside>
  );
}

/** An icon, where it is however the menu stands, and its name beside it while there's room. */
function Row({
  label,
  count,
  icon: Icon,
  folded,
  fades,
  pressed,
  onClick,
  testId,
}: {
  label: string;
  count?: number;
  icon: LucideIcon;
  folded: boolean;
  fades: string;
  pressed?: boolean;
  onClick: (e: MouseEvent) => void;
  testId: string;
}) {
  const said = count === undefined ? label : `${label}: ${count} waiting`;
  const shown = !!count && (count > 99 ? "99+" : count);
  const badge =
    "flex h-4 min-w-4 items-center justify-center rounded-full bg-brand-primary px-1 text-[10px] font-bold leading-none text-white";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={said}
      title={folded ? said : undefined}
      aria-pressed={pressed}
      className="relative flex h-9 w-full items-center gap-1.5 rounded-xl text-left text-sm text-slate-600 hover:bg-slate-900/[0.06] hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary/40 aria-pressed:bg-slate-900/[0.06] aria-pressed:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-slate-100 dark:aria-pressed:bg-white/10 dark:aria-pressed:text-slate-100"
      data-testid={testId}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center">
        <Icon className="h-[18px] w-[18px]" aria-hidden />
      </span>
      <span className={cn("min-w-0 flex-1 truncate", fades)} aria-hidden>
        {label}
      </span>
      {shown && (
        <span className={cn(badge, folded ? "absolute right-0 top-0" : "mr-2.5")} aria-hidden>
          {shown}
        </span>
      )}
    </button>
  );
}
