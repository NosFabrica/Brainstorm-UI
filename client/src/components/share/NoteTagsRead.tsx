import { useEffect } from "react";
import { useEventTagsBatch } from "@/hooks/useTags";
import type { NoteTagsResult } from "@/services/tags";

/** Reads the tags on these posts, together, for a page that doesn't carry the code that does. Draws nothing. */
export function NoteTagsRead({
  ids,
  onTags,
}: {
  ids: string[];
  onTags: (tags: ReadonlyMap<string, NoteTagsResult>) => void;
}) {
  const { data } = useEventTagsBatch(ids);
  useEffect(() => {
    if (data) onTags(data);
  }, [data, onTags]);
  return null;
}
