/**
 * What waits in the chat, seen to from outside it: listed beside the person's other drafts
 * (`watchChatDrafts`, for `useAssistant().watchDrafts`), a post taken to the Create page to go on with,
 * or one thrown away. Its conversation is told, and whoever shows it reads it again.
 */
import {
  loadConversation,
  saveConversation,
  signingIn,
  waitingDrafts,
  watchChats,
  type HeldPost,
  type WaitingDraft,
} from "@/components/items/assistant/conversationStore";
import type { ChatDraft } from "@/hooks/useAssistant";
import { newArticleId } from "@/lib/articles/drafts";
import { keepPostDraft } from "@/lib/postDrafts";
import { postKindOf, textsOf } from "@/lib/postTemplate";

/** Whether the Create page can hold it: anything of its own, and not an answer. */
const fitsCreate = (post: HeldPost): boolean => postKindOf(post) === "post";

/** Moves it there, and says its id. Null where it stays: it is being signed, or the browser won't keep it. */
export function toCreate(me: string, chat: string, key: string): string | null {
  const left = loadConversation(me, chat);
  const post = left.posts?.find((p) => p.key === key);
  if (!post || !fitsCreate(post) || signingIn(me, chat) === key) return null;
  const id = newArticleId();
  const { text, then, people = [], sent, makes } = post;
  if (
    !keepPostDraft(me, {
      id,
      text,
      people,
      ...(then?.length && { then }),
      ...(sent && { sent }),
      ...(makes && { makes }),
    })
  )
    return null;
  saveConversation(
    me,
    chat,
    {
      ...left,
      posts: left.posts?.filter((p) => p.key !== key),
      entries: left.entries.map((e) => (e.kind === "post" && e.key === key ? { ...e, created: id } : e)),
    },
    true,
  );
  return id;
}

/** Lets a draft go, a post or a list's item. Not while it is being signed. */
export function discardFromChat(me: string, chat: string, key: string): void {
  if (signingIn(me, chat) === key) return;
  const left = loadConversation(me, chat);
  saveConversation(
    me,
    chat,
    { ...left, posts: left.posts?.filter((p) => p.key !== key), drafts: left.drafts.filter((d) => d.key !== key) },
    true,
  );
}

function listed(me: string, waiting: WaitingDraft): ChatDraft {
  const { chat } = waiting;
  const at = { chat: chat.id, at: chat.at };
  if ("item" in waiting) {
    const { key, values } = waiting.item;
    const words = Object.values(values).find((value) => value?.trim()) ?? "";
    return { ...at, key, words, is: "item", discard: () => discardFromChat(me, chat.id, key) };
  }
  const { post } = waiting;
  return {
    ...at,
    key: post.key,
    words: textsOf(post).find((text) => text.trim()) ?? "",
    is: post.makes?.what ?? postKindOf(post),
    then: post.then?.length,
    author: (post.answers ?? post.quotes)?.author,
    out: !!post.sent?.out.length,
    discard: () => discardFromChat(me, chat.id, post.key),
    ...(fitsCreate(post) && { toCreate: () => toCreate(me, chat.id, post.key) }),
  };
}

/** Tells the drafts that wait in the Account's conversations, now and as they change. */
export function watchChatDrafts(me: string, hear: (drafts: ChatDraft[]) => void): () => void {
  const say = () => hear(waitingDrafts(me).map((waiting) => listed(me, waiting)));
  say();
  return watchChats(me, say);
}
