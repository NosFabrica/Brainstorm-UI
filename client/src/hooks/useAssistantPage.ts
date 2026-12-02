/**
 * The Brainstorm Assistant's own page (/assistant): where the assistant
 * draws itself full size, with the Account's conversations beside the one
 * that's open. The page is the app's and names nothing of the assistant; what
 * draws there is supplied from the app's root, as a list page's add-on is
 * (useListPageAddOn, ADR 0007). With none supplied (nobody signed in who has
 * an assistant), there is no assistant to show.
 */
import { createContext, useContext } from "react";

export interface AssistantPage {
  /**
   * Hands the assistant the element to draw in, and takes it back (null) when the page is left:
   * the assistant is then a drawer again, with the same conversation. A ref for the element.
   */
  hold: (element: HTMLElement | null) => void;
}

export const AssistantPageContext = createContext<AssistantPage | null>(null);

export const useAssistantPage = (): AssistantPage | null => useContext(AssistantPageContext);
