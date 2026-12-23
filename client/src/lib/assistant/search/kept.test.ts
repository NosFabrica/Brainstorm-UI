/** "Anything new in my saved searches?": what the chat reads of the searches on the person's dashboard. */
import { describe, expect, it } from "vitest";
import type { NostrEvent } from "nostr-tools";
import { assistantTurn, type Model, type ModelRequest } from "@/lib/assistant";
import type { KeptRead } from "./kept";

const post = (content: string): NostrEvent => ({
  id: "1".repeat(64),
  pubkey: "a".repeat(64),
  kind: 1,
  created_at: 1_766_000_000,
  content,
  tags: [],
  sig: "",
});

async function told(kept?: () => Promise<KeptRead>) {
  const asked: ModelRequest[] = [];
  const model: Model = async (request) => {
    asked.push(structuredClone(request));
    return asked.length === 1
      ? { text: null, toolCalls: [{ id: "c1", name: "my_searches", input: {} }] }
      : { text: "Here you go.", toolCalls: [] };
  };
  await assistantTurn([], "anything new in my saved searches?", {
    model,
    lists: [],
    tail: () => "t1",
    search: { run: async () => ({ found: [], more: false }), ...(kept && { kept }) },
  });
  const answer = asked[1]?.messages.find((m) => m.role === "tool") as { output?: unknown } | undefined;
  return { tools: asked[0].tools.map((t) => t.name), output: answer?.output as Record<string, unknown> };
}

describe("my_searches", () => {
  it("says of each what it looks for, how many are new, counted here, and how the newest start", async () => {
    const { output } = await told(async () => ({
      locked: false,
      searches: [
        {
          query: "honey",
          tab: "shop",
          fresh: 20,
          newest: [{ event: post(`Wildflower honey ${"x".repeat(200)}`), author: "Ana" }],
        },
        { query: "trams", tab: "all", fresh: null, newest: [] },
      ],
    }));
    const [honey, trams] = output.searches as Record<string, unknown>[];
    expect(honey).toMatchObject({ query: "honey", tab: "shop", new: "20 or more" });
    expect((honey.newest as { author: string; starts: string }[])[0]).toMatchObject({ author: "Ana" });
    expect((honey.newest as { starts: string }[])[0].starts.length).toBeLessThan(130);
    expect(trams).toMatchObject({ unread: "Search didn't answer for this one." });
  });

  it("says there are none, or that they are locked, rather than nothing new", async () => {
    expect((await told(async () => ({ locked: false, searches: [] }))).output.status).toBe("none");
    expect((await told(async () => ({ locked: true, searches: [] }))).output.status).toBe("locked");
  });

  it("isn't offered where searches can't be saved", async () => {
    expect((await told()).tools).not.toContain("my_searches");
    expect((await told(async () => ({ locked: false, searches: [] }))).tools).toContain("my_searches");
  });
});
