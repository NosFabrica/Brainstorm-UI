import { describe, expect, it } from "vitest";
import type { HealthRead } from "@/lib/accountHealth";
import type { ModelReply, ModelRequest, TurnDeps } from "@/lib/assistant/types";
import { assistantTurn } from "@/lib/assistant/turn";
import { CHECK_ACCOUNT, health } from "./health";

const READ: HealthRead = {
  at: 1,
  checks: [
    {
      id: "relay:wss://a.test/",
      area: "found",
      level: "unknown",
      title: "a.test",
      detail: "It doesn't have your profile.",
      on: { list: "relays", url: "wss://a.test/" },
      untested: true,
    },
    { id: "profile", area: "found", level: "ok", title: "Your profile", detail: "Fine." },
  ],
};

async function turn(check: TurnDeps<never>["health"]) {
  const asked: ModelRequest[] = [];
  const replies: ModelReply[] = [{ text: null, toolCalls: [{ id: "c", name: CHECK_ACCOUNT, input: {} }] }];
  const made = await assistantTurn([], "is my account healthy?", {
    model: async (request) => {
      asked.push(request);
      return replies.shift() ?? { text: "", toolCalls: [] };
    },
    lists: [],
    health: check,
    tail: () => "t",
  });
  const said = made.messages.find((m) => m.role === "tool");
  return { made, asked, output: (said?.role === "tool" ? said.output : null) as Record<string, unknown> };
}

describe("check_account", () => {
  it("hands the model the app's verdict, and the card every check", async () => {
    const { made, output } = await turn(async () => READ);
    expect(output.verdict).toMatch(/not everything could be checked/);
    expect(output.sending).toMatch(/Test sending/);
    expect(output.fine).toEqual(["Your profile"]);
    expect(made.health).toBe(READ);
    // The model said nothing: the turn still ends on the verdict.
    expect(made.reply).toMatch(/not everything could be checked/);
  });

  it("offers what the app would put on a list with a problem, less what is on it or failed", async () => {
    const relay = (host: string, level: "ok" | "fix", list: "relays" | "dm-inbox-relays" = "relays") => ({
      ...READ.checks[0],
      id: `${list}:${host}`,
      level,
      untested: undefined,
      on: { list, url: `wss://${host}/` },
    });
    const { output } = await turn(async () => ({
      at: 1,
      checks: [relay("nos.lol", "fix"), relay("relay.ditto.pub", "ok"), relay("x.test", "fix", "dm-inbox-relays")],
    }));
    expect(output.suggested).toEqual({
      relays: ["wss://relay.primal.net/"],
      "dm-inbox-relays": ["wss://relay.ditto.pub/"],
    });
    expect((await turn(async () => READ)).output).not.toHaveProperty("suggested");
  });

  it("says of one that is down to just remove it, and suggests nothing in its place", async () => {
    const down = { ...READ.checks[0], level: "fix" as const, untested: undefined, down: true, removable: true };
    const { output } = await turn(async () => ({ at: 1, checks: [down] }));
    expect(output.to_fix).toMatchObject([{ about: "a.test", just_remove: expect.any(String) }]);
    expect(output).not.toHaveProperty("suggested");
  });

  it("never lets a failed check pass for a healthy account", async () => {
    const { made, output } = await turn(async () => Promise.reject(new Error("offline")));
    expect(output).toMatchObject({ status: "error" });
    expect(made.health).toBeNull();
  });

  it("is kept for later turns as an earlier one, less what was fine", () => {
    const short = health.short![CHECK_ACCOUNT]({ status: "checked", verdict: "v", fine: ["a"], to_fix: [1] });
    expect(short).toEqual({ status: "checked", earlier: expect.any(String), verdict: "v", to_fix: [1] });
  });
});
