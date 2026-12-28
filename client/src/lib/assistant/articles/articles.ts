/**
 * The articles capability: planning an article with the person (`plan_article`), drafting one
 * (`draft_article`), and, of one they are writing, reading it and suggesting changes to it
 * (`read_article`, `change_article`).
 *
 * The words are the writer's: a change is kept beside them as a suggestion (lib/articles/article),
 * and only the writer makes it, on the writing page. A draft goes into a new article, or into the
 * one on screen while that has no words. Nothing here publishes.
 */
import {
  applyChange,
  blocksOf,
  hasWords,
  newArticle,
  wordCount,
  type ArticleChange,
  type ArticleDraft,
  type StoryChange,
  withoutTitle,
} from "@/lib/articles/article";
import { withoutNewPhotos } from "@/lib/articles/photos";
import { topicOf } from "@/lib/articles/template";
import { DRAFTED } from "@/lib/assistant/claims";
import type { CapabilityModule, ToolSpec, TurnContext } from "@/lib/assistant/types";
import { lengthOf, wordsIn } from "@/lib/assistant/writing/words";

export const PLAN_ARTICLE = "plan_article";
export const DRAFT_ARTICLE = "draft_article";
export const READ_ARTICLE = "read_article";
export const CHANGE_ARTICLE = "change_article";

/** The person's articles as a turn is handed them. */
export interface ArticleBench {
  /** The one on their screen, being written: its id. */
  here: string | null;
  /** Every one they have begun, as it stands now, the last one written first. */
  begun: () => ArticleDraft[];
  /** Keeps one. False where the browser wouldn't. */
  keep: (draft: ArticleDraft) => boolean;
  /** Markdown as the editor writes it, so that a block here is a block there. */
  tidy: (markdown: string) => Promise<string>;
  newId: () => string;
}

/** An article a turn worked on. */
export interface ArticleMade {
  id: string;
  title: string;
  did: "drafted" | "suggested";
  /** Drafted with articles or posts of the person's own to write it by, as a post is (lib/assistant `PostDraft`). */
  voiced?: boolean;
}

/** What an article could be: angles to choose between, or the parts of one. */
export type ArticlePlan = { angles: { name: string; about: string }[] } | { title: string; outline: string[] };

const STORY_MOST = 60_000;
const ANGLES_MOST = 4;
const PARTS_MOST = 12;
/** Titles offered at once. */
const TITLES_MOST = 4;

const text = (description: string) => ({ type: "string", description });
const which = text("The article's id. Without it, the one on their screen.");

const TOOLS: Record<"plan" | "draft" | "read" | "change", ToolSpec> = {
  plan: {
    name: PLAN_ARTICLE,
    description:
      "Show the person what an article could be, before any of it is written: either angles to choose between, or the outline of one. Each is shown with buttons. Reports shown; what they choose is the next thing they say.",
    inputSchema: {
      type: "object",
      properties: {
        angles: {
          type: "array",
          description: "Two to four different ways into the subject.",
          items: {
            type: "object",
            properties: { name: text("Two to four words."), about: text("What it would say, in one line.") },
            required: ["name", "about"],
            additionalProperties: false,
          },
        },
        title: text("With an outline: the article's working title."),
        outline: { type: "array", items: { type: "string" }, description: "The article's sections, as headings." },
      },
      additionalProperties: false,
    },
  },
  draft: {
    name: DRAFT_ARTICLE,
    description:
      "Start an article (long-form) as a draft of the person's, for them to write on, change and publish on the writing page. Reports drafted, with its id. For more of one already begun, use change_article.",
    inputSchema: {
      type: "object",
      properties: {
        title: text("Its title."),
        subtitle: text("One line under the title, saying what the reader gets."),
        story: text("What it says, in Markdown: paragraphs, ## headings, lists, quotes, links. Not its title."),
        topics: { type: "array", items: { type: "string" }, description: "Up to five one-word topics." },
      },
      required: ["title", "story"],
      additionalProperties: false,
    },
  },
  read: {
    name: READ_ARTICLE,
    description:
      "Read an article the person is writing, as it stands now: its title, subtitle, and story in numbered blocks to change it by.",
    inputSchema: { type: "object", properties: { article: which }, additionalProperties: false },
  },
  change: {
    name: CHANGE_ARTICLE,
    description:
      "Suggest a change to an article the person is writing. It is shown in the article beside their words, which stay as they are until they keep it. One part at a time: blocks replaced (from, to, text), more added after a block (after, text), or other titles or subtitles to pick from. Read the article first, for its block numbers.",
    inputSchema: {
      type: "object",
      properties: {
        article: which,
        from: { type: "integer", description: "The first block it takes the place of." },
        to: { type: "integer", description: "The last one. Without it, only that block." },
        after: { type: "integer", description: "To add: the block it follows; 0 for the start." },
        text: text("The new words, in Markdown. Empty, with from, to suggest cutting those blocks."),
        titles: { type: "array", items: { type: "string" }, description: "Other titles." },
        subtitles: { type: "array", items: { type: "string" }, description: "Other subtitles." },
      },
      additionalProperties: false,
    },
  },
};

const words = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const lines = (value: unknown) => (Array.isArray(value) ? value.map(words).filter(Boolean) : []);
const problem = (message: string) => ({ status: "problems", message });

/** Fewer words than this, in the last few things they said, are a subject and a choice, and no notes. */
const NOTES_LEAST = 40;
const LAST_SAID = 3;
/**
 * Told with an outline only where they gave no notes, and not in the skill: told to all, it had
 * things added to the articles of people who did.
 */
const FROM_THE_OUTLINE =
  " If all they gave is a subject, the outline is what to write from once they say so: for a reader, from what is generally known, in full sentences, with no gaps left to fill, and not as a story of something they did.";

/** Whether they have given a subject and little else. */
const saidLittle = ({ history, said }: TurnContext) => {
  const texts = [...history.flatMap((m) => (m.role === "user" ? [m.text] : [])), said].slice(-LAST_SAID);
  return lengthOf(wordsIn(texts.join("\n"))) < NOTES_LEAST;
};

/** Whether a new suggestion is a second thought on the same words. */
const inPlaceOf = (now: StoryChange) => (was: ArticleChange) =>
  was.part === "story" &&
  (now.was.length ? was.was.some((block) => now.was.includes(block)) : !was.was.length && was.after === now.after);

/** Read earlier, its words are read again when they are asked about: they change under its writer's hands. */
function readShort(output: unknown): unknown {
  const out = output as Record<string, unknown> | null;
  if (out?.status !== "read") return output;
  const { blocks: _blocks, ...rest } = out;
  return { ...rest, earlier: "Read it again before changing it." };
}

export const articles: CapabilityModule = {
  id: "articles",
  short: { [READ_ARTICLE]: readShort },
  open: (deps, turn) => {
    const bench = deps.articles;
    if (!bench) return null;
    const made: ArticleMade[] = [];
    const plans: ArticlePlan[] = [];
    /** Each article's blocks as the model was shown them this turn: what its numbers mean. */
    const shown = new Map<string, string[]>();
    const find = (id: string) => bench.begun().find((d) => d.id === id);
    const did = (id: string, title: string, how: ArticleMade["did"]) => {
      const before = made.findIndex((m) => m.id === id);
      const [was] = before < 0 ? [] : made.splice(before, 1);
      const all = was?.did === "drafted" ? "drafted" : how;
      const voiced = turn.mine.articles.length + turn.mine.posts.length > 0;
      made.push({ id, title, did: all, ...(all === "drafted" && voiced && { voiced: true }) });
    };

    const plan = (input: Record<string, unknown>) => {
      const outline = lines(input.outline).slice(0, PARTS_MOST);
      const angles = (Array.isArray(input.angles) ? (input.angles as Record<string, unknown>[]) : [])
        .map((a) => ({ name: words(a?.name), about: words(a?.about) }))
        .filter((a) => a.name)
        .slice(0, ANGLES_MOST);
      if (outline.length) plans.push({ title: words(input.title), outline });
      else if (angles.length > 1) plans.push({ angles });
      else return problem("Nothing was shown: give two to four angles, or an outline.");
      const next = outline.length && saidLittle(turn) ? FROM_THE_OUTLINE : "";
      return { status: "shown", message: `They can see it with its buttons. Don't write it out again.${next}` };
    };

    const draft = async (input: Record<string, unknown>) => {
      const title = words(input.title);
      const story = withoutTitle(words(input.story).slice(0, STORY_MOST), title);
      if (!title || !story.trim()) return problem("Nothing was drafted: give both a title and a story.");
      const body = await bench.tidy(withoutNewPhotos(story, ""));
      const open = bench.here ? find(bench.here) : undefined;
      // Only into what is empty: anything written stays its writer's.
      const id = bench.here && !(open && hasWords(open)) ? bench.here : bench.newId();
      const topics = [...new Set(lines(input.topics).map(topicOf).filter(Boolean))].slice(0, 5);
      if (!bench.keep({ ...newArticle(id), title, subtitle: words(input.subtitle), body, topics }))
        return problem("Nothing was drafted: this browser is out of room to keep it. Say so.");
      did(id, title, "drafted");
      const looked = turn.desk.look({
        id,
        texts: [title, words(input.subtitle), body],
        article: true,
        put: ([nextTitle, subtitle, story]) => {
          // Its writer may have been at it meanwhile: then it is theirs.
          const now = find(id);
          if (!now || now.body !== body || now.title !== title || now.subtitle !== words(input.subtitle)) return false;
          if (!bench.keep({ ...now, title: nextTitle, subtitle, body: story })) return false;
          did(id, nextTitle, "drafted");
          return true;
        },
      });
      return { status: "drafted", id, words: wordCount(body), published: false, ...looked };
    };

    /** The article a call is about, or what to tell the model where that isn't plain. */
    const about = (input: Record<string, unknown>): ArticleDraft | { status: string } => {
      const id = words(input.article) || bench.here || made[made.length - 1]?.id;
      const all = bench.begun();
      const one = id ? all.find((d) => d.id === id) : all.length === 1 ? all[0] : undefined;
      if (one) return one;
      if (id && id === bench.here) return problem("The article on their screen has no words yet. Draft it.");
      const known = all.slice(0, 10).map((d) => ({ id: d.id, title: d.title || "Untitled", words: wordCount(d.body) }));
      return known.length
        ? { status: "which", ...{ articles: known, message: "Ask which they mean, by its title, unless it is plain." } }
        : problem("They have no article begun.");
    };

    const read = async (input: Record<string, unknown>) => {
      turn.doing({ at: "article" });
      const one = about(input);
      if (!("body" in one)) return one;
      const blocks = blocksOf(await bench.tidy(one.body));
      shown.set(one.id, blocks);
      const waiting = one.changes?.map((c) => ({ part: c.part, instead_of: c.was, text: c.text }));
      return {
        status: "read",
        id: one.id,
        title: one.title,
        subtitle: one.subtitle,
        words: wordCount(one.body),
        blocks: Object.fromEntries(blocks.map((block, i) => [i + 1, block])),
        ...(waiting?.length && { suggested: waiting }),
        ...(one.published && { note: "It is published already: these are changes to it, not published yet." }),
      };
    };

    /** The change to the story a call asks for, or why there is none. */
    const storyChange = async (one: ArticleDraft, input: Record<string, unknown>): Promise<StoryChange | string> => {
      const blocks = shown.get(one.id);
      if (!blocks) return "read the article first, for its block numbers.";
      const at = (value: unknown) => (Number.isInteger(value) ? (value as number) : null);
      const [from, after] = [at(input.from), at(input.after)];
      const to = at(input.to) ?? from;
      const id = `change-${turn.tail()}`;
      // It has no photos to give: an address it made up, or read somewhere, isn't one.
      const said = await bench.tidy(withoutNewPhotos(words(input.text), one.body));
      if (!said && words(input.text)) return "you can't add a photo. Say where one would help, and they add it.";
      if (from !== null && to !== null) {
        if (from < 1 || to < from || to > blocks.length) return `it has blocks 1 to ${blocks.length}.`;
        return { id, part: "story", was: blocks.slice(from - 1, to), after: blocks[from - 2] ?? null, text: said };
      }
      if (after === null) return "say which blocks (from, to), or what it comes after (after).";
      if (after < 0 || after > blocks.length) return `it has blocks 1 to ${blocks.length}.`;
      return said ? { id, part: "story", was: [], after: blocks[after - 1] ?? null, text: said } : "give its text.";
    };

    const change = async (input: Record<string, unknown>) => {
      const one = about(input);
      if (!("body" in one)) return one;
      const heads = (["title", "subtitle"] as const).flatMap((part) =>
        [...new Set(lines(input[`${part}s`]))]
          .filter((said) => said !== one[part].trim())
          .slice(0, TITLES_MOST)
          .map((said) => ({ id: `change-${turn.tail()}`, part, was: one[part], text: said })),
      );
      const inStory = ["from", "after", "text"].some((key) => input[key] !== undefined);
      const story = inStory || !heads.length ? await storyChange(one, input) : null;
      if (typeof story === "string") return problem(`Nothing was suggested: ${story}`);
      const body = await bench.tidy(one.body);
      // As it stands by now: its writer may have been at it meanwhile.
      const now = find(one.id);
      if (!now) return problem("Nothing was suggested: that article is gone.");
      const next = now.body === one.body ? { ...now, body } : now;
      if (story?.was.length && !applyChange(next, story))
        return problem("Nothing was suggested: they have changed those words since. Read it again.");
      const others = (next.changes ?? []).filter(
        (c) => !(story && inPlaceOf(story)(c)) && !heads.some((h) => h.part === c.part),
      );
      if (!bench.keep({ ...next, changes: [...others, ...heads, ...(story ? [story] : [])] }))
        return problem("Nothing was suggested: this browser is out of room to keep it. Say so.");
      did(one.id, one.title, "suggested");
      return {
        status: "suggested",
        id: one.id,
        message: "It is shown in the article, for them to keep or turn down. Their words are as they were.",
      };
    };

    const RUNS: Record<string, (input: Record<string, unknown>) => unknown> = {
      [PLAN_ARTICLE]: plan,
      [DRAFT_ARTICLE]: draft,
      [READ_ARTICLE]: read,
      [CHANGE_ARTICLE]: change,
    };
    const here = bench.here ? find(bench.here) : undefined;
    return {
      id: "articles",
      claims: [DRAFTED],
      // There is nothing to read or change until one is begun.
      get tools() {
        return [TOOLS.plan, TOOLS.draft, ...(bench.begun().length ? [TOOLS.read, TOOLS.change] : [])];
      },
      accepts: [READ_ARTICLE, CHANGE_ARTICLE],
      rules: [],
      ...(bench.here && {
        context: [
          here && hasWords(here)
            ? `On their screen: the article they are writing, ${JSON.stringify(here.title || "Untitled")}, id ${here.id}, ${wordCount(here.body)} words so far.`
            : "On their screen: a new article of theirs, with nothing written yet.",
        ],
      }),
      // One after another: a change is made beside the one before it.
      queue: () => "article",
      run: (call) => RUNS[call.name]((call.input as Record<string, unknown> | null) ?? {}),
      ending: () => {
        const last = made[made.length - 1];
        if (last)
          return last.did === "drafted"
            ? "I've drafted it. It's yours to open, change and publish."
            : "There's a suggestion in your article. Keep it, or leave your words as they are.";
        return plans.length ? "Here's what it could be. Pick one, or tell me what's different." : null;
      },
      parts: () => ({ articles: made, plans }),
    };
  },
};
