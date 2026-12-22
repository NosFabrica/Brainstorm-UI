/**
 * Opening the Brainstorm Assistant's chat from anywhere on a page. The chat hands itself in here
 * (components/items/assistant/AssistantProvider), so a page's parts can open it without importing it.
 */
import { createContext, useContext } from "react";
import type { HeaderEvent } from "@/lib/conceptResolution";
import type { PostOn } from "@/lib/postTemplate";

/** A post something is about to be said to, or shared: attached to the message box until it's sent. */
export interface AttachedPost {
  as: "reply" | "comment" | "quote";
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
   * is attached to it, and the words are the person's to type.
   */
  open: (say?: string | { on: AttachedPost }) => void;
  /** The list whose page is on screen, said by that page for as long as it is. */
  setPageList: (header: HeaderEvent | null) => void;
}

export const AssistantContext = createContext<Assistant | null>(null);

/** The assistant, where there is one for this reader; null where there isn't. */
export const useAssistant = (): Assistant | null => useContext(AssistantContext);
