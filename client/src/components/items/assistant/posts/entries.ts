/** What the conversation holds of a post a turn drafted (lib/assistant/posts): where its card stands. */
import type { PostDraft } from "@/lib/assistant";

/** A post drafted, by its key: shown in the last turn that drafted it. The post itself is held apart (`HeldPost`). */
export type PostEntry = {
  kind: "post";
  key: string;
  /** The draft on the Create page it was moved to (chatDrafts `toCreate`). */
  created?: string;
};

export const postEntries = (posts: PostDraft[]): PostEntry[] => posts.map((p) => ({ kind: "post", key: p.key }));
