/** Notifications in words. */
import type { NostrEvent } from "nostr-tools";
import { kindLabel } from "@/lib/kindLabel";
import type { Notice } from "@/lib/notices";
import { plainTextPreview } from "@/lib/noteContent";

const thing = (about: NostrEvent | undefined) => {
  if (!about || about.kind === 1) return "post";
  const label = kindLabel(about);
  return label.charAt(0).toLowerCase() + label.slice(1);
};

/** What they did, after their name: "replied to you". */
export function didWhat({ what }: Pick<Notice, "what">, about?: NostrEvent): string {
  switch (what) {
    case "reply":
      return "replied to you";
    case "comment":
      return `commented on your ${thing(about)}`;
    case "quote":
      return `quoted your ${thing(about)}`;
    case "mention":
      return "mentioned you";
    case "repost":
      return `reposted your ${thing(about)}`;
    case "thread":
      return "replied in a conversation you're in";
  }
}

/** The post it is about, in a line: its title where it has one, else its words. */
export function aboutLine(about: NostrEvent | undefined): string {
  if (!about) return "";
  const title = about.tags.find((t) => (t[0] === "title" || t[0] === "name") && t[1]?.trim())?.[1];
  return title?.trim() || (about.kind === 1 || about.kind === 1111 ? plainTextPreview(about.content, 140) : "");
}
