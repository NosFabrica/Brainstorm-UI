/**
 * The button in the corner of every page that opens the Brainstorm Assistant.
 * Apart from the drawer it opens (AssistantDrawer), so a page carries the
 * button without the chat's code.
 */
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { BrainLogo } from "@/components/BrainLogo";
import { cornerDock, registerCornerChrome, watchCornerDock } from "@/lib/bottomChrome";
import { cn } from "@/lib/utils";
import { CHAT_NAME } from "./chatName";

export function Launcher({
  onOpen,
  onReach,
  waiting,
}: {
  onOpen: () => void;
  /** A hand on its way to it: the chat can start to load. */
  onReach: () => void;
  waiting: number;
}) {
  // A page that is all reading offers it a place in its own bar (components/CornerDock): there
  // it is one of the bar's buttons, and the corner is nobody's.
  const dock = useSyncExternalStore(watchCornerDock, cornerDock, () => null);
  // Floating, it is on every page, in the corner other floating buttons use (back to top, a
  // page's own): it says how much of the corner it takes, its height and a gap, and they stand over it.
  useEffect(() => (dock ? undefined : registerCornerChrome("3.5rem")), [dock]);
  const button = (
    <button
      type="button"
      onClick={onOpen}
      onPointerEnter={onReach}
      onPointerDown={onReach}
      onFocus={onReach}
      title={CHAT_NAME}
      className={cn(
        "flex items-center justify-center rounded-full",
        dock
          ? // Quiet, in a bar whose one filled button is the page's own.
            "relative h-9 w-9 shrink-0 bg-brand-primary/10 text-brand-primary transition-colors hover:bg-brand-primary/20 dark:bg-brand-primary/25 dark:text-brand-link"
          : // Over whatever stands at the foot of the window (lib/bottomChrome): a phone's tab bar, a player.
            "fixed bottom-[calc(1.25rem+var(--bs-bottom-chrome,0px))] right-5 z-40 h-12 w-12 bg-brand-primary text-white shadow-xl",
      )}
      data-testid="add-by-asking-open"
      data-docked={dock ? "" : undefined}
    >
      {/* Brainstorm's mark alone, in the button's own colour: the name is there to be read out, not read. */}
      <span aria-hidden className="flex">
        <BrainLogo size={dock ? 18 : 24} mono />
      </span>
      <span className="sr-only">{CHAT_NAME}</span>
      {waiting > 0 && (
        <span
          className="absolute -right-1 -top-1 min-w-5 rounded-full bg-white px-1.5 text-center text-xs font-semibold text-brand-primary shadow ring-1 ring-brand-primary/20"
          aria-label={`${waiting} ${waiting === 1 ? "draft" : "drafts"} ready to publish`}
          data-testid="assistant-waiting"
        >
          {waiting}
        </span>
      )}
    </button>
  );
  return dock ? createPortal(button, dock) : button;
}
