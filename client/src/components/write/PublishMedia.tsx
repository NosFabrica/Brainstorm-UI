/** The last look at a photo set or a video before it is published (LastLook). */
import { LastLook } from "@/components/write/LastLook";
import { formatTime } from "@/lib/audioPlayer";
import type { PostFile } from "@/lib/postFiles";
import { shownAt } from "@/services/postUploads";

export function PublishMedia({
  as,
  title,
  text,
  topics,
  files,
  author,
  onClose,
  onPublish,
}: {
  as: "photos" | "video";
  title: string;
  text: string;
  topics: string[];
  files: PostFile[];
  author: string;
  onClose: () => void;
  onPublish: (topics: string[]) => void;
}) {
  const [first] = files;
  const picture = as === "photos" ? first.url : first.cover?.url;
  return (
    <LastLook
      title={as === "photos" ? "Publish these photos?" : "Publish this video?"}
      says={`Anyone on Nostr will be able to see ${as === "photos" ? "them" : "it"}, under your name. Many apps leave ${as === "photos" ? "photo sets" : "videos"} out of the main feed.`}
      topics={topics}
      undescribed={as === "photos" ? files.filter((f) => !f.alt.trim()).length : 0}
      go="Publish now"
      onClose={onClose}
      onPublish={async (said) => onPublish(said)}
    >
      {picture && (
        <img src={shownAt(picture)} alt={first.alt} className="mb-3 max-h-48 w-full rounded-lg object-cover" />
      )}
      <p className="break-words text-lg font-bold leading-snug text-slate-900 dark:text-slate-100">{title}</p>
      {text.trim() && (
        <p className="mt-1 line-clamp-2 break-words text-sm text-slate-600 dark:text-slate-300">{text}</p>
      )}
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        {author} ·{" "}
        {as === "video"
          ? first.secs
            ? formatTime(first.secs)
            : "Video"
          : files.length === 1
            ? "1 photo"
            : `${files.length} photos`}
      </p>
    </LastLook>
  );
}
