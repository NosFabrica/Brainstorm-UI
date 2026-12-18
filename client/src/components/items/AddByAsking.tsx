/**
 * Adding to a list by asking, as it shows on the list's own page: one line
 * that opens the Brainstorm Assistant (components/items/assistant), and the
 * word to it that this is the list on screen, so it adds here.
 *
 * Nothing shows where the reader has no assistant yet, or on a list the
 * assistant doesn't add to: one it has no lookup for (readyLists), or one
 * the house dictionary doesn't hold (hooks/useDictionaryConcepts).
 */
import { useEffect } from "react";
import { BrainLogo } from "@/components/BrainLogo";
import { useAssistant } from "@/components/items/assistant/AssistantProvider";
import { wayInToList } from "@/components/items/assistant/chatName";
import { readyFor } from "@/components/items/assistant/lists/readyLists";
import { useDictionaryConcepts } from "@/hooks/useDictionaryConcepts";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { coordinateOf, headerNames } from "@/lib/dlistFields";

export function AddByAsking({ header }: { header: HeaderEvent }) {
  const assistant = useAssistant();
  const { shown } = useDictionaryConcepts();
  const ready = !!readyFor(header) && shown.includes(coordinateOf(header) ?? "");
  const setPageList = assistant?.setPageList;
  useEffect(() => {
    if (!ready || !setPageList) return;
    setPageList(header);
    return () => setPageList(null);
  }, [ready, setPageList, header]);

  if (!assistant || !ready) return null;
  return (
    <button
      type="button"
      onClick={() => assistant.open()}
      className="flex items-center gap-2 text-sm text-brand-link hover:underline"
      data-testid="add-by-asking-here"
    >
      <span aria-hidden className="flex">
        <BrainLogo size={16} mono />
      </span>
      {wayInToList(headerNames(header).plural || "this list")}
    </button>
  );
}
