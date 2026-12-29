/** What the conversation holds of a post a turn drafted (lib/assistant/posts): where its card stands. */
import type { PostDraft } from "@/lib/assistant";
import type { PostWritten } from "@/lib/assistant/posts/onPage";

/** A post drafted, by its key: shown in the last turn that drafted it. The post itself is held apart (`HeldPost`). */
export type PostEntry = {
  kind: "post";
  key: string;
  /** The draft on the Create page it was moved to (chatDrafts `toCreate`). */
  created?: string;
};

/** What it did to the post on the Create page, whose words are in the drafts there (lib/postDrafts). */
export type WrittenEntry = { kind: "written" } & PostWritten;

export const postEntries = (posts: PostDraft[], onPage: PostWritten | null): (PostEntry | WrittenEntry)[] => [
  ...posts.map((p): PostEntry => ({ kind: "post", key: p.key })),
  ...(onPage ? [{ kind: "written" as const, ...onPage }] : []),
];
