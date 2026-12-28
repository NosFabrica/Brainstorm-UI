/**
 * What waits for the person, for the chat's opening screen: who answered them lately and hasn't
 * been answered. Read from the relays as the screen opens, and by no model.
 */
import type { NostrEvent } from "nostr-tools";
import { COMMENT_KIND, replyRefs } from "@/lib/noteRefs";
import type { PostOn } from "@/lib/postTemplate";
import { readNotices } from "@/services/assistant/notices";
import { fetchEventsByAuthors } from "@/services/nostr";

export interface Waiting {
  post: PostOn;
  what: "reply" | "comment";
}

const SHOWN_MOST = 3;
/** Looked at, to find those: most of a talkative week may be answered already. */
const LOOKED_AT = 20;
/** Past this, nobody is waiting for an answer. */
const WINDOW_S = 14 * 24 * 60 * 60;

/** Which of these the person has answered. Not known is not answered. */
async function answeredBy(me: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const theirs = await fetchEventsByAuthors([me], { kinds: [1, COMMENT_KIND], "#e": ids, limit: 200 }).catch(
    (): NostrEvent[] => [],
  );
  return new Set(theirs.flatMap((e) => replyRefs(e).parentId ?? []));
}

export async function readWaiting(me: string): Promise<Waiting[]> {
  const since = Math.floor(Date.now() / 1000) - WINDOW_S;
  const { shown } = await readNotices(me, { limit: LOOKED_AT, answersOnly: true });
  const lately = shown.flatMap(({ row: { event, what }, who }): Waiting[] =>
    (what === "reply" || what === "comment") && event.created_at >= since
      ? [{ post: { event, author: who[0] }, what }]
      : [],
  );
  const answered = await answeredBy(
    me,
    lately.map((w) => w.post.event.id),
  );
  return lately.filter((w) => !answered.has(w.post.event.id)).slice(0, SHOWN_MOST);
}
