import { beforeEach, describe, expect, it, vi } from "vitest";
import { logoOf, namesOf, readThings, searchThings } from "./wikidata";

const fetchMock = vi.fn();
vi.stubGlobal("fetch", fetchMock);
const answers = (body: unknown) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
const claim = (value: unknown, over = {}) => ({ rank: "normal", mainsnak: { datavalue: { value } }, ...over });
beforeEach(() => void fetchMock.mockReset());

describe("Wikidata", () => {
  it("is asked through our own origin, in words, and gives what each thing of that name is", async () => {
    answers({
      search: [{ id: "Q1", label: "The Tram", description: "Portuguese newspaper" }, { id: "Q2", label: "Tram" }, {}],
    });
    expect(await searchThings("the tram & co")).toEqual([
      { id: "Q1", description: "Portuguese newspaper" },
      { id: "Q2", description: null },
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe("/wikidata/search?q=the%20tram%20%26%20co");
  });

  it("reads what a thing's record holds now: the preferred of a fact, and nothing withdrawn or over", async () => {
    answers({
      entities: {
        Q1: {
          id: "Q1",
          labels: { en: { value: "The Tram" } },
          descriptions: { en: { value: "Portuguese newspaper" } },
          aliases: { en: [{ value: "Tram" }, { value: "O Elétrico" }] },
          claims: {
            P856: [
              claim("https://old.example", { qualifiers: { P582: [{}] } }),
              claim("https://tram.example"),
              claim("https://gone.example", { rank: "deprecated" }),
            ],
            P17: [claim({ id: "Q45" }), claim({ id: "Q29" }, { rank: "preferred" })],
            P407: [{ rank: "normal", mainsnak: { snaktype: "somevalue" } }],
          },
        },
        Q9: { id: "Q9", missing: "" },
      },
    });
    const [thing, ...others] = (await readThings(["Q1", "Q9"]))!;
    expect(others).toEqual([]);
    expect(thing).toMatchObject({ id: "Q1", name: "The Tram", description: "Portuguese newspaper" });
    expect(thing.aliases).toEqual(["Tram", "O Elétrico"]);
    expect([thing.facts("P856"), thing.facts("P17"), thing.facts("P407"), thing.facts("P1")]).toEqual([
      ["https://tram.example"],
      ["Q29"],
      [],
      [],
    ]);
    expect(fetchMock.mock.calls[0][0]).toBe("/wikidata/things?ids=Q1%7CQ9");
  });

  it("says where a place is, and nothing for a thing that is nowhere", async () => {
    const at = { mainsnak: { datavalue: { value: { latitude: 38.7527, longitude: -9.1847 } } } };
    answers({ entities: { Q1: { claims: { P625: [at] } }, Q9: { claims: {} } } });
    expect((await readThings(["Q1", "Q9"]))!.map((t) => t.spot)).toEqual([{ lat: 38.7527, lon: -9.1847 }, null]);
  });

  it("says what things are called, by their ids, asking for each once", async () => {
    answers({ entities: { Q45: { labels: { en: { value: "Portugal" } } } } });
    expect(await namesOf(["Q45", "Q45"])).toEqual(new Map([["Q45", "Portugal"]]));
    expect(fetchMock.mock.calls[0][0]).toBe("/wikidata/names?ids=Q45");
    expect(await namesOf([])).toEqual(new Map());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives a logo that fits a square, and none for a wide one or one it can't measure", async () => {
    const sized = (width: number, height: number) =>
      answers({ query: { pages: [{ imageinfo: [{ width, height }] }] } });
    sized(400, 400);
    expect(await logoOf("The Tram (2018).svg")).toBe(
      "https://commons.wikimedia.org/wiki/Special:FilePath/The%20Tram%20(2018).svg?width=400",
    );
    expect(fetchMock.mock.calls[0][0]).toBe("/wikidata/picture?file=The%20Tram%20(2018).svg");
    sized(295, 97);
    expect(await logoOf("The Tram.svg")).toBeNull();
    answers({ query: { pages: [{}] } });
    expect(await logoOf("The Tram.svg")).toBeNull();
  });

  it("says no answer apart from nothing of that name", async () => {
    answers({ search: [] });
    expect(await searchThings("nothing")).toEqual([]);
    fetchMock.mockResolvedValue(new Response("", { status: 429 }));
    expect(await searchThings("tram")).toBeNull();
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await readThings(["Q1"])).toBeNull();
  });
});
