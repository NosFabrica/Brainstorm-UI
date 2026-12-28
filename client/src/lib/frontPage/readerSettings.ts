/**
 * What a reader says about their own paper beyond the schedule's params: the teams they
 * follow, what they love reading about, a name for the paper, the line under it and the look
 * of the copy they publish.
 *
 * Each is a plain tag on the schedule's private side, not a `param`. NIP-FB has a printer
 * refuse a schedule holding a param it doesn't know, and the Assistant's print and Amethyst's
 * don't know these yet; a tag says nothing about how the task runs, so a printer that hasn't
 * learned it prints as it always did. A paper printed here reads them (./interests for the
 * topics and teams, `EditionContext.readerMasthead` for the name).
 *
 * Read from the tags, not from `readTask`: a task is what NIP-FB defines, and these are not.
 */
import type { TaskTags } from "@/lib/scheduledTasks";

/** The teams whose fixtures and results the reader wants: `["teams", name, …]`. */
export const TEAMS_TAG = "teams";
/** What the reader loves reading about: `["topics", phrase, …]`. */
export const TOPICS_TAG = "topics";
/** The reader's own name for their paper: `["masthead", name]`. */
export const MASTHEAD_TAG = "masthead";
/** The reader's own line under the paper's name: `["motto", line]`. */
export const MOTTO_TAG = "motto";
/** The look of the reader's paper, here and where it is published (./looks): `["look", id]`. */
export const LOOK_TAG = "look";
/** The voice of the reader's paper, when it isn't the one its look brings: `["voice", id]`. */
export const VOICE_TAG = "voice";
export type ListTag = typeof TEAMS_TAG | typeof TOPICS_TAG;

/** How many a list holds. */
export const LIST_MOST = 5;
/** How long one team or topic may be (the Observer's own cut for a section's name). */
export const ITEM_MAX = 40;
/** How long a paper's name may be (the Observer's own cut for an announced masthead). */
export const NAME_MAX = 60;
/** How long the line under it may be (the Observer's own cut for an announced motto). */
export const MOTTO_MAX = 120;

/**
 * One short line: no markup, no line breaks, at most `max` characters (the Observer's
 * `clean`, which reads a masthead the writer announced the same way).
 */
export function oneLine(text: string, max: number): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

/** A list as it is kept: each one line, each once whatever its case, five at most. */
function tidy(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const line = typeof item === "string" ? oneLine(item, ITEM_MAX) : "";
    const key = line.toLowerCase();
    if (!line || seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length === LIST_MOST) break;
  }
  return out;
}

const firstTag = (tags: TaskTags, name: string) => [...tags.private, ...tags.public].find((t) => t[0] === name);
const sameTag = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * One `name` tag saying `tag`, in place of the first (private first, as readers see them),
 * every other one of that name gone from either side; with none, added to the private side.
 * Null removes them all. The same tags come back when there is nothing to change.
 */
function putOne(tags: TaskTags, name: string, tag: string[] | null): TaskTags {
  const is = (t: string[]) => t[0] === name;
  const all = [...tags.private, ...tags.public].filter(is);
  if (!tag) {
    if (all.length === 0) return tags;
    return { public: tags.public.filter((t) => !is(t)), private: tags.private.filter((t) => !is(t)) };
  }
  if (all.length === 1 && sameTag(all[0], tag)) return tags;
  const swapFirst = (list: string[][]) => {
    let done = false;
    return list.flatMap((t) => {
      if (!is(t)) return [t];
      if (done) return [];
      done = true;
      return [tag];
    });
  };
  if (tags.private.some(is)) return { public: tags.public.filter((t) => !is(t)), private: swapFirst(tags.private) };
  if (tags.public.some(is)) return { public: swapFirst(tags.public), private: tags.private };
  return { public: tags.public, private: [...tags.private, tag] };
}

/** The reader's teams or topics; none is an empty list. */
export function observerList(tags: TaskTags, name: ListTag): string[] {
  return tidy(firstTag(tags, name)?.slice(1) ?? []);
}

/** The reader's teams or topics set to `items`, tidied; an empty list removes the tag. */
export function withObserverList(tags: TaskTags, name: ListTag, items: readonly string[]): TaskTags {
  const kept = tidy(items);
  return putOne(tags, name, kept.length ? [name, ...kept] : null);
}

/** The reader's own name for their paper; null when they gave none. */
export function observerMasthead(tags: TaskTags): string | null {
  const value = firstTag(tags, MASTHEAD_TAG)?.[1];
  return (typeof value === "string" && oneLine(value, NAME_MAX)) || null;
}

/** The paper named `name`; blank or null removes the tag, and the paper keeps its standing name. */
export function withObserverMasthead(tags: TaskTags, name: string | null): TaskTags {
  const line = name ? oneLine(name, NAME_MAX) : "";
  return putOne(tags, MASTHEAD_TAG, line ? [MASTHEAD_TAG, line] : null);
}

/** The reader's own line under their paper's name; null when they wrote none. */
export function observerMotto(tags: TaskTags): string | null {
  const value = firstTag(tags, MOTTO_TAG)?.[1];
  return (typeof value === "string" && oneLine(value, MOTTO_MAX)) || null;
}

/** The line set to `line`; blank or null removes the tag, and the paper keeps its standing motto. */
export function withObserverMotto(tags: TaskTags, line: string | null): TaskTags {
  const kept = line ? oneLine(line, MOTTO_MAX) : "";
  return putOne(tags, MOTTO_TAG, kept ? [MOTTO_TAG, kept] : null);
}

/** The looks a paper can wear, as they are offered: the standing one first (./looks sets them). */
export const LOOKS = ["brainstorm", "newsprint", "airmail", "metro", "night-wire", "velvet", "funnies"] as const;
export type LookId = (typeof LOOKS)[number];
export const STANDING_LOOK = LOOKS[0];

/** The look of the reader's paper; the standing one when they chose none, or one this app doesn't know. */
export function observerLook(tags: TaskTags): LookId {
  const value = firstTag(tags, LOOK_TAG)?.[1];
  return LOOKS.find((id) => id === value) ?? STANDING_LOOK;
}

/** The look set to `look`; the standing one removes the tag. The same tags come back when that is already the look. */
export function withObserverLook(tags: TaskTags, look: LookId): TaskTags {
  if (observerLook(tags) === look) return tags;
  return putOne(tags, LOOK_TAG, look === STANDING_LOOK ? null : [LOOK_TAG, look]);
}

/** How a paper's stories are told (./voices has what the writer is given for each). */
export const VOICES = ["plain", "letter", "notice", "programme", "sunday"] as const;
export type VoiceId = (typeof VOICES)[number];

/** The voice each look brings. To pair one differently, change its line. */
export const LOOK_VOICE: Record<LookId, VoiceId> = {
  brainstorm: "plain",
  newsprint: "plain",
  airmail: "letter",
  metro: "notice",
  "night-wire": "notice",
  velvet: "programme",
  funnies: "sunday",
};

const ownVoice = (tags: TaskTags): VoiceId | undefined => {
  const value = firstTag(tags, VOICE_TAG)?.[1];
  return VOICES.find((id) => id === value);
};

/** The voice the reader's next paper is written in: the one they keep, else the one their look brings. */
export const observerVoice = (tags: TaskTags): VoiceId => ownVoice(tags) ?? LOOK_VOICE[observerLook(tags)];

/** Whether the reader keeps the plain voice, whatever their look brings. */
export const keepsPlainVoice = (tags: TaskTags): boolean => ownVoice(tags) === "plain";

/** The plain voice kept, or not: then the look's voice is used. It stays kept when the look changes. */
export function withPlainVoice(tags: TaskTags, keep: boolean): TaskTags {
  if (keepsPlainVoice(tags) === keep) return tags;
  return putOne(tags, VOICE_TAG, keep ? [VOICE_TAG, "plain"] : null);
}

// --- the outlets a reader follows --------------------------------------------------------

/** One outlet the reader follows: `["outlet", site, name]`, a tag each. */
export const OUTLET_TAG = "outlet";

/** An outlet as a paper needs it: the site its stories are linked from, and what to call it. */
export interface Outlet {
  /** The site's host, without `www.`: what a print searches for and looks for in a link. */
  site: string;
  name: string;
}

/** How long a site may be. */
export const SITE_MAX = 100;
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * The site in what was written, as a bare host: an address with or without its scheme, `www.`
 * and path. Null for anything that isn't one, so nothing but a host is ever saved or searched.
 */
export function siteOf(text: string): string | null {
  const host = text
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/^www\./, "");
  return host.length <= SITE_MAX && HOST.test(host) ? host : null;
}

/** How long an outlet's name may be: the list's longest is 70. */
export const OUTLET_NAME_MAX = 80;

/** Outlets as they are kept: a real site each, each site once, five at most, each named (by its site, with no name). */
function tidyOutlets(outlets: readonly { site?: unknown; name?: unknown }[]): Outlet[] {
  const out: Outlet[] = [];
  for (const o of outlets) {
    const site = typeof o.site === "string" ? siteOf(o.site) : null;
    if (!site || out.some((kept) => kept.site === site)) continue;
    out.push({ site, name: (typeof o.name === "string" && oneLine(o.name, OUTLET_NAME_MAX)) || site });
    if (out.length === LIST_MOST) break;
  }
  return out;
}

/** The reader's outlets, in the order they keep them; none is an empty list. */
export function observerOutlets(tags: TaskTags): Outlet[] {
  return tidyOutlets(
    [...tags.private, ...tags.public].filter((t) => t[0] === OUTLET_TAG).map((t) => ({ site: t[1], name: t[2] })),
  );
}

/**
 * The reader's outlets set to `outlets`, tidied: a tag each on the private side, in place of
 * every one there was on either side. None removes them all. The same tags come back when
 * there is nothing to change.
 */
export function withObserverOutlets(tags: TaskTags, outlets: readonly Outlet[]): TaskTags {
  const is = (t: string[]) => t[0] === OUTLET_TAG;
  const next = tidyOutlets(outlets).map((o) => [OUTLET_TAG, o.site, o.name]);
  const held = tags.private.filter(is);
  const same = held.length === next.length && held.every((t, i) => sameTag(t, next[i]));
  if (same && !tags.public.some(is)) return tags;
  return { public: tags.public.filter((t) => !is(t)), private: [...tags.private.filter((t) => !is(t)), ...next] };
}

// --- what of the paper is kept out of the copy that is published -----------------------

/**
 * The parts of a paper that are about its reader, in the order they are listed to them:
 * their weather (and so where they are), their teams, their topics and the outlets they
 * follow (./personal).
 */
export const PERSONAL_SECTIONS = ["weather", "teams", "topics", "outlets"] as const;
export type PersonalSection = (typeof PERSONAL_SECTIONS)[number];

/** The sections a reader keeps out of the paper they publish: `["private", section, …]`. */
/** The mark on an element that is part of a personal section: its sections, space-separated. */
export const PERSONAL_ATTR = "data-personal";
export const PRIVATE_TAG = "private";

/**
 * With nothing said: the weather, which says where the reader is, and their outlets, which say
 * what they read. Their teams and topics show.
 */
export const PRIVATE_BY_DEFAULT: readonly PersonalSection[] = ["weather", "outlets"];

const inOrder = (sections: readonly string[]): PersonalSection[] => {
  const said = new Set(sections.map((s) => (typeof s === "string" ? s.toLowerCase() : "")));
  return PERSONAL_SECTIONS.filter((s) => said.has(s));
};

/**
 * The sections the reader keeps out of the copy they publish (./personal `publishedCopy`):
 * the ones their tag names, and `PRIVATE_BY_DEFAULT` while they have said nothing. A tag
 * naming none is a choice too: everything shows.
 */
export function privateSections(tags: TaskTags): PersonalSection[] {
  const tag = firstTag(tags, PRIVATE_TAG);
  return tag ? inOrder(tag.slice(1)) : [...PRIVATE_BY_DEFAULT];
}

/** The reader's choice set to `sections`; the choice nothing said already makes removes the tag. */
export function withPrivateSections(tags: TaskTags, sections: readonly PersonalSection[]): TaskTags {
  const kept = inOrder(sections);
  const standing = kept.length === PRIVATE_BY_DEFAULT.length && kept.every((s) => PRIVATE_BY_DEFAULT.includes(s));
  return putOne(tags, PRIVATE_TAG, standing ? null : [PRIVATE_TAG, ...kept]);
}
