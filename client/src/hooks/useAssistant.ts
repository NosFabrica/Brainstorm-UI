/**
 * Opening the Brainstorm Assistant's chat from anywhere on a page. The chat hands itself in here
 * (components/items/assistant/AssistantProvider), so a page's parts can open it without importing it.
 */
import { createContext, useContext } from "react";
import type { HeaderEvent } from "@/lib/conceptResolution";
import type { AnswerAs } from "@/lib/answerWays";
import type { HelpAnswer, HelpAsk } from "@/lib/assistant/help";
import type { PostOn } from "@/lib/postTemplate";

/** A post something is about to be said to, or shared: attached to the message box until it's sent. */
export interface AttachedPost {
  as: AnswerAs;
  post: PostOn;
}

/** What it is opened with: words for the message box, and a post to answer or quote. */
export interface AssistantOpening {
  text: string;
  on?: AttachedPost;
}

export interface Assistant {
  /**
   * Opens it. With `say`, that is put in the message box for the person to send or change: where
   * something wasn't found, what to add is already written. With a post to answer or quote, that
   * is attached to it, with the words written for it so far, where there are any.
   */
  open: (say?: string | { on: AttachedPost; text?: string }) => void;
  /**
   * Asks the person's AI model for help with the words of an answer (lib/assistant/help), without
   * opening anything. Rejects where it fails, or is stopped.
   */
  help: (ask: HelpAsk, signal: AbortSignal) => Promise<HelpAnswer>;
  /** The list whose page is on screen, said by that page for as long as it is. */
  setPageList: (header: HeaderEvent | null) => void;
}

export const AssistantContext = createContext<Assistant | null>(null);

/** Help being asked for, on its way to whoever holds the person's AI model (AssistantDrawer). */
export interface HelpRequest {
  ask: HelpAsk;
  signal: AbortSignal;
  done: (answer: HelpAnswer) => void;
  failed: (why: unknown) => void;
}

/** The assistant, where there is one for this reader; null where there isn't. */
export const useAssistant = (): Assistant | null => useContext(AssistantContext);
