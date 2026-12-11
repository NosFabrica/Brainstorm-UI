/**
 * A note read as a story, for the profile page's topic blocks (lib/noteTopics): a link with the
 * headline the author gave it, a picture, or plain words.
 *
 * News accounts and their bridges post the same few shapes: the headline, the link, and a tail
 * of hashtags, a picture or a "Posted into <section>" line (Flipboard via Mostr); some put the
 * link first and the article's opening after the hashtags. The headline is the author's own
 * line, so it shows without the link-preview service, which some sites refuse; the service is
 * asked only for a picture and a summary (components/share/NoteStories).
 */
import { extractImageUrls, parseNoteContent, trimProse } from "@/lib/noteContent";

export type StoryShape = "link" | "picture" | "note";

export interface NoteStory {
  shape: StoryShape;
  /** The story's link: the note's first plain link. Null for pictures and notes without one. */
  url: string | null;
  /** The link's site, without `www.`. */
  host: string | null;
  /** A link's headline as the author wrote it (may be empty: a bare link); a note's words. */
  headline: string;
  /** Words after a link's headline: the opening of the article some feeds paste in. */
  body: string;
  /** The note's pictures. */
  images: string[];
}

/** Longer than this, the first line is a note that mentions a link, not a headline. */
const HEADLINE_MAX = 200;
/** A picture with a caption shorter than this is a picture post. */
const CAPTION_MAX = 40;

/** A bridge's filing line ("Posted into World"), which names a section, not news. */
const FILED_INTO = /^posted into\b/i;
/** A run of hashtags at the end of the text. */
const TRAILING_TAGS = /(?:\s+#[\p{L}\p{N}_]+)+[\s.,;:!?]*$/u;

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** Leading punctuation left behind where a hashtag run was cut off ("#sushi? Burnaby's…"). */
function trimLead(s: string): string {
  return s.replace(/^[\s\p{P}\p{S}]+/u, "").trim();
}

export function noteStory(event: { content: string; tags: string[][] }): NoteStory {
  const tokens = parseNoteContent(event.content);
  const links: string[] = [];
  // The words alone: links, media and mentions out; hashtags kept, to cut the headline at.
  let words = "";
  for (const t of tokens) {
    if (t.type === "text" || t.type === "hashtag") words += t.value;
    else {
      if (t.type === "url") links.push(trimProse(t.value));
      words += " ";
    }
  }
  const lines = words
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .filter((l) => l && !FILED_INTO.test(l));
  const images = extractImageUrls(event.content, event.tags);
  const url = links[0] ?? null;

  if (url) {
    const first = lines[0] ?? "";
    const cut = first.search(/(?:^|\s)#[\p{L}\p{N}_]/u);
    const headline = (cut < 0 ? first : first.slice(0, cut)).trim();
    if (headline.length <= HEADLINE_MAX) {
      const rest = [cut < 0 ? "" : first.slice(cut), ...lines.slice(1)]
        .join(" ")
        .replace(/#[\p{L}\p{N}_]+/gu, " ")
        // What a hashtag run leaves of a feed's machine tags (#ContentId:941db…, #Locale:US).
        .replace(/(^|\s):\S*/g, " ")
        .replace(/\s+/g, " ");
      return { shape: "link", url, host: hostOf(url), headline, body: trimLead(rest), images };
    }
  }

  const text = lines.join("\n").replace(TRAILING_TAGS, "").trim();
  const caption = text.replace(/#[\p{L}\p{N}_]+/gu, "").trim();
  if (!url && images.length > 0 && caption.length < CAPTION_MAX)
    return { shape: "picture", url: null, host: null, headline: text, body: "", images };
  return { shape: "note", url, host: url ? hostOf(url) : null, headline: text, body: "", images };
}

/** Enough of a block's notes are bare pictures to show it as a photo grid. */
export function isPictureBlock(stories: readonly NoteStory[]): boolean {
  return stories.length >= 3 && stories.filter((s) => s.shape === "picture").length >= 3;
}
