/**
 * "Ask Brainstorm", first in a ⋯ menu: opens the chat, in a post's menu with that post as what it
 * is looking at. Nothing for a reader who has no chat (hooks/useAssistant).
 */
import { useEffect, useRef } from "react";
import type { NostrEvent } from "nostr-tools";
import { BrainLogo } from "@/components/BrainLogo";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useAssistant } from "@/hooks/useAssistant";
import type { MinimalEvent } from "@/lib/noteRefs";
import { cn } from "@/lib/utils";

export function AskMenuItem({
  event,
  author = "",
  className,
}: {
  event?: MinimalEvent;
  author?: string;
  className?: string;
}) {
  const assistant = useAssistant();
  // Opened once the menu has gone, which gives the page its pointer and its focus back last: opened
  // before that, a phone's page stays frozen under the chat.
  const chosen = useRef(false);
  const ask = useRef(() => {});
  useEffect(() => {
    ask.current = () =>
      assistant?.open(event && { about: { kind: "post", on: { event: event as NostrEvent, author } } });
  });
  useEffect(
    () => () => {
      if (chosen.current) setTimeout(() => ask.current(), 0);
    },
    [],
  );
  if (!assistant) return null;
  return (
    <DropdownMenuItem
      className={cn("gap-2", className)}
      onSelect={() => void (chosen.current = true)}
      data-testid="menu-ask"
    >
      <span aria-hidden className="flex">
        <BrainLogo size={16} mono />
      </span>
      Ask Brainstorm
    </DropdownMenuItem>
  );
}
