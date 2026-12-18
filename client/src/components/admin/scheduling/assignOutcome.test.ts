import { describe, expect, it } from "vitest";
import { assignOutcome } from "./assignOutcome";

const HELD = "b".repeat(64);

describe("assignOutcome", () => {
  it("says nothing more when everyone asked for was assigned", () => {
    expect(assignOutcome(2, 2, [], "Daily")).toEqual({
      title: "Assigned 2 users to Daily",
      description: undefined,
      incomplete: false,
    });
  });

  it("names how many were skipped and that a retry will take them", () => {
    const out = assignOutcome(3, 2, [HELD], "Daily");

    expect(out.title).toBe("Assigned 2 users to Daily");
    expect(out.description).toBe("1 user is being updated right now and was skipped. Assign again to retry.");
    expect(out.incomplete).toBe(true);
  });

  it("accounts for a pubkey the server does not know, which no retry will fix", () => {
    const out = assignOutcome(2, 1, [], "Daily");

    expect(out.description).toBe("1 user could not be found on Brainstorm and was left out.");
    expect(out.incomplete).toBe(false);
  });

  it("reports both when some were skipped and some unknown", () => {
    const out = assignOutcome(5, 1, [HELD, "c".repeat(64)], "Daily");

    expect(out.description).toBe(
      "2 users are being updated right now and were skipped. Assign again to retry. 2 users could not be found on Brainstorm and were left out.",
    );
  });
});
