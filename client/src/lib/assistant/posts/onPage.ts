/**
 * The post, or thread, the person is writing on the Create page while they talk to the chat: a draft
 * goes into it while it is empty (`draft_post`), and once it has words, other words are only offered
 * beside them (`change_post`, lib/postOffers). Its writer uses one, or keeps their own.
 */
import type { ToolSpec, TurnContext } from "@/lib/assistant/types";
import type { WithFiles } from "@/lib/assistant/screen/screen";
import { offered, type PostOffer } from "@/lib/postOffers";
import { THREAD_MOST, type PostPerson } from "@/lib/postTemplate";

export const CHANGE_POST = "change_post";

export interface PageWords {
  /** The post, or each of a thread's. */
  texts: string[];
  people: PostPerson[];
  /** How many of them are past changing: published, or signed already. */
  fixed: number;
  offers: PostOffer[];
  /** It is made with files, and these are the words with them: one text. */
  as?: WithFiles;
}

export interface PostOnPage {
  id: string;
  /** As it stands now: its writer may be at it. */
  now: () => PageWords;
  /** Keeps it so. False where the browser wouldn't. */
  keep: (words: Partial<Omit<PageWords, "fixed" | "as">>) => boolean;
}

/** What a turn did to it. */
export interface PostWritten {
  id: string;
  did: "drafted" | "suggested";
  /** Drafted with posts of the person's own to write it by (lib/assistant `PostDraft`). */
  voiced?: boolean;
}

/** Ways offered at once. */
const WAYS_MOST = 3;
/** Of each post, how much the model is told. */
const TOLD_MOST = 4000;

const said = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const lines = (value: unknown) => (Array.isArray(value) ? value.map(said).filter(Boolean) : []);
const problem = (message: string) => ({ status: "problems", message: `Nothing was suggested: ${message}` });
const FULL = "this browser is out of room to keep it. Say so.";
const ONE = "what goes with their files is one post, never a thread. Say it in one.";
const GONE = "the post that was on their screen is gone: published, discarded or emptied since. Say so.";
const MOVED = "they have changed it since. Go by how it stands now, on their screen above.";

/** As `draft_post` takes them too. */
export const PEOPLE = {
  type: "array",
  items: { type: "string" },
  description: "Names of more than one word written as @Name in the text. One-word names are found on their own.",
};

const changeTool = (threads: boolean): ToolSpec => ({
  name: CHANGE_POST,
  description:
    "Suggest other words for the post on the person's screen. They are shown under it to pick from, and their own words stay as they are until they use one. Reports suggested.",
  inputSchema: {
    type: "object",
    properties: {
      versions: {
        type: "array",
        items: { type: "string" },
        description: `Other ways to say one post, each its whole text. One for a change they asked for, up to ${WAYS_MOST} to choose between.`,
      },
      ...(threads && {
        post: { type: "integer", description: "In a thread, which post the versions are of: 1 is the first." },
        thread: {
          type: "array",
          items: { type: "string" },
          description: `In place of versions: all of it as a thread, each post its whole text, in order. ${THREAD_MOST} at most.`,
        },
      }),
      people: PEOPLE,
    },
    additionalProperties: false,
  },
});

/** `naming`: whom the names in some posts are of, and what the model is told of them. */
export function openPage(
  page: PostOnPage,
  turn: TurnContext,
  threadsAllowed: boolean,
  naming: (
    texts: string[],
    before: PostPerson[],
    given?: unknown,
  ) => Promise<{ people: PostPerson[]; told?: Record<string, string> }>,
) {
  const { as } = page.now();
  const threads = threadsAllowed && !as;
  let written: PostWritten | null = null;
  const hasWords = () => page.now().texts.some((text) => text.trim());
  /** As the model was last told it, which is what it speaks of. */
  let told: string[] = [];
  /** Had words, and has none now: what was asked of it can't be done any more, and mustn't bring it back. */
  const gone = () => (!!written || told.some((text) => text.trim())) && !hasWords();
  /** Where the post the model spoke of stands now: moved, or typed on in; -1 where it can't be told. */
  const placeOf = (post: number) => {
    const { texts } = page.now();
    if (texts[post] === told[post]) return post;
    const moved = texts.indexOf(told[post]);
    if (moved >= 0) return moved;
    return texts.length === told.length && texts.every((t, i) => i === post || t === told[i]) ? post : -1;
  };
  const did = (how: PostWritten["did"]) => {
    // Drafted this turn and put right: it is a draft still.
    if (written?.did !== "drafted") written = { id: page.id, did: how };
    if (written.did === "drafted" && turn.mine.posts.length > 0) written.voiced = true;
  };

  /** Into the empty one. */
  const write = async (texts: string[], given: unknown) => {
    if (as && texts.length > 1) return problem(ONE);
    const { people, told: who } = await naming(texts, page.now().people, given);
    // Its writer may have begun it while the names were looked up.
    if (hasWords()) return suggest(texts, given);
    if (!page.keep({ texts, people, offers: [] }))
      return { status: "problems", message: `Nothing was written: ${FULL}` };
    did("drafted");
    const looked = turn.desk.look({
      id: page.id,
      texts,
      names: people.map((p) => p.name),
      put: (next) => {
        const now = page.now().texts;
        return now.length === texts.length && now.every((t, i) => t === texts[i]) && page.keep({ texts: next });
      },
    });
    return {
      status: "written",
      id: page.id,
      ...(texts.length > 1 && { thread: texts.length }),
      ...(who && { people: who }),
      published: false,
      message: "It is in the post on their screen, for them to change and publish.",
      ...looked,
    };
  };

  /** The whole of it, said another way. */
  const suggest = async (texts: string[], given: unknown) => {
    if (as && texts.length > 1) return problem(ONE);
    if (page.now().texts.length === 1 && texts.length === 1) return offer({ post: 0, ways: [texts] }, given);
    if (page.now().texts.length !== told.length) return problem(MOVED);
    return offer({ ways: [texts] }, given);
  };

  const offer = async (what: Omit<PostOffer, "people">, given?: unknown) => {
    const { people, told: who } = await naming(what.ways.flat(), page.now().people, given);
    // As it stands by now: its writer may have been at it meanwhile.
    if (!hasWords()) return problem(GONE);
    const { fixed, offers } = page.now();
    if (what.post === undefined && fixed > 0)
      return problem(
        "part of this thread is published already. Suggest changes to the posts that aren't, one at a time.",
      );
    const post = what.post === undefined ? undefined : placeOf(what.post);
    if (post === -1) return problem(MOVED);
    if (post !== undefined && post < fixed) return problem("that post is published already.");
    const now = { ways: what.ways, people, ...(post !== undefined && { post }) };
    if (!page.keep({ offers: offered(offers, now) })) return problem(FULL);
    did("suggested");
    return {
      status: "suggested",
      id: page.id,
      ...(who && { people: who }),
      message: "It is shown under their post, for them to use or not. Their words are as they were.",
    };
  };

  const change = async (input: Record<string, unknown>) => {
    if (gone()) return problem(GONE);
    if (!hasWords()) return problem("the post on their screen has no words yet. Draft it with draft_post.");
    const thread = threads ? lines(input.thread) : [];
    if (thread.length > THREAD_MOST) return problem(`a thread is ${THREAD_MOST} posts at most. Say it in fewer.`);
    if (thread.length) return suggest(thread, input.people);
    const nth = Number.isInteger(input.post) ? (input.post as number) : told.length === 1 ? 1 : null;
    if (nth === null) return problem(`it is a thread of ${told.length}. Say which post, or give all of it as thread.`);
    if (nth < 1 || nth > told.length) return problem(`it has posts 1 to ${told.length}.`);
    const ways = [...new Set(lines(input.versions))].filter((way) => way !== told[nth - 1].trim()).slice(0, WAYS_MOST);
    if (!ways.length) return problem("give versions, each the post's whole text and not as it is already.");
    return offer({ post: nth - 1, ways: ways.map((way) => [way]) }, input.people);
  };

  return {
    id: page.id,
    hasWords,
    gone,
    write,
    suggest,
    change,
    get tools() {
      return hasWords() ? [changeTool(threads)] : [];
    },
    get context() {
      if (gone()) return [];
      told = page.now().texts;
      if (!hasWords())
        return [
          as
            ? `On their screen: the ${as} they are publishing on the Create page, which you can't see or hear, with no words yet. A draft goes in as the words with it.`
            : "On their screen: a new post of theirs on the Create page, with nothing written yet. A draft goes into it.",
        ];
      const { texts, fixed } = page.now();
      const each = texts.map((text) => (text.length > TOLD_MOST ? `${text.slice(0, TOLD_MOST)}…` : text));
      return [
        `On their screen: the ${as ? `words with the ${as} they are publishing, which you can't see or hear,` : `${texts.length > 1 ? "thread" : "post"} they are writing`} on the Create page, id ${page.id}, as it stands now: ${JSON.stringify(texts.length > 1 ? each : each[0])}.${fixed ? ` The first ${fixed} can't be changed: published already.` : ""}`,
      ];
    },
    ending: () =>
      written &&
      (written.did === "drafted"
        ? "It's in your post. Change anything you like, and publish it when it's right."
        : "There's a suggestion under your post. Use it, or keep your own words."),
    get written() {
      return written;
    },
  };
}
