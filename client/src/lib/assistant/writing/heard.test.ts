/** What a conversation holds for a draft to be held to: what was said, what was read as it reads, and what they published before apart. */
import { expect, it } from "vitest";
import { heardIn } from "./heard";

it("has what was read in its own words, not as it was sent", () => {
  const { read, said, mine } = heardIn([
    { role: "user", text: "what did she say?" },
    {
      role: "tool",
      callId: "a",
      name: "read_post",
      output: {
        post: { text: 'He said:\n"Privacy" https://a.test/x', kind: 1 },
        others: [{ words: "seven\npeople" }],
        how_the_person_writes: ["ran 12 km"],
      },
    },
    { role: "tool", callId: "b", name: "draft_post", output: { status: "drafted", id: "post-9" } },
  ]);
  expect(said).toBe("what did she say?");
  expect(read.split("\n")).toEqual(["He said:", '"Privacy" https://a.test/x', "1", "seven", "people"]);
  expect(mine).toEqual(["ran 12 km"]);
});
