/**
 * "Ask Brainstorm", first in a post's ⋯ menu: opens the chat with that post as what it is looking
 * at. Nothing for a reader who has no chat (hooks/useAssistant).
 */
import { useEffect, useRef } from "react";
import type { NostrEvent } from "nostr-tools";
import { BrainLogo } from "@/components/BrainLogo";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useAssistant } from "@/hooks/useAssistant";
import type { MinimalEvent } from "@/lib/noteRefs";

export function AskMenuItem({ event, author }: { event: MinimalEvent; author: string }) {
  const assistant = useAssistant();
  // Opened once the menu has gone, which gives the page its pointer and its focus back last: opened
  // before that, a phone's page stays frozen under the chat.
  const chosen = useRef(false);
  const ask = useRef(() => {});
  useEffect(() => {
    ask.current = () => assistant?.open({ about: { kind: "post", on: { event: event as NostrEvent, author } } });
  });
  useEffect(
    () => () => {
      if (chosen.current) setTimeout(() => ask.current(), 0);
    },
    [],
  );
  if (!assistant) return null;
  return (
    <DropdownMenuItem className="gap-2" onSelect={() => void (chosen.current = true)} data-testid="menu-ask">
      <span aria-hidden className="flex">
        <BrainLogo size={16} mono />
      </span>
      Ask Brainstorm
    </DropdownMenuItem>
  );
}
