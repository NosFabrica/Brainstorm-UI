/** Other words for a post being written: where they go, and what is left of the rest once some are used. */
import { describe, expect, it } from "vitest";
import { offered, stillFor, takenOut, used, type PostOffer } from "@/lib/postOffers";

const at = (post: number, ...ways: string[]): PostOffer => ({ post, ways: ways.map((w) => [w]), people: [] });
const whole = (...ways: string[][]): PostOffer => ({ ways, people: [] });

describe("what is offered for a post", () => {
  it("is one offer a place: a second thought takes the first one's", () => {
    expect(offered([at(0, "A")], at(1, "B"))).toEqual([at(0, "A"), at(1, "B")]);
    expect(offered([at(0, "A"), at(1, "B")], at(0, "C"))).toEqual([at(1, "B"), at(0, "C")]);
  });

  it("is of all of it, or of its posts, and not both", () => {
    expect(offered([at(0, "A"), at(1, "B")], whole(["One", "Two"]))).toEqual([whole(["One", "Two"])]);
    expect(offered([whole(["One", "Two"])], at(1, "B"))).toEqual([at(1, "B")]);
  });

  it("goes in place of that post alone, or of them all", () => {
    expect(used(["One", "Two", "Three"], [at(1, "2"), at(2, "3")], at(1, "2"), 0)).toEqual({
      texts: ["One", "2", "Three"],
      offers: [at(2, "3")],
    });
    expect(used(["One", "Two"], [whole(["1", "2", "3"])], whole(["1", "2", "3"]), 0)).toEqual({
      texts: ["1", "2", "3"],
      offers: [],
    });
  });

  it("is of no use for what is published", () => {
    expect(stillFor([at(0, "A"), at(1, "B")], 1)).toEqual([at(1, "B")]);
    expect(stillFor([whole(["1", "2"])], 1)).toEqual([]);
    expect(stillFor([whole(["1", "2"])], 0)).toHaveLength(1);
  });

  it("leaves with its post, and follows the ones after it up", () => {
    expect(takenOut([at(0, "A"), at(1, "B"), at(2, "C")], 1)).toEqual([at(0, "A"), at(1, "C")]);
    expect(takenOut([whole(["1", "2"])], 1)).toEqual([]);
  });
});
