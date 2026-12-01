import { describe, expect, it } from "vitest";
import { addTurn, type AddDeps, type Model, type ModelReply, type ModelRequest } from "./addAgent";
import { definitionOf, type HeaderEvent } from "./conceptResolution";

const CURATOR = "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450";
const COMMUNITY = `39998:${CURATOR}:github-accounts`;

const community: HeaderEvent = {
  id: "c".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "github-accounts"],
    ["names", "GitHub account", "GitHub accounts"],
    ["required", "github-username"],
    ["b", COMMUNITY, "pointer"],
  ],
};

/** The definition the reader's app draws GitHub accounts with: a copy that also declares a description. */
const HOUSE = "3".repeat(64);
const house = definitionOf({
  ...community,
  id: HOUSE,
  pubkey: HOUSE,
  tags: [...community.tags.slice(0, 3), ["optional", "description"], ["b", COMMUNITY, "pointer"]],
});

type Listed = { id: string; tags: string[][] };

/** A model that says what it's told to, one reply per call, and keeps what it was asked. */
function scripted(...replies: ModelReply[]): Model & { asked: ModelRequest[] } {
  const asked: ModelRequest[] = [];
  const model = async (request: ModelRequest) => {
    asked.push(structuredClone(request));
    const reply = replies[asked.length - 1];
    if (!reply) throw new Error("The script ran out of replies.");
    return reply;
  };
  return Object.assign(model, { asked });
}

const drafts = (values: Record<string, string>, id = "call-1"): ModelReply => ({
  text: null,
  toolCalls: [{ id, name: "draft_item", input: { values } }],
});
const says = (text: string): ModelReply => ({ text, toolCalls: [] });

const deps = (model: Model, over: Partial<AddDeps<Listed>> = {}): AddDeps<Listed> => ({
  model,
  opened: community,
  governing: house,
  items: async () => [],
  tail: () => "a1b2c3d4",
  ...over,
});

describe("addTurn", () => {
  it("turns what someone says into a drafted item for the list, and publishes nothing", async () => {
    const model = scripted(
      drafts({ "github-username": "octocat", description: "GitHub's mascot" }),
      says("Here's octocat, ready for you to look over."),
    );
    const turn = await addTurn([], "add octocat, GitHub's mascot", deps(model));

    expect(turn.reply).toBe("Here's octocat, ready for you to look over.");
    expect(turn.outcome).toMatchObject({
      kind: "draft",
      draft: {
        filedUnder: COMMUNITY,
        item: {
          kind: 39999,
          tags: [
            ["d", "octocat-a1b2c3d4"],
            ["z", COMMUNITY],
            ["github-username", "octocat"],
            ["description", "GitHub's mascot"],
            ["alt", "GitHub account: octocat"],
          ],
        },
      },
    });
    // The model was told what the list records, and given one thing it can do: draft.
    expect(model.asked[0].system).toContain("github-username");
    expect(model.asked[0].system).toContain(COMMUNITY);
    expect(model.asked[0].tools.map((t) => t.name)).toEqual(["draft_item"]);
    // What it drafted came back to it before it answered.
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      callId: "call-1",
      output: { status: "drafted" },
    });
    // The conversation so far is handed back, to carry into the next turn.
    expect(turn.messages.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
  });

  it("drafts nothing for a thing already on the list: it hands back the items that are there", async () => {
    const there: Listed = {
      id: "there",
      tags: [
        ["z", COMMUNITY],
        ["github-username", "Octocat"],
      ],
    };
    const model = scripted(drafts({ "github-username": "octocat" }), says("octocat is already on the list."));
    const turn = await addTurn([], "add octocat", deps(model, { items: async () => [there] }));

    expect(turn.outcome).toEqual({ kind: "listed", items: [there] });
    expect(model.asked[1].messages.at(-1)).toMatchObject({ role: "tool", output: { status: "already-listed" } });
  });

  it("drafts nothing for a thing the list can say doesn't exist", async () => {
    const model = scripted(drafts({ "github-username": "no-such-handle" }), says("There's no such account."));
    const verify = async () => ({ ok: false as const, why: "GitHub has no account named no-such-handle." });
    const turn = await addTurn([], "add no-such-handle", deps(model, { verify }));

    expect(turn.outcome).toEqual({ kind: "not-found", why: "GitHub has no account named no-such-handle." });
    expect(model.asked[1].messages.at(-1)).toMatchObject({ role: "tool", output: { status: "not-found" } });
  });

  it("doesn't ask whether a thing exists before the draft holds what the list requires", async () => {
    let asked = 0;
    const verify = async () => (asked++, { ok: true as const });
    const model = scripted(drafts({ description: "Someone on GitHub" }), says("Which account do you mean?"));
    const turn = await addTurn([], "add that GitHub person", deps(model, { verify }));

    expect(asked).toBe(0);
    expect(turn.outcome).toBeNull();
    expect(turn.reply).toBe("Which account do you mean?");
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: {
        status: "problems",
        problems: [{ field: "github-username", message: 'GitHub accounts require "github-username".', blocking: true }],
      },
    });
  });

  it("reads a value the way the list does before it looks for the thing or drafts it", async () => {
    const there: Listed = {
      id: "there",
      tags: [
        ["z", COMMUNITY],
        ["github-username", "octocat"],
      ],
    };
    const tidy = (values: Record<string, string>) => ({
      ...values,
      "github-username": values["github-username"].replace(/^@/, ""),
    });
    const listed = scripted(drafts({ "github-username": "@octocat" }), says("Already there."));
    expect((await addTurn([], "add @octocat", deps(listed, { tidy, items: async () => [there] }))).outcome).toEqual({
      kind: "listed",
      items: [there],
    });

    const fresh = scripted(drafts({ "github-username": "@torvalds" }), says("Drafted."));
    const turn = await addTurn([], "add @torvalds", deps(fresh, { tidy }));
    expect(turn.outcome).toMatchObject({ kind: "draft", values: { "github-username": "torvalds" } });
  });

  it("fills in what the list can find out for itself, where the draft says nothing and the list has the field", async () => {
    const verify = async () => ({
      ok: true as const,
      suggests: { description: "The Octocat", website: "https://github.blog" },
    });
    const model = scripted(drafts({ "github-username": "octocat" }), says("Drafted."));
    const turn = await addTurn([], "add octocat", deps(model, { verify }));

    // `description` is a field of the list; `website` isn't, so it's left out rather than made up.
    expect(turn.outcome).toMatchObject({
      kind: "draft",
      values: { "github-username": "octocat", description: "The Octocat" },
    });
    expect(turn.outcome?.kind === "draft" && turn.outcome.draft.item.tags).toContainEqual([
      "description",
      "The Octocat",
    ]);
    expect(turn.outcome?.kind === "draft" && turn.outcome.draft.item.tags.some((t) => t[0] === "website")).toBe(false);
    // The model is told what was filled in, so it can say so.
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      output: { status: "drafted", filled: { description: "The Octocat" } },
    });
  });

  it("keeps what the person said over what the list found out", async () => {
    const verify = async () => ({ ok: true as const, suggests: { description: "The Octocat" } });
    const model = scripted(drafts({ "github-username": "octocat", description: "GitHub's mascot" }), says("Drafted."));
    const turn = await addTurn([], "add octocat, GitHub's mascot", deps(model, { verify }));
    expect(turn.outcome).toMatchObject({ kind: "draft", values: { description: "GitHub's mascot" } });
  });

  it("lets a later draft in the same turn stand in for an earlier one", async () => {
    const model = scripted(
      drafts({ description: "GitHub's mascot" }),
      drafts({ "github-username": "octocat", description: "GitHub's mascot" }, "call-2"),
      says("Drafted octocat."),
    );
    const turn = await addTurn([], "add GitHub's mascot, octocat", deps(model));
    expect(turn.outcome).toMatchObject({ kind: "draft", values: { "github-username": "octocat" } });
  });

  it("tells a model that reaches for anything but drafting that there is nothing else", async () => {
    const model = scripted(
      {
        text: null,
        toolCalls: [{ id: "call-1", name: "publish_item", input: { values: { "github-username": "octocat" } } }],
      },
      says("I can only draft it for you."),
    );
    const turn = await addTurn([], "add octocat and publish it", deps(model));

    expect(turn.outcome).toBeNull();
    expect(model.asked[1].messages.at(-1)).toMatchObject({
      role: "tool",
      name: "publish_item",
      output: { status: "error" },
    });
  });

  it("says what happened in its own words when the model ends a turn without any", async () => {
    const model = scripted(drafts({ "github-username": "octocat" }), { text: null, toolCalls: [] });
    const turn = await addTurn([], "add octocat", deps(model));
    expect(turn.reply).toBe("I've drafted octocat. It's yours to look over.");
  });

  it("stops a model that never answers, and says so", async () => {
    const loops = Array.from({ length: 20 }, (_, i) => drafts({ description: "No handle" }, `call-${i}`));
    const model = scripted(...loops);
    const turn = await addTurn([], "add something", deps(model));

    expect(model.asked).toHaveLength(6);
    expect(turn.outcome).toBeNull();
    expect(turn.reply).toBe("I couldn't get that drafted. Try saying what to add another way.");
  });

  it("carries the conversation into the next turn", async () => {
    const model = scripted(says("Which account do you mean?"), drafts({ "github-username": "octocat" }), says("Done."));
    const first = await addTurn([], "add that GitHub person", deps(model));
    const second = await addTurn(first.messages, "octocat", deps(model));

    expect(model.asked[1].messages.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(second.outcome).toMatchObject({ kind: "draft" });
  });
});
