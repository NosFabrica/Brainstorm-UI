/**
 * The way in to the Brainstorm Assistant from where something wasn't found: a
 * search that came back empty offers to add what was searched for. It opens
 * the assistant with "Add <the words>" in the message box, the person's to
 * send or change. Nothing is sent for them.
 *
 * Nothing shows where the reader has no assistant yet (AssistantProvider).
 */
import { BrainLogo } from "@/components/BrainLogo";
import { useAssistant } from "@/components/items/assistant/AssistantProvider";
import { wayInFromSearch } from "@/components/items/assistant/chatName";

export function AddWithAssistant({ words }: { words: string }) {
  const assistant = useAssistant();
  const what = words.replace(/\s+/g, " ").trim();
  if (!assistant || !what) return null;
  return (
    <button
      type="button"
      onClick={() => assistant.open(`Add ${what}`)}
      className="flex items-center gap-2 text-left text-sm text-brand-link hover:underline"
      data-testid="add-with-assistant"
    >
      <span aria-hidden className="flex">
        <BrainLogo size={16} mono />
      </span>
      {wayInFromSearch(what)}
    </button>
  );
}
