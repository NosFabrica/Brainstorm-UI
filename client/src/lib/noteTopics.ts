/**
 * Topic blocks for a profile's Notes section: what a person's own latest notes are about,
 * read from those notes alone.
 *
 * Every profile goes through the same steps, news feeds and people alike:
 *
 *  1. Posts: one per note, replies left out, repeat posts of the same link merged.
 *  2. Labels: the note's hashtags (`t`), a bridge's "Posted into …" section (Flipboard via
 *     Mostr), and a site's section read off the link's path when the author's links reuse it.
 *  3. Labels that say nothing are dropped: a label on nearly every post, one used fewer than
 *     three times, and one riding a ritual (the same few words each time: a daily GM).
 *  4. Labels that mean the same are merged: one word's forms (#celebrity, #celebrities) and
 *     labels that travel together.
 *  5. Curated lists are told from sections: a label whose posts are copies of links filed in
 *     other sections, or that spreads one site's links over many of its sections ("Home Page",
 *     "Most Emailed"). The biggest leads the Notes section when nothing is pinned.
 *  6. A label with enough of the author's posts becomes a block; the rest are "More topics".
 *     An author who tags is read by their hashtags first, however many a post carries;
 *     sections lead only for one who rarely tags.
 *
 * Nothing here looks at other people's notes: the labels, and how often they count, are
 * this author's own, in the notes the page already downloaded.
 */
import { isThreadedKind } from "@/lib/noteRefs";

export interface TopicEvent {
  id: string;
  pubkey: string;
  kind: number;
  created_at: number;
  content: string;
  tags: string[][];
}

/** Where a label came from: a hashtag, a bridge's section, or a site's section in the link. */
export type TopicSource = "hashtag" | "section" | "site";

export interface NoteTopic {
  /** The label as matched, lower case: a hashtag without its `#`, or a section's name. */
  key: string;
  /** The label as the author wrote it: `#nostr`, `Business Day`. */
  label: string;
  source: TopicSource;
  /** Other labels merged into this one (`celebrity` into `celebrities`). */
  merged: string[];
  /** The posts it holds, newest first. */
  posts: TopicEvent[];
}

export interface NoteTopicsPlan {
  /** Posts read: notes that are not replies, repeats of one link counted once. */
  postCount: number;
  /** The curated list that leads, when nothing is pinned. */
  top: NoteTopic | null;
  /** The topics big enough for a block of their own, biggest first. */
  blocks: NoteTopic[];
  /** Smaller topics, and curated lists that don't lead. */
  more: NoteTopic[];
}

/** How many of a person's newest notes and reposts the page reads: the rules below were tuned on this many. */
export const NOTE_TOPICS_WINDOW = 200;

/** Where a topic's "View all" goes: the person's notes, searched by its hashtag or its name. */
export function topicSearchWords(topic: Pick<NoteTopic, "key" | "source">): string {
  return topic.source === "hashtag" ? `#${topic.key}` : topic.key;
}

export const TOPIC_RULES = {
  /** A label on at least this share of posts says nothing about any one of them. */
  constantShare: 0.9,
  /** Fewer uses than this and a label is noise. */
  minUses: 3,
  /** Tagged posts, as a share of all, that make an author's hashtags lead their blocks. */
  hashtagAuthor: 0.3,
  /** Distinct openings below this share of a label's posts make it a ritual (GM, GN). */
  ritualShare: 0.5,
  /** Two labels sharing this share of their posts are one topic. */
  sameTopicShare: 0.6,
  /** Copies of other sections' links, as a share of a label's posts, that make it a list. */
  listShare: 0.6,
  /** A block needs this many posts... */
  blockMin: 4,
  /** ...and this share of all posts. */
  blockShare: 0.05,
  maxBlocks: 6,
  maxMore: 8,
} as const;

const LINK = /https?:\/\/[^\s<>"')]+/g;
const MEDIA = /\.(jpe?g|png|gif|webp|avif|mp4|mov|webm|m3u8|mp3)(\?|$)/i;
const BRIDGE_SECTION = /Posted into (.+?) nostr:/;
/** Path segments that name a format, not a section: the section is the next one. */
const FORMAT_SEGMENTS = new Set(["live", "interactive", "article"]);

/** A link without its tracking parameters, so two posts of one article are one post. */
function canonicalUrl(url: string): string | null {
  try {
    const u = new URL(url);
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|fbclid|gclid|ref$|smid)/.test(key)) u.searchParams.delete(key);
    }
    u.hash = "";
    return u.toString().replace(/\?$/, "");
  } catch {
    return null;
  }
}

/** The link a note is about, when the note is a headline and one page link. */
function linkOf(content: string): string | null {
  const links = (content.match(LINK) ?? []).filter((u) => !MEDIA.test(u));
  if (links.length !== 1) return null;
  const rest = content
    .replace(LINK, "")
    .replace(/nostr:\S+/g, "")
    .replace(/#\w+/g, "")
    .replace(/Posted into .*/s, "")
    .trim();
  return rest.length <= 220 ? canonicalUrl(links[0]) : null;
}

/** `host/section` from a link's path: the first segment that isn't a date, an id or a page. */
function pathSection(url: string): { area: string; nested: boolean } | null {
  try {
    const u = new URL(url);
    const parts = u.pathname.split("/").filter((p) => p && !/^\d+$/.test(p) && !/\.html?$/.test(p));
    const section = FORMAT_SEGMENTS.has(parts[0]) ? parts[1] : parts[0];
    if (!section) return null;
    return { area: `${u.hostname.replace(/^www\./, "")}/${section}`, nested: parts.length > 1 };
  } catch {
    return null;
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function isReply(ev: TopicEvent): boolean {
  return isThreadedKind(ev.kind) && ev.tags.some((t) => t[0] === "e" && t[3] !== "mention");
}

/** Two spellings of one word: a prefix of the other (#nostr, #nostrdev) or one plural. */
function sameWord(a: string, b: string): boolean {
  const prefix = (x: string, y: string) => x.length >= 5 && y.startsWith(x) && y.length - x.length <= 10;
  const stem = (w: string) => w.replace(/ies$/, "y").replace(/s$/, "");
  const [x, y] = [stem(a), stem(b)];
  return prefix(a, b) || prefix(b, a) || x === y || prefix(x, y) || prefix(y, x);
}

interface Post {
  event: TopicEvent;
  url: string | null;
  host: string | null;
  area: string | null;
  /** label key -> where it came from */
  labels: Map<string, TopicSource>;
  /** Each copy's own labels, when the same link was posted more than once. */
  copies: Set<string>[];
}

/**
 * Reads the topics in one author's notes. `events` are the notes the page downloaded,
 * any order; reposts and replies are skipped.
 */
export function planNoteTopics(events: readonly TopicEvent[], opts: { hasPin?: boolean } = {}): NoteTopicsPlan {
  const R = TOPIC_RULES;
  const shown = new Map<string, string>(); // key -> label as written
  // 1. Posts.
  const posts: Post[] = [];
  const byUrl = new Map<string, Post>();
  for (const event of [...events].sort((a, b) => b.created_at - a.created_at)) {
    if (event.kind !== 1 || isReply(event)) continue;
    const labels = new Map<string, TopicSource>();
    for (const t of event.tags) {
      if (t[0] !== "t" || !t[1]) continue;
      const key = t[1].toLowerCase().replace(/^#/, "");
      if (!key) continue;
      labels.set(key, "hashtag");
      if (!shown.has(key)) shown.set(key, `#${key}`);
    }
    const bridged = event.content.match(BRIDGE_SECTION)?.[1]?.trim();
    if (bridged) {
      labels.set(bridged.toLowerCase(), "section");
      if (!shown.has(bridged.toLowerCase())) shown.set(bridged.toLowerCase(), bridged);
    }
    const url = linkOf(event.content);
    const repeat = url ? byUrl.get(url) : undefined;
    if (repeat) {
      repeat.copies.push(new Set(labels.keys()));
      for (const [k, s] of labels) repeat.labels.set(k, s);
      continue;
    }
    const post: Post = {
      event,
      url,
      host: url ? hostOf(url) : null,
      area: null,
      labels,
      copies: [new Set(labels.keys())],
    };
    posts.push(post);
    if (url) byUrl.set(url, post);
  }
  const n = posts.length;
  if (!n) return { postCount: 0, top: null, blocks: [], more: [] };

  // 2. A site's sections, when the author's links on it reuse them.
  const areaUses = new Map<string, number>();
  const nestedUses = new Map<string, number>();
  for (const p of posts) {
    const s = p.url ? pathSection(p.url) : null;
    if (!s) continue;
    areaUses.set(s.area, (areaUses.get(s.area) ?? 0) + 1);
    if (s.nested) nestedUses.set(s.area, (nestedUses.get(s.area) ?? 0) + 1);
  }
  for (const p of posts) {
    const s = p.url ? pathSection(p.url) : null;
    if (!s) continue;
    if ((areaUses.get(s.area) ?? 0) >= R.minUses) p.area = s.area;
    const bridged = [...p.labels.values()].includes("section");
    if (s.nested && (nestedUses.get(s.area) ?? 0) >= R.minUses && !bridged) {
      const key = s.area.split("/")[1].toLowerCase();
      p.labels.set(key, "site");
      if (!shown.has(key)) shown.set(key, s.area.split("/")[1]);
    }
  }

  // 3. Labels that say something, for this author.
  const uses = new Map<string, number>();
  const sourceOf = new Map<string, TopicSource>();
  for (const p of posts) {
    for (const [k, s] of p.labels) {
      uses.set(k, (uses.get(k) ?? 0) + 1);
      if (!sourceOf.has(k)) sourceOf.set(k, s);
    }
  }
  const keep = new Set<string>();
  for (const [k, c] of uses) {
    if (n >= 10 && c >= R.constantShare * n) continue;
    if (c < R.minUses) continue;
    const openings = posts
      .filter((p) => p.labels.has(k))
      .map((p) =>
        p.event.content
          .replace(/https?:\/\/\S+|nostr:\S+|#\S+/g, "")
          .replace(/[^\p{L}]+/gu, " ")
          .trim()
          .toLowerCase()
          .slice(0, 30),
      )
      .filter((t) => t.length >= 6);
    if (openings.length >= R.minUses && new Set(openings).size < R.ritualShare * openings.length) continue;
    keep.add(k);
  }

  // 4. One topic under several labels.
  const alias = new Map<string, string>();
  const rootOf = (k: string): string => {
    let x = k;
    for (let guard = 0; alias.has(x) && guard < 32; guard++) x = alias.get(x)!;
    return x;
  };
  const members = (k: string) => posts.filter((p) => [...p.labels.keys()].some((l) => l === k || alias.get(l) === k));
  const byUses = () => [...keep].sort((a, b) => (uses.get(b) ?? 0) - (uses.get(a) ?? 0));
  let order = byUses();
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const [a, b] = [order[i], order[j]];
      if (alias.has(a) || alias.has(b) || sourceOf.get(a) !== sourceOf.get(b)) continue;
      if (sameWord(a, b)) {
        alias.set(b, a);
        keep.delete(b);
      }
    }
  }
  order = byUses();
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const [a, b] = [order[i], order[j]];
      if (alias.has(a) || alias.has(b)) continue;
      const inA = new Set(members(a).map((p) => p.event.id));
      const inB = members(b);
      const both = inB.filter((p) => inA.has(p.event.id)).length;
      if (both / (inA.size + inB.length - both) >= R.sameTopicShare) {
        alias.set(b, a);
        keep.delete(b);
      }
    }
  }

  // 5. Curated lists.
  const lists: string[] = [];
  for (const k of [...keep]) {
    const its = members(k);
    // Copies of a link posted INTO k while another copy was filed in another section.
    let copied = 0;
    const elsewhere = new Map<string, number>();
    for (const p of its) {
      if (p.copies.length < 2 || p.copies.every((c) => c.has(k))) continue;
      const others = [...p.labels.keys()].map(rootOf).filter((x) => x !== k && keep.has(x));
      if (others.length) copied++;
      for (const x of others) elsewhere.set(x, (elsewhere.get(x) ?? 0) + 1);
    }
    const biggest = Math.max(0, ...elsewhere.values());
    const byCopies = copied >= R.listShare * its.length && elsewhere.size >= 3 && biggest < 0.5 * copied;
    // One site's links spread over many of its sections: a front page, not a section.
    const hosts = new Map<string, number>();
    for (const p of its) if (p.host) hosts.set(p.host, (hosts.get(p.host) ?? 0) + 1);
    const [host, onHost] = [...hosts].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    const areas = new Map<string, number>();
    for (const p of its) if (p.host === host && p.area) areas.set(p.area, (areas.get(p.area) ?? 0) + 1);
    const inAreas = [...areas.values()].reduce((a, b) => a + b, 0);
    const bySpread =
      its.length >= R.minUses &&
      onHost >= 0.8 * its.length &&
      inAreas >= 0.5 * its.length &&
      areas.size >= 4 &&
      Math.max(...areas.values()) < 0.7 * inAreas;
    if (byCopies || bySpread) {
      lists.push(k);
      keep.delete(k);
    }
  }

  // 6. Blocks, and the rest.
  const topicOf = (k: string): NoteTopic => ({
    key: k,
    label: shown.get(k) ?? k,
    source: sourceOf.get(k) ?? "hashtag",
    merged: [...alias.keys()].filter((a) => rootOf(a) === k),
    posts: posts.filter((p) => [...p.labels.keys()].some((l) => rootOf(l) === k)).map((p) => p.event),
  });
  // An author who tags is read by their hashtags first: their own words for what a post is
  // about. A bridge's or a site's sections fill in after them, and lead only for an author
  // who rarely tags (a news feed).
  const tagged = posts.filter((p) => [...p.labels].some(([k, s]) => s === "hashtag" && keep.has(rootOf(k)))).length;
  const hashtagsFirst = tagged >= R.hashtagAuthor * n;
  const rank = (t: NoteTopic) => (hashtagsFirst && t.source !== "hashtag" ? 1 : 0);
  const topics = [...keep]
    .map(topicOf)
    .filter((t) => t.posts.length)
    .sort((a, b) => rank(a) - rank(b) || b.posts.length - a.posts.length);
  const isBlock = (t: NoteTopic) => t.posts.length >= R.blockMin && t.posts.length >= R.blockShare * n;
  const blocks = topics.filter(isBlock).slice(0, R.maxBlocks);
  const curated = lists
    .map(topicOf)
    .filter((t) => t.posts.length)
    .sort((a, b) => b.posts.length - a.posts.length);
  const top = !opts.hasPin && curated[0] ? curated[0] : null;
  const more = [
    ...curated.filter((t) => t !== top),
    ...topics.filter((t) => !blocks.includes(t) && t.posts.length >= R.minUses),
  ].slice(0, R.maxMore);
  return { postCount: n, top, blocks, more };
}

export interface NotesLayout {
  /** The curated list that leads, its first posts. */
  top: { topic: NoteTopic; events: TopicEvent[] } | null;
  /** Latest notes: the newest posts and reposts not already in `top`. Never a reply. */
  latest: TopicEvent[];
  /** Each block's posts not already shown above it. Blocks left empty are dropped. */
  blocks: { topic: NoteTopic; events: TopicEvent[] }[];
}

/**
 * Where each post goes on the page, in page order, each post once: the curated list's first
 * few, then Latest notes, then every block's newest posts not shown above it.
 */
export function layoutNotes(
  events: readonly TopicEvent[],
  plan: NoteTopicsPlan,
  sizes: { top?: number; latest?: number; perBlock?: number } = {},
): NotesLayout {
  const { top: topSize = 4, latest: latestSize = 5, perBlock = 4 } = sizes;
  const used = new Set<string>();
  const usedUrls = new Set<string>();
  const take = (ev: TopicEvent) => {
    used.add(ev.id);
    const url = ev.kind === 1 ? linkOf(ev.content) : null;
    if (url) usedUrls.add(url);
  };
  const fresh = (ev: TopicEvent) => {
    if (used.has(ev.id)) return false;
    const url = ev.kind === 1 ? linkOf(ev.content) : null;
    return !url || !usedUrls.has(url);
  };

  const top = plan.top ? { topic: plan.top, events: plan.top.posts.slice(0, topSize) } : null;
  top?.events.forEach(take);

  const latest: TopicEvent[] = [];
  for (const ev of [...events].sort((a, b) => b.created_at - a.created_at)) {
    if (latest.length >= latestSize) break;
    if (isReply(ev) || !fresh(ev)) continue;
    latest.push(ev);
    take(ev);
  }

  const blocks: NotesLayout["blocks"] = [];
  for (const topic of plan.blocks) {
    const picked = topic.posts.filter(fresh).slice(0, perBlock);
    picked.forEach(take);
    if (picked.length) blocks.push({ topic, events: picked });
  }
  return { top, latest, blocks };
}
