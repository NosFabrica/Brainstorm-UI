/**
 * The posts opened lately in this tab, the last one first, for picking one to answer in the chat.
 * Held in memory alone: closing the tab forgets them, and so does another Account.
 */
import type { PostOn } from "@/lib/postTemplate";

const KEPT_MOST = 10;
let opened: PostOn[] = [];

export function sawPost(post: PostOn): void {
  opened = [post, ...opened.filter((p) => p.event.id !== post.event.id)].slice(0, KEPT_MOST);
}
export const openedPosts = (): PostOn[] => opened;
export function forgetOpenedPosts(): void {
  opened = [];
}
