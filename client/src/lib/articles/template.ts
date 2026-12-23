/** The event an article becomes when its writer publishes it: long-form content (kind 30023, NIP-23). */
import type { NostrEvent } from "nostr-tools";
import { CLIENT_TAG } from "@/accounts/signing";
import { newArticle, type ArticleDraft } from "@/lib/articles/article";
import { photosOf, photoTags } from "@/lib/articles/photos";
import { mentionPubkeysFromContent } from "@/lib/noteRefs";
import { tagWithHint } from "@/lib/relayRouting";

export const ARTICLE_KIND = 30023;

/** A topic as it is tagged (NIP-24): lower case, without its #. Empty where nothing is left of it. */
export const topicOf = (said: string): string =>
  said
    .trim()
    .replace(/^#+/, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}_-]+/gu, "");

/** The article's own address, which later versions keep: its title, readable in a link, and its id. */
function addressOf({ title, id }: ArticleDraft): string {
  const words = title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g);
  return [...(words ?? []), id].join("-").slice(-80).replace(/^-/, "");
}

/** Throws, in words for the writer, for one that isn't ready. */
export function articleTemplate(
  draft: ArticleDraft,
  { now, hint }: { now: number; hint: (pubkey: string) => string | undefined },
): { kind: number; content: string; tags: string[][] } {
  const [title, summary, body] = [draft.title.trim(), draft.subtitle.trim(), draft.body.trim()];
  if (!title) throw new Error("Give it a title first.");
  if (!body) throw new Error("There's nothing written yet.");
  const before = draft.published;
  const topics = [...new Set(draft.topics.map(topicOf).filter(Boolean))];
  return {
    kind: ARTICLE_KIND,
    content: body,
    tags: [
      ["d", before?.d ?? addressOf(draft)],
      ["title", title],
      ...(summary ? [["summary", summary]] : []),
      ["published_at", String(before?.at ?? now)],
      ...photoTags({ ...draft, body }),
      // One begun before covers were its own part has it among these.
      ...(before?.tags ?? []).filter((t) => !(draft.cover && t[0] === "image")),
      ...topics.map((t) => ["t", t]),
      ...[...new Set(mentionPubkeysFromContent(body))].map((pk) => tagWithHint("p", pk, hint(pk))),
    ],
  };
}

/** The tags written from the draft's own parts, and the client's, which signing stamps. */
const WRITTEN = new Set(["d", "title", "summary", "published_at", "image", "imeta", "t", "p", "client"]);

/**
 * A published article as one to change. What it has that isn't written here (who shares its
 * zaps) goes with it as it was. `plain`: it was written as plain text, whose line breaks Markdown would lose.
 */
export function draftOf(
  event: Pick<NostrEvent, "tags" | "content" | "created_at">,
  id: string,
  { plain = false }: { plain?: boolean } = {},
): ArticleDraft {
  const first = (name: string) => event.tags.find((t) => t[0] === name)?.[1] ?? "";
  return {
    ...newArticle(id),
    title: first("title"),
    subtitle: first("summary"),
    body: plain ? event.content.replace(/([^\n])\n(?!\n)/g, "$1\\\n") : event.content,
    ...photosOf(event.tags, event.content),
    topics: event.tags.filter((t) => t[0] === "t" && t[1]).map((t) => t[1]),
    published: {
      d: first("d"),
      at: Number(first("published_at")) || event.created_at,
      tags: event.tags.filter((t) => !WRITTEN.has(t[0])),
    },
  };
}

/** Whether an article was published from here: its story is Markdown, whatever it looks like. */
export const writtenHere = ({ tags }: Pick<NostrEvent, "tags">): boolean =>
  tags.some((t) => t[0] === CLIENT_TAG[0] && t[1] === CLIENT_TAG[1]);
