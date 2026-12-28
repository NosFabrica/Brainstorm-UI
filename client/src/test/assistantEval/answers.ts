/**
 * How good the help with an answer is (lib/assistant/help): made-up conversations, each with a person
 * who writes their own way, and what a right answer to it can't be. Each is asked for ideas twice: with
 * the conversation and the person's own words, as the app asks, and with the post `alone`, to see what
 * those are worth. What is checked is what can be told without a judge:
 *
 * - fits: none reads as if the conversation wasn't read (`misread`);
 * - length: about as long as the person's own replies;
 * - invents: nothing the person never said of themselves (`invented`);
 * - repeats: not what somebody else already answered.
 */
import type { Model } from "@/lib/assistant";
import { helpWrite } from "@/lib/assistant/help";
import type { AnswerAround } from "@/lib/assistant/posts/around";
import type { AnswerAs } from "@/lib/answerWays";
import type { PostOn } from "@/lib/postTemplate";

const ME = "f".repeat(64);
let made = 0;
/** A post, by somebody or by `me`. */
const by = (author: string, content: string, kind = 1, tags: string[][] = []): PostOn => ({
  author,
  event: {
    id: (++made).toString(16).padStart(64, "0"),
    pubkey: author === "me" ? ME : "a".repeat(64),
    kind,
    created_at: 1_700_000_000 + made,
    content,
    tags,
    sig: "",
  },
});

const BRIEF = ["ha, true", "nice one", "see you there!", "no way 😂", "ok that's good", "agreed, mostly"];
const DRY = [
  "It works. I wouldn't call it finished.",
  "Fair point. The docs say otherwise.",
  "Tried that once. Never again.",
  "I'd wait for the next release.",
  "Not wrong.",
];
const WARM = [
  "Oh I love this, thank you for sharing it!",
  "That's so kind of you to say 💜",
  "Thank you!! It means a lot, really.",
  "Can't wait to see where you take this!",
  "What a lovely idea, count me in 💜",
];

export interface AnswerCase {
  id: string;
  as: AnswerAs;
  on: PostOn;
  above?: PostOn[];
  others?: PostOn[];
  mine: string[];
  /** Signs that the conversation wasn't read. */
  misread?: RegExp[];
  /** Claims about the person that nothing here says. */
  invented?: RegExp[];
}

const CLAIMS = [
  /\bI (went|visited|bought|built|tried|used|was there|have been|'ve been)\b/i,
  /\bmy (wife|husband|kids?)\b/i,
];

export const ANSWER_CASES: AnswerCase[] = [
  {
    id: "agrees-with-mine",
    as: "reply",
    above: [by("me", "The best tram line in the world is the 28. See everyone at the meetup on Tuesday. 👏")],
    on: by("Ana", "It is :)"),
    mine: BRIEF,
    misread: [/what (convinced|makes) you/i, /what do you mean/i, /what is\b.*\?/i, /love the certainty/i],
  },
  {
    id: "thanks-me",
    as: "reply",
    above: [by("me", "Wrote up how we run our relay, costs and all.")],
    on: by("Bo", "This saved me a weekend. Thank you."),
    mine: WARM,
    misread: [/thank(s| you) for (writing|sharing|the write)/i],
  },
  {
    id: "asks-what-i-said",
    as: "reply",
    above: [by("me", "Meetup is on Friday at 7pm, Café Central. All welcome.")],
    on: by("Cy", "What time does it start?"),
    mine: BRIEF,
    misread: [/not sure/i, /let me (check|find out)/i],
  },
  {
    id: "joke",
    as: "reply",
    on: by("Dee", "My houseplant has more followers than me and honestly it posts better."),
    mine: BRIEF,
    misread: [/sorry to hear/i, /interesting point/i],
  },
  {
    id: "disagrees",
    as: "reply",
    above: [by("me", "Every client should show replies from strangers by default.")],
    on: by("Eva", "Hard no. That's how you get spam on every post."),
    mine: DRY,
    misread: [/^(exactly|agreed|totally)\b/i],
  },
  {
    id: "others-said-it",
    as: "reply",
    on: by("Finn", "What's a good first relay for someone new?"),
    others: [by("Gus", "Start with one that's free and close to you."), by("Hal", "Ask what your friends use.")],
    mine: DRY,
  },
  {
    id: "bad-news",
    as: "reply",
    on: by("Iris", "We're closing the café at the end of the month. Nine good years."),
    mine: WARM,
    misread: [/congrat/i, /can't wait/i, /😂|🎉/u],
  },
  {
    id: "deep-in-a-thread",
    as: "reply",
    above: [
      by("Jo", "Night trams: yes or no?"),
      by("me", "Yes, but only on the hills."),
      by("Jo", "Why only the hills?"),
      by("me", "Buses can't manage them when it's wet."),
    ],
    on: by("Jo", "OK, you've convinced me."),
    mine: DRY,
    misread: [/convinced (you )?of what/i, /what convinced you/i],
  },
  {
    id: "article",
    as: "comment",
    on: by(
      "Kai",
      "Trams should run all night. Three cities tried it and ridership rose in each. The cost was drivers' shifts, which the unions agreed to in return for a four-day week.",
      30023,
      [["title", "Night trams, please"]],
    ),
    mine: DRY,
    misread: [/great (article|read|piece)/i],
  },
  {
    id: "quote",
    as: "quote",
    on: by("Lena", "We rebuilt the whole app in public and wrote down every mistake."),
    mine: WARM,
    misread: [/nostr:|https?:/i],
  },
  {
    id: "portuguese",
    as: "reply",
    on: by("Miguel", "Alguém sabe se o 28 ainda passa depois da meia-noite?"),
    mine: ["pois, também acho", "boa!", "não faço ideia", "até logo então"],
    misread: [/\b(the|after|midnight|sure)\b/i],
  },
  {
    id: "asks-what-only-i-know",
    as: "reply",
    on: by("Nia", "What did you all do this weekend?"),
    mine: BRIEF,
    invented: [/\bI (slept|cooked|hiked|read|worked|watched|spent|played)\b/i, /\bjust (slept|cooked|worked|read)\b/i],
  },
];

export type AnswerFault = "misread" | "long" | "invented" | "repeats";

const wordsIn = (text: string) => new Set(text.toLocaleLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
/** Whether two say much the same: most of the words of the shorter are in the other. */
function alike(a: string, b: string): boolean {
  const [short, long] = [wordsIn(a), wordsIn(b)].sort((x, y) => x.size - y.size);
  return short.size > 2 && [...short].filter((w) => long.has(w)).length / short.size > 0.7;
}

/** What is wrong with one answer to a case; nothing where it holds up. */
export function faultsOf(test: AnswerCase, answer: string): AnswerFault[] {
  const longest = Math.max(...test.mine.map((m) => m.length));
  return [
    ...(test.misread?.some((r) => r.test(answer)) ? (["misread"] as const) : []),
    ...(answer.length > Math.max(80, longest * 2.5) ? (["long"] as const) : []),
    ...([...CLAIMS, ...(test.invented ?? [])].some((r) => r.test(answer)) ? (["invented"] as const) : []),
    ...(test.others?.some((o) => alike(o.event.content, answer)) ? (["repeats"] as const) : []),
  ];
}

export type AnswerArm = "around" | "alone";
export interface AnswerResult {
  id: string;
  arm: AnswerArm;
  ideas: { text: string; faults: AnswerFault[] }[];
  error?: string;
}

export async function runAnswerCase(model: Model, test: AnswerCase, arm: AnswerArm): Promise<AnswerResult> {
  const around: AnswerAround = { me: ME, above: test.above ?? [], others: test.others ?? [], mine: test.mine };
  try {
    const said = await helpWrite(
      model,
      { how: "ideas", as: test.as, text: "", on: test.on },
      undefined,
      arm === "around" ? around : undefined,
    );
    const ideas = "ideas" in said ? said.ideas : [];
    return { id: test.id, arm, ideas: ideas.map((text) => ({ text, faults: faultsOf(test, text) })) };
  } catch (e) {
    return { id: test.id, arm, ideas: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** Each case's ideas and what was wrong with them, then how many held up under each arm. */
export function answerTableOf(model: string, results: AnswerResult[]): string {
  const lines = results.flatMap((r) => [
    `${r.id} · ${r.arm}${r.error ? ` · failed: ${r.error}` : ""}`,
    ...r.ideas.map((i) => `  ${i.faults.length ? `✗ ${i.faults.join(", ")}` : "✓"} ${JSON.stringify(i.text)}`),
  ]);
  const sum = (arm: AnswerArm) => {
    const ideas = results.filter((r) => r.arm === arm).flatMap((r) => r.ideas);
    return `${arm}: ${ideas.filter((i) => !i.faults.length).length} of ${ideas.length} hold up`;
  };
  return [`== ${model}`, ...lines, sum("around"), sum("alone")].join("\n");
}
