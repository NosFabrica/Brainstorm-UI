/** The acts a conversation holds, as one a turn proposed takes the place of another (docs/adr/0017). */
import { describe, expect, it } from "vitest";
import { afterRun, held, withSettled } from "@/lib/assistant/actions/act";
import { withActs } from "./entries";

const [ANA, BO] = ["a", "b"].map((c) => c.repeat(64));
const act = held({ id: "x", does: "mute", people: [ANA, BO].map((pubkey) => ({ pubkey, name: pubkey[0] })), posts: [] }, "waiting"); // prettier-ignore

describe("an act that replaces another", () => {
  it("isn't asked for twice of whom the card before it was done for", () => {
    const next = held({ ...act, id: "y", replaces: "x" }, "waiting");
    const press = afterRun(act, { done: [ANA], left: [BO], made: [], error: "No relay took it" });
    // Still being signed as its replacement comes: it stays, and then leaves the new one what is left.
    const both = withActs([next], "x")([act]);
    expect(both.map((a) => a.id)).toEqual(["x", "y"]);
    expect(withSettled(press)(both)[1].people.map((p) => p.pubkey)).toEqual([BO]);
    expect(withActs([next])([press])[1].people.map((p) => p.pubkey)).toEqual([BO]);
    expect(withSettled(afterRun(act, { done: [ANA, BO], left: [], made: [] }))(both)[1].state).toBe("failed");
    // Not signed after all, or never pressed: the new one alone.
    expect(withSettled(act)(both)).toEqual([next]);
    expect(withActs([next])([act])).toEqual([next]);
  });
});
