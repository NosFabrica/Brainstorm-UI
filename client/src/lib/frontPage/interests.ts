/**
 * What the reader asked this paper to watch: their topics and their teams (the schedule's
 * `topics` and `teams` tags, ./readerSettings). Each is one ranked search through the
 * reader's own lens, with its words added, and the posts that are really about it join the
 * corpus, so the writer can quote and cite them like any other.
 *
 * Ported from the September fork of NosFabrica/the-nostr-observer (MIT, see
 * ./LICENSE.observer): `corpus.mjs` `cleanTopics`, `aboutTopic` and `firstOfCopies`. A team
 * is read the same way as a topic: what the people the reader trusts said about it. There
 * is no sports wire here, so no fixture or score comes from anywhere but a post.
 *
 * Brainstorm's own: Amethyst's print and the Assistant's don't read these tags yet.
 */
import type { NostrEvent } from "nostr-tools";
import { LIST_MOST, type Outlet } from "./readerSettings";

export type InterestKind = "topic" | "team" | "outlet";

/** One thing the reader asked the paper to watch. */
export interface ReaderInterest {
  kind: InterestKind;
  /** As the reader wrote it: what the paper calls it. */
  name: string;
  /** As it is searched: a topic or a team by its words (`searchWords`), an outlet by its site. */
  words: string;
  /** An outlet's site: a post is about it when it links there (`linksTo`). */
  site?: string;
}

/** An interest and the posts found about it, best-ranked first; none when it was a quiet day for it. */
export interface InterestPosts {
  interest: ReaderInterest;
  events: NostrEvent[];
}

/** How many posts the relay is asked for: the search is loose, and most of what it matches is dropped. */
export const INTEREST_FETCH = 50;

/** How many posts about one interest reach the writer. Every one is paid for with the reader's key. */
export const INTEREST_KEPT = 8;

/** How much of a post's opening is read to decide it is about an interest, and shown in the digest. */
export const INTEREST_LEDE = 280;

/** The longest a search phrase gets. */
const WORDS_MAX = 60;

/**
 * A topic or a team's name as search terms: lower-case, a few plain words. Anything that is
 * not a letter, a digit, a space, an apostrophe or an inner hyphen goes, so a reader's words
 * can add words to a search but never an operator: no `observer:`, no `sort:`, no leading `-`.
 */
export function searchWords(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/[^\p{L}\p{N}' -]+/gu, " ")
    .replace(/(^|\s)[-']+/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, WORDS_MAX)
    .trim();
}

/**
 * The reader's topics, then their teams, then the outlets they follow (./readerSettings
 * `observerOutlets`, already tidy): at most five of each, without repeats or ones with
 * nothing to search for.
 */
export function readerInterests(reader: {
  topics: readonly string[];
  teams: readonly string[];
  outlets?: readonly Outlet[];
}): ReaderInterest[] {
  const of = (kind: InterestKind, names: readonly string[]) => {
    const out: ReaderInterest[] = [];
    for (const raw of names) {
      const name = raw.trim();
      const words = searchWords(name);
      if (!words || out.some((i) => i.words === words)) continue;
      out.push({ kind, name, words });
      if (out.length === LIST_MOST) break;
    }
    return out;
  };
  const outlets = (reader.outlets ?? [])
    .slice(0, LIST_MOST)
    .map((o): ReaderInterest => ({ kind: "outlet", name: o.name, words: o.site, site: o.site }));
  return [...of("topic", reader.topics), ...of("team", reader.teams), ...outlets];
}

const escaped = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Whether a post is about `words` (`searchWords`), not just touching them. The relay's
 * search matches a word anywhere: inside a link, inside another word ("OpenAI agents" for
 * "ai agents"), or once in passing deep in an essay (measured on the fork, 2026-09-27). A
 * post is about them when they are one of its hashtags (joined, plural or `-str`), in an
 * article's title or summary, or in its opening lines, as whole words, links taken out first.
 */
export function isAbout(event: Pick<NostrEvent, "content" | "tags">, words: string): boolean {
  const parts = words.split(" ").filter(Boolean);
  if (parts.length === 0) return false;
  const joined = parts.join("").replace(/['-]/g, "");
  const stem = joined.replace(/s$/, "");
  const forms = new Set([joined, `${joined}s`, `${joined}str`, stem, `${stem}s`, `${stem}str`]);
  const tags = event.tags ?? [];
  if (tags.some((t) => t[0] === "t" && forms.has(String(t[1] ?? "").toLowerCase()))) return true;
  const phrase = new RegExp(
    `(?<![\\p{L}\\p{N}])${parts.map(escaped).join("[\\s-]+")}(?:s|es)?(?![\\p{L}\\p{N}])`,
    "iu",
  );
  const heading = tags
    .filter((t) => t[0] === "title" || t[0] === "summary")
    .map((t) => t[1] ?? "")
    .join(" ");
  if (phrase.test(heading)) return true;
  return phrase.test(
    String(event.content ?? "")
      .replace(/(?:https?:\/\/|nostr:)\S+/gi, " ")
      .slice(0, INTEREST_LEDE),
  );
}

/** A link where one starts: at the head of the text, or after a space or an opening mark. Never one inside another link. */
const LINK = /(?:^|[\s([<"'])https?:\/\/([^\s/?#]+)/gi;

/** The hosts `text` links to, lower case: whatever follows a sign-in part, without a port or a closing mark. */
function linkedHosts(text: string): string[] {
  return Array.from(text.matchAll(LINK), (m) =>
    m[1]
      .toLowerCase()
      .replace(/^.*@/, "")
      .replace(/[^a-z0-9.-].*$/, "")
      .replace(/\.$/, ""),
  );
}

/**
 * Whether a post links to `site` (./readerSettings `siteOf`) or to a part of it, in its text
 * or in an `r` tag. This is what being about an outlet means: people cite a story by linking
 * it, and a post that only names an outlet is as often another outlet's story quoting it
 * (measured 2026-12-14: of 60 posts the relay matched for one outlet, 60 linked its site and
 * 1 named it in its opening lines).
 */
export function linksTo(event: Pick<NostrEvent, "content" | "tags">, site: string): boolean {
  const tagged = (event.tags ?? []).filter((t) => t[0] === "r").map((t) => String(t[1] ?? ""));
  const hosts = [String(event.content ?? ""), ...tagged].flatMap(linkedHosts);
  return hosts.some((host) => host === site || host.endsWith(`.${site}`));
}

const plain = (text: string | undefined) => (text ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * A post and its copies are one post: the same greeting from a dozen accounts, or an
 * article republished under the same title. The first, which ranked highest, is kept.
 */
export function firstOfCopies<T extends Pick<NostrEvent, "content" | "tags">>(events: readonly T[]): T[] {
  const seen = new Set<string>();
  return events.filter((e) => {
    const title = plain(e.tags?.find((t) => t[0] === "title")?.[1]);
    const keys = [plain(e.content), ...(title ? [`title:${title}`] : [])];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
}
