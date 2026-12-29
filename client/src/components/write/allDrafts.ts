/**
 * Everything the person has begun and not published, wherever it was begun: on the Create page, in a
 * conversation with Brainstorm, or under the post it answers. The last one written first.
 */
import { useEffect, useMemo, useState } from "react";
import { useAssistant, type ChatDraft } from "@/hooks/useAssistant";
import { useAnswerDrafts, type AnswerDraft } from "@/lib/answerDrafts";
import { answerWays } from "@/lib/answerWays";
import { useArticleDrafts } from "@/lib/articles/drafts";
import { usePostDrafts } from "@/lib/postDrafts";
import type { Piece } from "@/lib/turnInto";

export type AnyDraft = { at: number; id: string } & (
  { from: "create"; piece: Piece } | { from: "chat"; draft: ChatDraft } | { from: "post"; answer: AnswerDraft }
);

export function useAllDrafts(me: string | undefined): AnyDraft[] {
  const posts = usePostDrafts(me);
  const articles = useArticleDrafts(me);
  const answers = useAnswerDrafts(me);
  const watch = useAssistant()?.watchDrafts;
  const [inChats, setInChats] = useState<ChatDraft[]>([]);
  useEffect(() => {
    if (!watch) return;
    const stop = watch(setInChats);
    return () => {
      stop();
      setInChats([]);
    };
  }, [watch]);
  return useMemo(
    () =>
      [
        ...[
          ...posts.map((draft): Piece => ({ kind: "post", draft })),
          // One opened from what is published and left as it was is no draft yet.
          ...articles.filter((d) => !d.untouched).map((draft): Piece => ({ kind: "article", draft })),
        ].map((piece): AnyDraft => ({ from: "create", piece, at: piece.draft.at, id: piece.draft.id })),
        ...answers
          .filter((d) => answerWays(d.on.event).includes(d.as))
          .map((answer): AnyDraft => ({
            from: "post",
            answer,
            at: answer.at,
            id: `${answer.as}:${answer.on.event.id}`,
          })),
        ...inChats.map((draft): AnyDraft => ({ from: "chat", draft, at: draft.at, id: `${draft.chat}:${draft.key}` })),
      ].sort((a, b) => b.at - a.at),
    [posts, articles, answers, inChats],
  );
}
