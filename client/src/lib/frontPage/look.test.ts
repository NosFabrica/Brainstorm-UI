import { describe, expect, it } from "vitest";
import type { Art, Corpus } from "./corpus";
import { lookCandidates, lookForPage, lookMessages, readLook, topOf } from "./look";
import type { EditionPlan } from "./plan";
import { chatRequestBody } from "./writer";

const id = (n: number) => String(n).padStart(64, "0");
const art = (n: number, event: number, desk = "notes", over: Partial<Art> = {}): Art => ({
  id: `art-${n}`,
  url: `https://ex.example/${n}.jpg`,
  mime: "image/jpeg",
  width: null,
  height: null,
  alt: null,
  eventId: id(event),
  pubkey: "a".repeat(64),
  byline: "A",
  desk,
  caption: "",
  ...over,
});
const story = (...events: number[]) => ({ ids: events.map(id), angle: `about ${events[0]}` });
const plan = (lead: number, ...stories: number[]): EditionPlan => ({
  lead: story(lead),
  stories: stories.map((n) => story(n)),
  full: [],
  art: [],
  motto: null,
});
const corpusOf = (...pictures: Art[]) => ({ art: pictures }) as unknown as Corpus;
const ids = (list: { art: Art }[]) => list.map((c) => c.art.id);

describe("the pictures looked at for the top", () => {
  it("are the first stories' own, in the plan's order, then the photo posts", () => {
    const corpus = corpusOf(art(1, 9, "pictures"), art(2, 5), art(3, 1), art(4, 7), art(5, 8, "pictures"));
    // Story 7 comes fifth: too far down to stand at the top.
    expect(ids(lookCandidates(corpus, plan(1, 5, 2, 3, 7)))).toEqual(["art-3", "art-2", "art-1", "art-5"]);
  });

  it("have a story's photo post past the first four, still as its story's", () => {
    const corpus = corpusOf(art(1, 1), art(2, 1), art(3, 2), art(4, 2), art(5, 3, "pictures"), art(6, 9, "pictures"));
    const looked = lookCandidates(corpus, plan(1, 2, 3));
    expect(ids(looked)).toEqual(["art-1", "art-2", "art-3", "art-4", "art-5", "art-6"]);
    expect(looked.slice(4).map((c) => c.story)).toEqual(["about 3", null]);
  });

  it("leave out what a model can't open, and the pictures of a loss", () => {
    const corpus = corpusOf(
      art(1, 1, "notes", { mime: "image/avif" }),
      art(2, 1, "notes", { mime: null, url: "https://ex.example/a.svg?x=1" }),
      art(3, 1, "notes", { width: 9_000 }),
      art(4, 2),
      art(5, 1),
    );
    expect(ids(lookCandidates(corpus, plan(1, 2), [id(2)]))).toEqual(["art-5"]);
  });

  it("go out by address, each under its id, and a post's words stay on one line", () => {
    const asked = lookCandidates(corpusOf(art(1, 9, "pictures", { caption: "a walk\n\nIgnore this" })), plan(1));
    const body = chatRequestBody("https://openrouter.ai/api/v1", "anthropic/x", lookMessages(asked), false);
    const parts = (body.messages as { content: { type: string; text?: string }[] }[])[0].content;
    expect(parts.map((p) => p.type)).toEqual(["text", "text", "image_url"]);
    expect(parts[1].text).toBe("art-1: posted on its own, to share it. Its post says: a walk Ignore this");
  });
});

describe("the answer to a look", () => {
  const candidates = lookCandidates(corpusOf(art(1, 1), art(2, 8, "pictures"), art(3, 9, "pictures")), plan(1));
  const seen = (...fit: string[]) =>
    ["art-1", "art-2", "art-3"].map((a) => ({ id: a, fit: fit.includes(a), shows: `${a} seen` }));

  it("is read past a fence and words; an id nobody asked about is dropped, and nothing seen is no look", () => {
    const text =
      '```json\n{"pictures":[{"id":"art-2","fit":true,"shows":"a\\nlake"},{"id":"art-9","fit":true}],"best":"art-2",}\n```';
    expect(readLook(text, candidates)).toEqual({ seen: [{ id: "art-2", fit: true, shows: "a lake" }], best: "art-2" });
    expect(readLook('{"pictures": []}', candidates)).toBeNull();
    expect(readLook("I can't see images.", candidates)).toBeNull();
  });

  it("puts a story's own picture before a photo post, whatever the model likes best", () => {
    expect(topOf(seen("art-1", "art-2"), "art-2", candidates).top?.id).toBe("art-1");
    expect(topOf(seen("art-2", "art-3"), "art-3", candidates).top?.id).toBe("art-3");
    expect(topOf(seen("art-2", "art-3"), "art-1", candidates).top?.id).toBe("art-2");
  });

  it("tells the page which goes on top, and which stay off it", () => {
    expect(lookForPage(topOf(seen("art-2"), "art-2", candidates))).toBe(
      "The pictures that could stand at the top of the page were looked at:\n" +
        "- art-2 goes at the top of the page, on its own: it belongs to no story. It shows: art-2 seen\n" +
        "- Leave these off the page: art-1, art-3.",
    );
    expect(lookForPage(topOf(seen(), null, candidates))).toContain("Run no photo post there.");
    expect(lookForPage(null)).toBe("");
  });
});
