/**
 * The Brainstorm Assistant's own page (/assistant): where the assistant
 * draws itself full size, with the Account's conversations beside the one
 * that's open. The page is the app's and names nothing of the assistant; what
 * draws there is supplied from the app's root, as a list page's add-on is
 * (useListPageAddOn, ADR 0007). With none supplied (nobody signed in who has
 * an assistant), there is no assistant to show.
 */
import { createContext, useContext } from "react";

/** Room a page gives the assistant beside its own work (an article being written), with its own button to it. */
export interface BesidePage {
  /** Where it draws while it is open there; null while it is shut. */
  element: HTMLElement | null;
  open: () => void;
  close: () => void;
  /** Brings what it suggested on the page into sight, out from under the assistant where that covers it. */
  show: () => void;
}

export interface AssistantPage {
  /**
   * Hands the assistant the element to draw in, and takes it back (null) when the page is left:
   * the assistant is then a drawer again, with the same conversation. A ref for the element.
   */
  hold: (element: HTMLElement | null) => void;
  /** Says it has room beside this page's work, for as long as it does (null as it is left). Memoise it. */
  beside: (room: BesidePage | null) => void;
}

export const AssistantPageContext = createContext<AssistantPage | null>(null);

export const useAssistantPage = (): AssistantPage | null => useContext(AssistantPageContext);
