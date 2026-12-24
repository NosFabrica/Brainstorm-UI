/**
 * How much waits for the person in the Assistant before the chat is loaded:
 * the drafts of the conversation it would open on, as its row in the kept list
 * says (conversationStore), and the answers begun under posts. The chat counts
 * for itself once it is there. A chunk of its own, for the reader who has the
 * Assistant: the count comes a moment after the button.
 */
import { useEffect, useMemo } from "react";
import { accountKey } from "@/lib/accountStorage";
import { useAnswerDrafts } from "@/lib/answerDrafts";
import { answerWays } from "@/lib/answerWays";

/** Where an Account's conversations are listed, the last one written first. */
export const chatListRow = (pubkey: string) => `${accountKey("brainstorm_assistant_chat", pubkey)}:chats`;

function draftsInLastChat(pubkey: string): number {
  try {
    const [last] = JSON.parse(localStorage.getItem(chatListRow(pubkey)) ?? "[]") as { drafts?: unknown }[];
    return typeof last?.drafts === "number" ? last.drafts : 0;
  } catch {
    return 0;
  }
}

export function KeptWaiting({ me, onWaiting }: { me: string; onWaiting: (count: number) => void }) {
  const drafts = useMemo(() => draftsInLastChat(me), [me]);
  const answers = useAnswerDrafts(me);
  const count = drafts + answers.filter((d) => answerWays(d.on.event).includes(d.as)).length;
  useEffect(() => onWaiting(count), [count, onWaiting]);
  return null;
}
