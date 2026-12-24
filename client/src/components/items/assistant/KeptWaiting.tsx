/**
 * How much waits for the person in the Assistant before the chat is loaded:
 * the drafts of the conversation it would open on, as its row in the kept list
 * says (conversationStore), and the answers begun under posts. The chat counts
 * for itself once it is there. Light: it is on every page.
 */
import { useMemo } from "react";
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

export function useKeptWaiting(me: string | null): number {
  const drafts = useMemo(() => (me ? draftsInLastChat(me) : 0), [me]);
  const answers = useAnswerDrafts(me);
  return drafts + answers.filter((d) => answerWays(d.on.event).includes(d.as)).length;
}
