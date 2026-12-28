/** What the conversation holds of a turn's work on lists (lib/assistant/lists): the drafts and finds of one list. */
import type { ItemValues } from "@/lib/listItem";
import type { DictionaryItem } from "@/services/dictionary";

export type ResultsEntry = {
  kind: "results";
  /** The list these were for (its coordinate): a turn that added to two lists left two of these. */
  list: string;
  drafts: string[];
  listed: DictionaryItem[];
  /** More than one thing it could have been, each as it is said and as its values: one is picked by a tap. */
  choices?: { label: string; values: ItemValues }[];
};
