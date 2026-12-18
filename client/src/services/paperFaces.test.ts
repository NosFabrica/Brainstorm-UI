// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { nip19 } from "nostr-tools";
import { findPaperFaces, type FaceSources } from "./paperFaces";

const hex = (digit: string) => digit.repeat(64);
const ADA = hex("a");
const BOB = hex("b");
const CAL = hex("c");
const cite = (id: string) => `https://brainstorm.world/e/${nip19.neventEncode({ id })}`;
const person = (pubkey: string) => `https://brainstorm.world/p/${nip19.npubEncode(pubkey)}`;

const paper = `<!doctype html><html><head><title>The Lisbon Morning</title></head><body><div class="sheet">
<section class="fold"><div class="story">
  <p>Ada said <q>it held</q> <a href="${cite(hex("1"))}">Source</a></p>
  <p><a href="${person(BOB)}">Bob</a> answered <q>we will see</q></p>
  <p>Cal: <q>agreed</q> <a href="${cite(hex("2"))}">Source</a></p>
  <p>Unknown: <q>who wrote this</q> <a href="${cite(hex("3"))}">Source</a></p>
</div></section></div></body></html>`;

function sources(over: Partial<FaceSources> = {}): FaceSources {
  return {
    events: async (ids) =>
      [
        { id: hex("1"), pubkey: ADA },
        { id: hex("2"), pubkey: CAL },
      ].filter((e) => ids.includes(e.id)),
    profiles: async () =>
      new Map([
        [ADA, { display_name: "Ada", picture: "https://pics.example/ada.jpg" }],
        [BOB, { name: "bob", picture: "https://pics.example/bob.png" }],
        [CAL, { name: "Cal" }],
      ]),
    standing: async () => new Map(),
    address: (picture) => `https://thumbs.example/${encodeURIComponent(picture)}`,
    shows: async () => true,
    ...over,
  };
}

describe("findPaperFaces", () => {
  it("finds who wrote the notes a paper quotes, and the name and picture of each person with both", async () => {
    const asked = { events: [] as string[], profiles: [] as string[] };
    const faces = await findPaperFaces(
      paper,
      sources({
        events: async (ids) => {
          asked.events = ids;
          return [
            { id: hex("1"), pubkey: ADA },
            { id: hex("2"), pubkey: CAL },
          ];
        },
        profiles: async (pubkeys) => {
          asked.profiles = pubkeys;
          return sources().profiles(pubkeys);
        },
      }),
    );
    expect(asked.events).toEqual([hex("1"), hex("2"), hex("3")]);
    expect(asked.profiles.sort()).toEqual([ADA, BOB, CAL]);
    expect(faces.authors).toEqual({ [hex("1")]: ADA, [hex("2")]: CAL });
    // The picture is the address the frame will ask for, and Cal has none.
    expect(faces.people).toEqual({
      [ADA]: { name: "Ada", picture: "https://thumbs.example/https%3A%2F%2Fpics.example%2Fada.jpg" },
      [BOB]: { name: "bob", picture: "https://thumbs.example/https%3A%2F%2Fpics.example%2Fbob.png" },
    });
  });

  it("brings what is known of each person: their own words, and how they stand with the reader", async () => {
    const asked: string[][] = [];
    const faces = await findPaperFaces(
      paper,
      sources({
        profiles: async () =>
          new Map([
            [ADA, { display_name: "Ada", picture: "https://pics.example/ada.jpg", about: " Runs relays. " }],
            [BOB, { name: "bob", picture: "https://pics.example/bob.png", about: "   " }],
          ]),
        standing: async (pubkeys) => {
          asked.push(pubkeys);
          return new Map([[ADA, ["You follow them", "Verified"]]]);
        },
        address: (picture) => picture,
      }),
    );
    // Asked once, for everyone the paper quotes.
    expect(asked).toHaveLength(1);
    expect(asked[0].sort()).toEqual([ADA, BOB, CAL]);
    expect(faces.people).toEqual({
      [ADA]: {
        name: "Ada",
        picture: "https://pics.example/ada.jpg",
        about: "Runs relays.",
        standing: ["You follow them", "Verified"],
      },
      // Nothing said of Bob, by him or by the reader's network: nothing is made up.
      [BOB]: { name: "bob", picture: "https://pics.example/bob.png" },
    });
  });

  it("still shows the faces when how they stand could not be asked", async () => {
    const faces = await findPaperFaces(
      paper,
      sources({
        standing: async () => {
          throw new Error("offline");
        },
      }),
    );
    expect(Object.keys(faces.people).sort()).toEqual([ADA, BOB]);
    expect(faces.people[ADA].standing).toBeUndefined();
  });

  it("keeps only pictures that load, and falls back to the person's own address when the smaller copy does not", async () => {
    const shows = vi.fn(async (src: string) => src === "https://pics.example/ada.jpg");
    const faces = await findPaperFaces(paper, sources({ shows }));
    expect(faces.people).toEqual({ [ADA]: { name: "Ada", picture: "https://pics.example/ada.jpg" } });
  });

  it("never offers the frame an address it would refuse: only https", async () => {
    const faces = await findPaperFaces(
      paper,
      sources({
        address: (picture) => picture.replace("https://", "http://localhost:8080/"),
        profiles: async () =>
          new Map([
            [ADA, { name: "Ada", picture: "https://pics.example/ada.jpg" }],
            [BOB, { name: "Bob", picture: "http://pics.example/bob.png" }],
          ]),
      }),
    );
    expect(faces.people).toEqual({ [ADA]: { name: "Ada", picture: "https://pics.example/ada.jpg" } });
  });

  it("writes each face down as it is found, so a paper that cannot wait has the ones there are", async () => {
    let slow!: (ok: boolean) => void;
    const soFar = { authors: {}, people: {} };
    const all = findPaperFaces(
      paper,
      sources({
        address: (picture) => picture,
        shows: (src) => (src.includes("bob") ? new Promise((resolve) => (slow = resolve)) : Promise.resolve(true)),
      }),
      soFar,
    );
    await vi.waitFor(() => expect(slow).toBeDefined());
    expect(soFar).toEqual({
      authors: { [hex("1")]: ADA, [hex("2")]: CAL },
      people: { [ADA]: { name: "Ada", picture: "https://pics.example/ada.jpg" } },
    });
    slow(true);
    expect(Object.keys((await all).people).sort()).toEqual([ADA, BOB]);
  });

  it("asks nobody about a paper that quotes no one", async () => {
    const events = vi.fn(async () => []);
    const profiles = vi.fn(async () => new Map());
    const faces = await findPaperFaces("<html><body><p>Quiet day.</p></body></html>", sources({ events, profiles }));
    expect(faces).toEqual({ authors: {}, people: {} });
    expect(events).not.toHaveBeenCalled();
    expect(profiles).not.toHaveBeenCalled();
  });

  it("gives what it has when a source fails: a paper without faces is still the paper", async () => {
    const down = async () => {
      throw new Error("relay down");
    };
    expect(await findPaperFaces(paper, sources({ events: down }))).toEqual({
      authors: {},
      people: { [BOB]: { name: "bob", picture: "https://thumbs.example/https%3A%2F%2Fpics.example%2Fbob.png" } },
    });
    expect(await findPaperFaces(paper, sources({ profiles: down }))).toEqual({
      authors: { [hex("1")]: ADA, [hex("2")]: CAL },
      people: {},
    });
  });
});
