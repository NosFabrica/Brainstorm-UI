/**
 * The skill picked for what is being said (SlashMenu), as a tag at the start of the message box: it
 * reads as the first word there, and is no part of the text, so changing the words can't break it.
 * The words run on beside it and then under it, as they would after a word.
 */
import { useLayoutEffect, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import type { SlashItem } from "@/lib/assistant/instructions/format";
import { cn } from "@/lib/utils";
import { slashIcon } from "./SlashMenu";

/** Between the tag and the first word. */
const GAP = 6;

export interface SkillTagState {
  skill: SlashItem | null;
  /** Backspace was pressed before the first word: once more and the tag goes. */
  going: boolean;
  /** The room the box's first line leaves for the tag, in pixels: none without one. */
  indent: number;
  /** The tag as drawn, to measure. */
  at: HTMLElement | null;
  drawn: (at: HTMLElement | null) => void;
  /** A key in the box. True where the tag took it. */
  key: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean;
  /** Anything else done in the box: the tag stays. */
  stay: () => void;
  takeOff: () => void;
}

export function useSkillTag(
  skill: SlashItem | null,
  setSkill: (skill: SlashItem | null) => void,
  box: RefObject<HTMLTextAreaElement | null>,
): SkillTagState {
  const [goingOf, setGoingOf] = useState<SlashItem | null>(null);
  const going = !!skill && goingOf === skill;
  const [at, drawn] = useState<HTMLElement | null>(null);
  const [wide, setWide] = useState(0);
  useLayoutEffect(() => {
    if (!at) return;
    const measure = () => setWide(at.offsetWidth);
    measure();
    // Its letters may still be loading, or be made larger.
    const resized = new ResizeObserver(measure);
    resized.observe(at);
    return () => resized.disconnect();
  }, [at, skill]);
  const stay = () => setGoingOf(null);
  const takeOff = () => {
    setSkill(null);
    stay();
    box.current?.focus();
  };
  return {
    skill,
    going,
    indent: skill && at ? wide + GAP : 0,
    at,
    drawn,
    stay,
    takeOff,
    key: (e) => {
      if (!skill || e.nativeEvent.isComposing) return false;
      const { selectionStart, selectionEnd } = e.currentTarget;
      if (e.key !== "Backspace" || selectionStart !== 0 || selectionEnd !== 0) {
        stay();
        return false;
      }
      e.preventDefault();
      // Held down to clear the words, it stops at the tag.
      if (e.repeat) return true;
      if (going) takeOff();
      else setGoingOf(skill);
      return true;
    },
  };
}

/** The message box with its tag. `children` is the box, its first line indented by the tag's `indent`. */
export function SkillBox({
  tag,
  id,
  box,
  children,
}: {
  tag: SkillTagState;
  /** The tag's id, for the box to be described by. */
  id: string;
  box: RefObject<HTMLTextAreaElement | null>;
  children: ReactNode;
}) {
  const { skill, going, at, drawn, takeOff } = tag;
  // Words longer than the box scroll in it, and the tag goes up with the line it is on.
  useLayoutEffect(() => {
    const text = box.current;
    if (!text || !at) return;
    const follow = () => at.style.setProperty("transform", `translateY(${-text.scrollTop}px)`);
    follow();
    text.addEventListener("scroll", follow, { passive: true });
    return () => text.removeEventListener("scroll", follow);
  }, [box, at]);
  const Icon = skill && slashIcon(skill.slash);
  return (
    <div className="relative flex min-w-0 flex-1 overflow-hidden">
      {children}
      {skill && Icon && (
        <span
          ref={drawn}
          data-testid="assistant-skill"
          data-going={going || undefined}
          className={cn(
            "absolute start-0 top-2 inline-flex h-6 max-w-[70%] items-center gap-1 rounded-lg ps-1.5 text-[13px] font-medium transition-colors md:top-1 md:top-1.5",
            going
              ? "bg-brand-primary text-white"
              : "bg-brand-primary/10 text-brand-deep dark:bg-brand-primary/25 dark:text-brand-link",
          )}
        >
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="truncate">{skill.title}</span>
          <button
            type="button"
            // The box keeps the cursor, and a phone its keyboard.
            onMouseDown={(e) => e.preventDefault()}
            onClick={takeOff}
            aria-label={`Take off ${skill.title}`}
            className="relative flex h-6 w-6 shrink-0 items-center justify-center rounded-lg opacity-70 after:absolute after:-inset-1.5 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary/40"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </span>
      )}
      <span id={id} className="sr-only">
        {skill && `Skill: ${skill.title}. ${skill.hint}.`}
      </span>
      <span role="status" className="sr-only">
        {skill && going && `Press Backspace again to take off ${skill.title}`}
      </span>
    </div>
  );
}

/** The skill something was said with, at the start of what was said. */
export function SaidSkill({ slash, title }: Pick<SlashItem, "slash" | "title">) {
  const Icon = slashIcon(slash);
  return (
    <span
      className="me-1.5 inline-flex items-center gap-1 rounded-md bg-white/20 px-1.5 py-0.5 align-baseline text-xs font-medium"
      data-testid="assistant-said-skill"
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden />
      {title}
    </span>
  );
}
