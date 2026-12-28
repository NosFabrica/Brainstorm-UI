/** Putting right only what was flagged: whatever a model sends back, the rest of the draft is as it was. */
import { describe, expect, it } from "vitest";
import { openMend } from "./mend";
import { passagesToMend, type Against } from "./check";

const against = (over: Partial<Against> = {}): Against => ({ said: "", read: "", mine: [], ...over });
const open = (texts: string[], over: Partial<Against> = {}) => openMend(texts, against(over))!;

const DRAFT = "Moved my notes over.\n\nIt took 40 minutes. Search works offline, ask @ana.";

describe("mending a draft", () => {
  it("asks about the flagged sentences, by number, with why", () => {
    expect(open([DRAFT, "Fine.", "It's not a tool, it's a home."]).asked).toEqual([
      { n: 1, says: "It took 40 minutes.", why: "nobody gave the number 40" },
      { n: 2, says: "It's not a tool, it's a home.", why: expect.stringContaining("say only what is so") },
    ]);
  });

  it("is nothing where nothing is flagged", () => {
    expect(openMend(["Walked the dog."], against())).toBeNull();
    expect(openMend([], against())).toBeNull();
  });

  it("puts the new words in that place alone", () => {
    expect(open([DRAFT]).put([{ n: 1, say: "It took a while." }])).toEqual({
      texts: ["Moved my notes over.\n\nIt took a while. Search works offline, ask @ana."],
      kept: [],
    });
  });

  it("cuts a sentence given no words, and one space with it", () => {
    expect(open([DRAFT]).put([{ n: 1, say: "" }]).texts).toEqual([
      "Moved my notes over.\n\nSearch works offline, ask @ana.",
    ]);
    expect(open(["Moved. It took 40 minutes."]).put([{ n: 1, say: " " }]).texts).toEqual(["Moved."]);
    expect(open(["One.\n\nIt took 40 minutes.\n\nTwo."]).put([{ n: 1, say: "" }]).texts).toEqual(["One.\n\nTwo."]);
    expect(open(["- It took 40 minutes.\n- Fine."]).put([{ n: 1, say: "" }]).texts).toEqual(["- Fine."]);
  });

  it("leaves spaces and paragraphs right whichever sentences go", () => {
    const FLAGGED = ["It took 40 minutes.", "Room for 25.", "Up at 6:45.", "It cost 99."];
    const PLAIN = ["We moved.", "Fine here.", "Rain again.", "Good day."];
    for (const size of [2, 3, 4])
      for (let which = 1; which < 2 ** size - 1; which++)
        for (let breaks = 0; breaks < 2 ** (size - 1); breaks++) {
          const parts = Array.from({ length: size }, (_, i) => ((which >> i) & 1 ? FLAGGED[i] : PLAIN[i]));
          const text = parts.map((p, i) => (i ? ((breaks >> (i - 1)) & 1 ? "\n\n" : " ") : "") + p).join("");
          const mend = open([text]);
          const [left] = mend.put(mend.asked.map(({ n }) => ({ n, say: "" }))).texts;
          expect(left.split(/ |\n\n/).join(" ")).toBe(parts.filter((p) => PLAIN.includes(p)).join(" "));
          expect(left).not.toMatch(/\n{3}| \n|\n | {2}|[.]\S/);
          // Paragraphs stay apart: a break anywhere between two that stay is one between them.
          const stay = parts.flatMap((p, i) => (PLAIN.includes(p) ? [i] : []));
          const apart = stay.slice(1).filter((to, k) => (breaks >> stay[k]) & ((1 << (to - stay[k])) - 1)).length;
          expect(left.split("\n\n")).toHaveLength(apart + 1);
        }
  });

  it("keeps a name of several words whole", () => {
    const mend = openMend(["It took 40 minutes with @Ana Costa."], against(), ["Ana Costa"])!;
    expect(mend.put([{ n: 1, say: "It took a while with @Ana." }]).kept).toHaveLength(1);
  });

  it("never leaves a text with nothing in it", () => {
    const { texts, kept } = open(["It took 40 minutes.", "Fine."]).put([{ n: 1, say: "" }]);
    expect(texts).toEqual(["It took 40 minutes.", "Fine."]);
    expect(kept).toHaveLength(1);
  });

  it.each([
    ["a link lost", "In 40 days: https://a.example/x", "Soon."],
    ["a name lost", "@ana took 40 minutes.", "It took a while."],
    ["a hashtag lost", "In 40 days #gm", "Soon."],
    ["a nostr address lost", "In 40 days nostr:note1abc", "Soon."],
    ["another number nobody gave", "It took 40 minutes.", "It took 35 minutes."],
    ["a name nobody wrote", "It took 40 minutes.", "It took @bob a while."],
    ["a link nobody wrote", "It took 40 minutes.", "It took a while: https://b.example"],
    ["much more said", "It took 40 minutes.", `It took a while. ${"And more was said of it. ".repeat(8)}`],
    ["the same shape again", "It's not a tool, it's a home.", "It isn't a tool. It's a place."],
  ])("keeps the old sentence where the new one has %s", (_, draft, say) => {
    const { texts, kept } = open([draft], { said: "@ana #gm https://a.example/x nostr:note1abc" }).put([{ n: 1, say }]);
    expect(texts).toEqual([draft]);
    expect(kept).toEqual([{ n: 1, why: expect.any(String) }]);
  });

  it("doesn't say the sentences beside it twice, where the new words have them too", () => {
    const text = "I quit. It took 40 days. I read more. I walk.";
    const put = (say: string) => open([text]).put([{ n: 1, say }]).texts[0];
    const right = "I quit. It took a while. I read more. I walk.";
    expect(put("It took a while. I read more.")).toBe(right);
    expect(put("It took a while. I read more. I walk.")).toBe(right);
    expect(put("I quit. It took a while.")).toBe(right);
    expect(put("I quit. I read more.")).toBe("I quit. I read more. I walk.");
  });

  it("lets go of a hashtag the draft came up with", () => {
    expect(open(["Gm #coffeechain, it took 40 minutes."]).put([{ n: 1, say: "Gm, it took a while." }]).texts).toEqual([
      "Gm, it took a while.",
    ]);
  });

  it("takes each place once, and none that isn't there", () => {
    const mend = open([DRAFT]);
    mend.put([{ n: 1, say: "It took a while." }]);
    const { texts, kept } = mend.put([
      { n: 1, say: "It took ages." },
      { n: 7, say: "Hello." },
    ]);
    expect(texts[0]).toContain("It took a while.");
    expect(kept.map((k) => k.n)).toEqual([1, 7]);
  });

  it("changes no character outside what was flagged, whatever the draft and the answer", () => {
    const parts = [
      "Rain all day.",
      "It took 40 minutes.",
      "It's not a tool, it's a home.",
      "Ask @ana — she knows.",
      "そうです。",
      "４０分かかった。",
      "> a line",
      "- 12 eggs",
      "See https://a.example/40 now.",
      "\n\n",
      "🙂",
      "  ",
      "## 7 days",
    ];
    const answers = ["", "Fine.", "It took 99 days.", "$& $1 \\n", "そうだね。"];
    // A plain generator with a seed, so one that fails can be run again.
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 500; round++) {
      const draft = Array.from({ length: 1 + next(9) }, () => parts[next(parts.length)]).join([" ", "\n"][next(2)]);
      const passages = passagesToMend(draft, against());
      const mend = openMend([draft], against());
      expect(!!mend).toBe(passages.length > 0);
      if (!mend) continue;
      const [after] = mend.put(mend.asked.map(({ n }) => ({ n, say: answers[next(answers.length)] }))).texts;
      // What stood between the flagged places is all there still, in order.
      let from = 0;
      let at = 0;
      for (const p of [...passages, { at: draft.length, to: draft.length }]) {
        for (const kept of draft
          .slice(at, p.at)
          .split(/\s+/)
          .filter((w) => /[\p{L}\p{N}]/u.test(w))) {
          const found = after.indexOf(kept, from);
          expect(found, `${JSON.stringify(kept)} of ${JSON.stringify(draft)}`).toBeGreaterThanOrEqual(0);
          from = found + kept.length;
        }
        at = p.to;
      }
    }
  });
});
