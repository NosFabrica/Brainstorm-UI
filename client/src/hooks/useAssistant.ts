/**
 * Opening the Brainstorm Assistant's chat from anywhere on a page. The chat hands itself in here
 * (components/items/assistant/AssistantProvider), so a page's parts can open it without importing it.
 */
import { createContext, useContext, useEffect } from "react";
import type { HeaderEvent } from "@/lib/conceptResolution";
import type { AnswerAs } from "@/lib/answerWays";
import type { PhotoAsk } from "@/lib/assistant/articles/describing";
import type { HelpAnswer, HelpAsk } from "@/lib/assistant/help";
import type { OnScreen } from "@/lib/assistant/screen/screen";
import type { PostOn } from "@/lib/postTemplate";

/** A post something is about to be said to, or shared: attached to the message box until it's sent. */
export interface AttachedPost {
  as: AnswerAs;
  post: PostOn;
}

/** What it is opened with: words for the message box, a post to answer or quote, or something to be asked about. */
export interface AssistantOpening {
  text: string;
  on?: AttachedPost;
  about?: OnScreen;
  draft?: DraftInChat;
}

/** A draft that waits in one of its conversations. */
export interface DraftInChat {
  chat: string;
  key: string;
}

/** One as it is listed beside the person's other drafts. */
export interface ChatDraft extends DraftInChat {
  /** When its conversation was last written, in milliseconds. */
  at: number;
  /** The first words of it. */
  words: string;
  is: "post" | "reply" | "comment" | "quote" | "event" | "poll" | "item";
  /** How many posts go after the first, in a thread. */
  then?: number;
  /** Who it is said to, or shares. */
  author?: string;
  /** Some of it is out: a thread that stopped partway. */
  out?: boolean;
  discard: () => void;
  /** Moves it to the Create page, where that can hold it, and says its id there. Null where it stays. */
  toCreate?: () => string | null;
}

export interface Assistant {
  /**
   * Opens it. With `say`, that is put in the message box for the person to send or change: where
   * something wasn't found, what to add is already written. With a post to answer or quote, that
   * is attached to it, with the words written for it so far, where there are any. With something
   * to ask `about`, that is what it takes to be looked at, in place of the page. With a `draft`,
   * at its card, in the conversation it waits in.
   */
  open: (say?: string | { on: AttachedPost; text?: string } | { about: OnScreen } | { draft: DraftInChat }) => void;
  /**
   * Asks the person's AI model for help with the words of an answer (lib/assistant/help), or for
   * words saying what a photo shows, without opening anything. Rejects where it fails, or is stopped.
   */
  help: (ask: HelpAsk | PhotoAsk, signal: AbortSignal) => Promise<HelpAnswer>;
  /** Tells what waits to be published in its conversations, now and as that changes. Returns how to stop. */
  watchDrafts: (hear: (drafts: ChatDraft[]) => void) => () => void;
  /** The list whose page is on screen, said by that page for as long as it is. */
  setPageList: (header: HeaderEvent | null) => void;
  /** What the page on screen shows, said by that page for as long as it does (`useOnScreen`). */
  setOnScreen: (on: OnScreen | null) => void;
}

export const AssistantContext = createContext<Assistant | null>(null);

/** Help being asked for, on its way to whoever holds the person's AI model (AssistantDrawer). */
export interface HelpRequest {
  ask: HelpAsk | PhotoAsk;
  signal: AbortSignal;
  done: (answer: HelpAnswer) => void;
  failed: (why: unknown) => void;
}

/** The assistant, where there is one for this reader; null where there isn't. */
export const useAssistant = (): Assistant | null => useContext(AssistantContext);

/**
 * Says what this page shows, so the chat opened over it knows what "this" is. Memoise it: a new
 * object is a new thing on screen. Null while there is nothing to say yet.
 */
export function useOnScreen(on: OnScreen | null): void {
  const say = useAssistant()?.setOnScreen;
  useEffect(() => {
    if (!on || !say) return;
    say(on);
    return () => say(null);
  }, [on, say]);
}
