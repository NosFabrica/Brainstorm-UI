/** What code can see in a draft: what it names, and as much of what people really write that it must leave be. */
import { describe, expect, it } from "vitest";
import { passagesToMend, type Against } from "./check";

const against = (over: Partial<Against> = {}): Against => ({ said: "", read: "", mine: [], ...over });
/** The sentences flagged, as they stand in the draft. */
const flagged = (draft: string, over: Partial<Against> = {}) =>
  passagesToMend(draft, against(over)).map((p) => draft.slice(p.at, p.to));

describe("numbers nobody gave", () => {
  it("flags the sentence one is in, and only that", () => {
    expect(
      flagged("I moved my notes over. It took 40 minutes. Search works.", { said: "moved my notes over" }),
    ).toEqual(["It took 40 minutes."]);
  });

  it.each([
    ["the same", "It took 40 minutes.", "took me 40 minutes"],
    ["read, not said", "It took 40 minutes.", ""],
    ["a time on another clock", "Doors at 19:00.", "doors at 7pm"],
    ["a time with its minutes", "Doors at 7:30.", "doors at 19:30"],
    ["said as a word", "I read 5 books.", "read five books"],
    ["said short", "It cost 5,000 sats.", "cost 5k sats"],
    ["with the other separator", "It cost 5.000 sats.", "cost 5,000 sats"],
    ["with a zero in front", "On 8 January.", "on 2027-01-08"],
    ["fullwidth", "４０分かかった。", "40分"],
    ["a decimal", "It is 5.5 km.", "5,5 km walk"],
    ["an hour on another clock, in Japanese", "15時前に着く", "arrive before 3"],
    ["an hour on another clock, in German", "Um 20 Uhr geht es los.", "starts at 8"],
    [
      "one or two, said without a number",
      "電池は1ヶ月前に替えた。靴下は2倍。",
      "changed the battery a month ago. twice the socks",
    ],
  ])("lets one by that is %s", (_, draft, said) => {
    expect(flagged(draft, said ? { said } : { read: "took 40 minutes" })).toEqual([]);
  });

  it("flags fullwidth digits nobody gave", () => {
    expect(flagged("朝は静かだった。４０分歩いた。")).toEqual(["４０分歩いた。"]);
  });

  it.each([
    ["a link", "Here: https://example.com/2024/12 is it."],
    ["a name", "Thanks @user42 for that."],
    ["a hashtag", "Good day #bitcoin2026"],
    ["a list's marks", "1. Water\n2. Bread\n3) Salt"],
    ["a thread's mark", "2/5 The second part."],
    ["a thread's mark at the end", "The second part. (2/5)"],
  ])("isn't one of the numbers in %s", (_, draft) => {
    expect(flagged(draft)).toEqual([]);
  });
});

describe("sentences from an older post", () => {
  const old = "the garden is finally coming back after that awful frost";

  it("flags a run of their older words", () => {
    expect(flagged("Quick one. The garden is finally coming back after that awful frost!", { mine: [old] })).toEqual([
      "The garden is finally coming back after that awful frost!",
    ]);
  });

  it("lets by what they said again now, what they always say, and a few words alike", () => {
    expect(flagged("The garden is finally coming back.", { mine: [old], said: `say: ${old}` })).toEqual([]);
    const hello = "good morning to all of you out there";
    expect(flagged("Good morning to all of you out there! Rain.", { mine: [hello, `${hello}, again`] })).toEqual([]);
    expect(flagged("The garden is finally dry.", { mine: [old] })).toEqual([]);
  });

  it("counts by the character where words aren't spaced", () => {
    const mine = ["昨日は友達と一緒に海まで自転車で行ってきました"];
    expect(flagged("今日は雨。昨日は友達と一緒に海まで自転車で行ってきました。", { mine })).toEqual([
      "昨日は友達と一緒に海まで自転車で行ってきました。",
    ]);
    expect(flagged("友達と一緒に山へ。", { mine })).toEqual([]);
  });
});

describe("saying what a thing isn't to say what it is", () => {
  it.each([
    ["This isn't a tool. It's a home.", "This isn't a tool. It's a home."],
    ["Nice. It’s not a feed, it’s a place to think. Bye.", "It’s not a feed, it’s a place to think."],
    ["I run it for control. Not convenience.", "Not convenience."],
    ["No ads. No tracking. Just posts.", "No ads. No tracking."],
    ["You own it. That's the whole point.", "That's the whole point."],
  ])("flags %s", (draft, passage) => {
    expect(flagged(draft)).toEqual([passage]);
  });

  it.each([
    "I'm not sure, but I'll go.",
    "It's not working on my phone.",
    "Not sure what to make of it.",
    "Don't share that key. That exposes your account.",
    "He isn't coming. He's ill.",
    "No idea. Ask Maria.",
    "What is the point of a relay?",
  ])("lets %s by", (draft) => {
    expect(flagged(draft)).toEqual([]);
  });

  it("lets it by where they said it so themselves", () => {
    expect(flagged("It isn't a tool. It's a home.", { said: "say it isn't a tool, it's a home" })).toEqual([]);
  });
});

describe("small numbers and hours", () => {
  it("still flags one or two of what was never said, and hours nobody could have meant", () => {
    expect(flagged("2 million people read it.")).toHaveLength(1);
    expect(flagged("It starts at 15 Uhr.", { said: "starts at 4" })).toHaveLength(1);
    expect(flagged("It took 15 minutes.", { said: "there were 3 of us" })).toHaveLength(1);
    expect(flagged("15時間かかった。", { said: "3 of us" })).toHaveLength(1);
  });
});

describe("numbers in any writing", () => {
  it.each(["$1,234.56", "192.168.1.1", "٤٠ دقيقة", "४० मिनट", "1.234,56 €"])(
    "lets %s by where they gave it",
    (number) => {
      expect(flagged(`It was ${number}.`, { said: `was ${number}` })).toEqual([]);
    },
  );
  it("knows one given in other digits", () => {
    expect(flagged("استغرق ٤٠ دقيقة.", { said: "40 minutes" })).toEqual([]);
    expect(flagged("استغرق ٤٠ دقيقة.")).toHaveLength(1);
  });
});

describe("older articles, beside the posts", () => {
  const OLD = "The depot keeps no record of who chose the hour of the last tram.";

  it("names what is from one, a post that told of it notwithstanding", () => {
    expect(flagged(OLD, { articles: [OLD] })).toHaveLength(1);
    expect(flagged(OLD, { articles: [OLD], mine: [`New: ${OLD}`] })).toHaveLength(1);
    expect(flagged(OLD, { articles: [OLD, `Again. ${OLD}`] })).toEqual([]);
  });

  it("holds a post to the dashes of their posts, and an article to those of their articles", () => {
    const draft = "Rain again — and no tram.";
    const [mine, articles] = [["rain again"], ["The depot — closed."]];
    expect(flagged(draft, { mine, articles })).toHaveLength(1);
    expect(flagged(draft, { mine, articles, article: true })).toEqual([]);
    expect(flagged(draft, { mine: articles, articles: mine, article: true })).toHaveLength(1);
    // With none of its kind, by what there is.
    expect(flagged(draft, { articles })).toEqual([]);
    expect(flagged(draft, { mine: articles, article: true })).toEqual([]);
  });
});

describe("older posts, however they came", () => {
  const OLD = "Tram 28 was full again so I walked up the hill to the market";
  it("counts one read twice, cut or laid out another way, as one", () => {
    const draft = "So I walked up the hill to the market.";
    expect(flagged(draft, { mine: [OLD, OLD.toLowerCase()] })).toHaveLength(1);
    expect(flagged(draft, { mine: [`${OLD} and back`, `${OLD} an…`] })).toHaveLength(1);
    expect(flagged(draft, { mine: [OLD, `Yesterday, so I walked up the hill to the market`] })).toEqual([]);
  });
  it("tells words apart in Hindi, and in Japanese beside Latin words", () => {
    expect(flagged("मुझे बहुत खुशी हुई।", { mine: ["कल मुझे बहुत खुशी मिली"] })).toEqual([]);
    const japanese = "Bitcoinの勉強会に行ってきた。とても楽しかったし、また行きたい。";
    expect(flagged(japanese, { mine: [japanese] }).length).toBeGreaterThan(0);
  });
});

describe("dashes", () => {
  it("flags one only where they don't write them", () => {
    const draft = "It works — most days.";
    expect(flagged(draft)).toEqual([draft]);
    expect(flagged(draft, { said: "works — mostly" })).toEqual([]);
    expect(flagged(draft, { mine: ["rain again — of course"] })).toEqual([]);
    expect(flagged(draft, { read: "others — do" })).toEqual([draft]);
  });
});

describe("what comes back", () => {
  it("leaves a quotation of what was said or read alone, and not one that was made up", () => {
    const said = "Privacy isn't a feature. It's a right.";
    expect(flagged(`Ana put it well: "${said}"`, { read: said })).toEqual([]);
    expect(flagged(`> ${said}\n\nAgreed.`, { read: said })).toEqual([]);
    expect(flagged(`Ana put it well: "${said}"`)).not.toEqual([]);
  });

  it("is whole sentences, each once, in order, without the marks before them", () => {
    const draft = "- It took 40 minutes — or 50.\n- Fine.\n## In 3 days";
    const found = passagesToMend(draft, against());
    expect(found.map((p) => draft.slice(p.at, p.to))).toEqual(["It took 40 minutes — or 50.", "In 3 days"]);
    expect(found[0].whys).toHaveLength(3);
  });

  it("is a few at most", () => {
    const draft = Array.from({ length: 30 }, (_, i) => `It took ${i + 100} days.`).join(" ");
    expect(passagesToMend(draft, against())).toHaveLength(8);
  });

  it("is nothing for a clean draft, or none", () => {
    expect(flagged("Walked the dog. Rain all the way.")).toEqual([]);
    expect(flagged("")).toEqual([]);
  });
});
