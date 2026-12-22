/**
 * Reply (or Comment) and Quote for the post on screen: each opens the Brainstorm Assistant's chat
 * with the post attached, where it is written, looked over and published. As buttons under the
 * post, and as rows of its ⋯ menu. Nothing is drawn where the reader has no assistant, where the
 * thing can't be answered from here (lib/postTemplate `cantAnswer`), or for what is switched off.
 */
import { MessageCircle, Quote, Reply } from "lucide-react";
import type { NostrEvent } from "nostr-tools";
import { useAssistant, type AttachedPost } from "@/hooks/useAssistant";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { FEATURES } from "@/config/featureFlags";
import type { MinimalEvent } from "@/lib/noteRefs";
import { cantAnswer } from "@/lib/postTemplate";

const WAYS = {
  reply: { label: "Reply", Icon: Reply },
  comment: { label: "Comment", Icon: MessageCircle },
  quote: { label: "Quote", Icon: Quote },
} as const;

/** What can be done with a thing from here, for this reader. */
export function useAnswerWays(shown: MinimalEvent): AttachedPost["as"][] {
  const assistant = useAssistant();
  // As relays served it, its signature with it: MinimalEvent only leaves that out of the type.
  if (!assistant || cantAnswer(shown as NostrEvent)) return [];
  const answer = shown.kind === 1 ? "reply" : "comment";
  return [
    ...((answer === "reply" ? FEATURES.chatReplies : FEATURES.chatComments) ? [answer as AttachedPost["as"]] : []),
    ...(FEATURES.chatQuotes ? (["quote"] as const) : []),
  ];
}

export function AnswerPost({ event, author, as }: { event: MinimalEvent; author: string; as: "buttons" | "menu" }) {
  const assistant = useAssistant();
  const ways = useAnswerWays(event);
  if (!assistant || !ways.length) return null;
  const open = (way: AttachedPost["as"]) =>
    assistant.open({ on: { as: way, post: { event: event as NostrEvent, author } } });
  if (as === "menu")
    return (
      <>
        {ways.map((way) => {
          const { label, Icon } = WAYS[way];
          return (
            <DropdownMenuItem
              key={way}
              className="gap-2"
              // Once the menu has gone, and given the focus back: the chat then takes it for its box.
              onSelect={() => setTimeout(() => open(way), 0)}
              data-testid={`menu-${way}`}
            >
              <Icon className="h-4 w-4" />
              {label}
            </DropdownMenuItem>
          );
        })}
      </>
    );
  return (
    <div className="mt-3 flex flex-wrap gap-2" data-testid="answer-post">
      {ways.map((way) => {
        const { label, Icon } = WAYS[way];
        return (
          <Button
            key={way}
            type="button"
            variant="outline"
            size="sm"
            onClick={() => open(way)}
            className="rounded-full"
          >
            <Icon aria-hidden />
            {label}
          </Button>
        );
      })}
    </div>
  );
}
