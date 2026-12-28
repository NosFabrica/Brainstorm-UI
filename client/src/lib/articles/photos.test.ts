/** An article's photos: where they are in its story, how they are cut and sized, and what is published of them. */
import { describe, expect, it } from "vitest";
import { hasWords, newArticle, wordCount } from "./article";
import { cutTo, fitWithin, photosIn, sizesOf, withoutNewPhotos } from "./photos";
import { unwrapped, wordsOf, wrapped } from "./sync";
import { articleTemplate, draftOf } from "./template";

const tram = "https://photos.test/aa.jpg";
const depot = "https://photos.test/bb.jpg";
const file = (url: string, dim: string) => ["imeta", `url ${url}`, "m image/jpeg", `dim ${dim}`, "x aa"];
const draft = {
  ...newArticle("k3x9"),
  title: "Night trams",
  body: `One.\n\n![The 28 at \\[Graça\\]](${tram} "The last one, \\"late\\"")\n\nTwo.`,
  cover: { url: depot, alt: "The depot at night" },
  photos: [file(tram, "2048x1365"), file(depot, "1600x900"), file("https://photos.test/gone.jpg", "10x10")],
};
const named = (tags: string[][], name: string) => tags.filter((t) => t[0] === name);
const publish = (d: typeof draft) => articleTemplate(d, { now: 1_766_400_000, hint: () => undefined }).tags;

describe("the photos in a story", () => {
  it("are found with what they show and the line under them", () => {
    expect(photosIn(draft.body)).toEqual([{ url: tram, alt: "The 28 at [Graça]", caption: 'The last one, "late"' }]);
    expect(photosIn(`![](${tram}) and [a link](${depot})`)).toEqual([{ url: tram, alt: "", caption: "" }]);
  });
  it("aren't words", () => {
    expect(wordCount(draft.body)).toBe(2);
  });
  it("can't be added by a suggestion, only kept", () => {
    const said = `New.\n\n![x](https://elsewhere.test/a.jpg)\n\n![The tram](${tram})`;
    expect(withoutNewPhotos(said, draft.body)).toBe(`New.\n\n![The tram](${tram})`);
    expect(withoutNewPhotos(said, "")).toBe("New.");
  });
});

it("an article with only a cover is one begun", () => {
  expect(hasWords({ ...newArticle("a"), cover: { url: depot, alt: "" } })).toBe(true);
  expect(hasWords(newArticle("a"))).toBe(false);
});

describe("what is published", () => {
  it("has its cover, and of each photo its size and what it shows (NIP-92)", () => {
    const tags = publish(draft);
    expect(named(tags, "image")).toEqual([["image", depot]]);
    expect(named(tags, "imeta")).toEqual([
      [...file(tram, "2048x1365"), "alt The 28 at [Graça]"],
      [...file(depot, "1600x900"), "alt The depot at night"],
    ]);
  });
  it("comes back the same to be changed, and its cover can be taken off", () => {
    const again = draftOf({ content: draft.body, created_at: 1, tags: publish(draft) }, "x");
    expect(again.cover).toEqual(draft.cover);
    expect(again.photos).toEqual(draft.photos.slice(0, 2));
    expect(named(publish({ ...draft, ...again } as never), "imeta")).toEqual(named(publish(draft), "imeta"));
    expect(named(publish({ ...draft, ...again, cover: undefined } as never), "image")).toEqual([]);
  });
  it("keeps what another app said a photo shows, where its story doesn't", () => {
    const tags = [
      ["title", "T"],
      ["imeta", `url ${tram}`, "alt A tram"],
    ];
    const again = draftOf({ content: `![](${tram})`, created_at: 1, tags }, "x");
    expect(named(publish({ ...draft, ...again } as never), "imeta")).toEqual([["imeta", `url ${tram}`, "alt A tram"]]);
  });
});

describe("synced to another device", () => {
  it("has its photos with it", () => {
    const there = unwrapped(wrapped("me", draft), draft.id)!;
    expect(there).toMatchObject({ cover: draft.cover, body: draft.body, photos: draft.photos.slice(0, 2) });
    expect(there.published).toBeUndefined();
  });
  it("is another version once its cover changes, and one with none is known as it was before photos were", () => {
    expect(wordsOf({ ...draft, cover: undefined })).not.toBe(wordsOf(draft));
    const plain = { ...newArticle("a"), title: "T" };
    expect(wordsOf({ ...plain, photos: [] })).toBe(wordsOf(plain));
  });
});

it("a cover set over one from before covers were a draft's own takes its place", () => {
  const before = { d: "trams", at: 1, tags: [["image", "https://a.example/old.jpg"]] };
  expect(named(publish({ ...draft, published: before } as never), "image")).toEqual([["image", depot]]);
  expect(named(publish({ ...draft, cover: undefined, published: before } as never), "image")).toEqual(before.tags);
});

describe("a photo's size and shape", () => {
  it("is made to fit, and never made larger", () => {
    expect(fitWithin({ w: 4032, h: 3024 }, 2048)).toEqual({ w: 2048, h: 1536 });
    expect(fitWithin({ w: 3024, h: 4032 }, 2048)).toEqual({ w: 1536, h: 2048 });
    expect(fitWithin({ w: 640, h: 480 }, 2048)).toEqual({ w: 640, h: 480 });
  });
  it("is cut for a cover from the part chosen, across or down", () => {
    expect(cutTo({ w: 1600, h: 1600 }, "normal", 0)).toEqual({ x: 0, y: 0, w: 1600, h: 900 });
    expect(cutTo({ w: 1600, h: 1600 }, "normal", 1)).toEqual({ x: 0, y: 700, w: 1600, h: 900 });
    expect(cutTo({ w: 4000, h: 1000 }, "wide", 0.5)).toEqual({ x: 750, y: 0, w: 2500, h: 1000 });
  });
  it("is read from what was published", () => {
    expect(sizesOf(draft.photos).get(tram)).toEqual({ w: 2048, h: 1365 });
    expect(sizesOf([["imeta", `url ${tram}`, "dim big"]]).size).toBe(0);
  });
});
