/** The last look at an article before it is published (LastLook). */
import { LastLook } from "@/components/write/LastLook";
import { minutesToRead, wordCount, type ArticleDraft } from "@/lib/articles/article";
import { photosIn } from "@/lib/articles/photos";

export function PublishArticle({
  draft,
  author,
  onClose,
  onPublish,
}: {
  draft: ArticleDraft;
  author: string;
  onClose: () => void;
  /** Throws, in words for the writer, where it wasn't published. */
  onPublish: (topics: string[]) => Promise<void>;
}) {
  const again = !!draft.published;
  return (
    <LastLook
      title={again ? "Publish your changes?" : "Publish this article?"}
      says={
        again
          ? "This will replace the version people read now."
          : "Anyone on Nostr will be able to read it, under your name."
      }
      topics={draft.topics}
      undescribed={[...(draft.cover ? [draft.cover] : []), ...photosIn(draft.body)].filter((p) => !p.alt.trim()).length}
      note={draft.changes?.length ? "Suggestions you haven't kept won't be published." : undefined}
      go={again ? "Publish changes" : "Publish now"}
      onClose={onClose}
      onPublish={onPublish}
    >
      {draft.cover && (
        <img src={draft.cover.url} alt={draft.cover.alt} className="mb-3 max-h-40 w-full rounded-lg object-cover" />
      )}
      <p className="break-words text-lg font-bold leading-snug text-slate-900 dark:text-slate-100">{draft.title}</p>
      {draft.subtitle.trim() && (
        <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-300">{draft.subtitle}</p>
      )}
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        {author} · {minutesToRead(wordCount(draft.body))} min read
      </p>
    </LastLook>
  );
}
