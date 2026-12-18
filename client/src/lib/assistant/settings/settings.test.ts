/**
 * The chat reading and changing the person's settings (lib/assistant `read_setting`,
 * `change_setting`): a change is weighed against the setting as it stands and handed back, never
 * made here, and one that is signed, saved on the server or decides who reaches them waits.
 */
import { describe, expect, it } from "vitest";
import { assistantTurn, type TurnDeps, type Model, type ModelReply, type ModelRequest } from "@/lib/assistant";
import type { SettingValue } from "@/lib/assistant/settings/catalog";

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
const says = (text: string): ModelReply => ({ text, toolCalls: [] });
const calls = (name: string, input: unknown, id = "call-1"): ModelReply => ({
  text: null,
  toolCalls: [{ id, name, input }],
});

const NOW: Record<string, SettingValue> = {
  theme: { kind: "choice", value: "light" },
  "dm-reach": { kind: "choice", value: "follows" },
  "dm-inbox-relays": { kind: "list", values: ["wss://auth.nostr1.com/", "wss://nos.lol/"] },
  muted: { kind: "list", values: [] },
};

const deps = (model: Model, over: Partial<TurnDeps<{ tags: string[][] }>> = {}): TurnDeps<{ tags: string[][] }> => ({
  model,
  lists: [],
  tail: () => "t1",
  settings: async (key) => NOW[key] ?? { kind: "choice", value: "off" },
  ...over,
});

/** What the model was told of its one call. */
const toolSaid = (turn: Awaited<ReturnType<typeof assistantTurn>>) =>
  turn.messages.find((m) => m.role === "tool")?.output as Record<string, unknown>;

describe("settings in the chat", () => {
  it("offers read_setting and change_setting, with every setting named, only where it may", async () => {
    const model = scripted(says("Hi."));
    await assistantTurn([], "hello", deps(model));
    const names = model.asked[0].tools.map((t) => t.name);
    expect(names).toEqual(["read_setting", "change_setting", "find_instructions", "read_instruction"]);
    expect(model.asked[0].tools[0].description).toContain("dm-inbox-relays");
    expect(model.asked[0].system).toContain("Say which, as change_setting tells you");

    const none = scripted(says("Hi."));
    await assistantTurn([], "hello", deps(none, { settings: undefined, pages: true }));
    expect(none.asked[0].tools.map((t) => t.name)).toEqual(["open_page", "find_instructions", "read_instruction"]);
    expect(none.asked[0].system).not.toContain("read_setting");
  });

  it("reads a setting as it stands", async () => {
    const model = scripted(calls("read_setting", { setting: "dm-reach" }), says("People you follow."));
    const turn = await assistantTurn([], "who can message me?", deps(model));
    expect(toolSaid(turn)).toMatchObject({ status: "read", value: "follows", means: "People I follow" });
    expect(turn.changes).toEqual([]);
  });

  it("hands back a device change as made, and one deciding who reaches them as waiting", async () => {
    const dark = scripted(calls("change_setting", { setting: "theme", value: "dark" }), says("Done."));
    const one = await assistantTurn([], "go dark", deps(dark));
    expect(one.changes).toEqual([{ id: "setting-t1", setting: "theme", type: "choice", from: "light", to: "dark" }]);
    expect(toolSaid(one)).toMatchObject({ status: "changed" });

    const reach = scripted(calls("change_setting", { setting: "dm-reach", value: "everyone" }), says("Confirm it."));
    const two = await assistantTurn([], "let anyone message me", deps(reach));
    expect(two.changes[0]).toMatchObject({ setting: "dm-reach", from: "follows", to: "everyone" });
    expect(toolSaid(two)).toMatchObject({ status: "waiting" });
  });

  it("refuses a value it doesn't have, and says when nothing would change", async () => {
    const wrong = scripted(calls("change_setting", { setting: "theme", value: "purple" }), says("Hm."));
    const one = await assistantTurn([], "purple", deps(wrong));
    expect(one.changes).toEqual([]);
    expect(toolSaid(one)).toMatchObject({ status: "problems" });

    const same = scripted(calls("change_setting", { setting: "theme", value: "light" }), says("It is."));
    const two = await assistantTurn([], "light", deps(same));
    expect(two.changes).toEqual([]);
    expect(toolSaid(two)).toMatchObject({ status: "unchanged" });
  });

  it("changes a list by what's added and taken off, weighed against what's on it", async () => {
    const model = scripted(
      calls("change_setting", { setting: "dm-inbox-relays", add: ["relay.damus.io"], remove: ["wss://nos.lol"] }),
      says("Confirm it."),
    );
    const turn = await assistantTurn([], "swap nos.lol for damus", deps(model));
    expect(turn.changes).toEqual([
      {
        id: "setting-t1",
        setting: "dm-inbox-relays",
        type: "list",
        add: ["wss://relay.damus.io/"],
        remove: ["wss://nos.lol/"],
        before: ["wss://auth.nostr1.com/", "wss://nos.lol/"],
        after: ["wss://auth.nostr1.com/", "wss://relay.damus.io/"],
      },
    ]);
    expect(toolSaid(turn)).toMatchObject({ status: "waiting" });
  });

  it("refuses a list past its most, and a thing that isn't one of its", async () => {
    const over = scripted(
      calls("change_setting", { setting: "dm-inbox-relays", add: ["wss://a.example.com", "wss://b.example.com"] }),
      says("Too many."),
    );
    const one = await assistantTurn([], "add two", deps(over));
    expect(one.changes).toEqual([]);
    expect(toolSaid(one).message).toContain("at most 3");

    const bad = scripted(calls("change_setting", { setting: "muted", add: ["bob"] }), says("Who?"));
    const two = await assistantTurn([], "mute bob", deps(bad));
    expect(two.changes).toEqual([]);
    expect(toolSaid(two)).toMatchObject({ status: "problems" });
  });

  it("mutes a person by npub, held as their key", async () => {
    const hex = "f".repeat(64);
    const { nip19 } = await import("nostr-tools");
    const model = scripted(calls("change_setting", { setting: "muted", add: [nip19.npubEncode(hex)] }), says("Ok."));
    const turn = await assistantTurn([], "mute them", deps(model));
    expect(turn.changes[0]).toMatchObject({ setting: "muted", add: [hex], remove: [], after: [hex] });
  });

  it("asked again in the turn, keeps the last change to a setting", async () => {
    let n = 0;
    const model = scripted(
      calls("change_setting", { setting: "theme", value: "dark" }),
      calls("change_setting", { setting: "theme", value: "system" }, "call-2"),
      says("Done."),
    );
    const turn = await assistantTurn([], "dark, no, system", deps(model, { tail: () => `t${++n}` }));
    expect(turn.changes).toHaveLength(1);
    expect(turn.changes[0]).toMatchObject({ to: "system" });
  });

  it("tells the model when a setting couldn't be read, and changes nothing", async () => {
    const model = scripted(calls("change_setting", { setting: "file-servers", add: ["cdn.example.com"] }), says("Oh."));
    const turn = await assistantTurn(
      [],
      "add my server",
      deps(model, {
        settings: async () => {
          throw new Error("no relay answered");
        },
      }),
    );
    expect(turn.changes).toEqual([]);
    expect(toolSaid(turn)).toMatchObject({ status: "error" });
    expect(String(toolSaid(turn).message)).toContain("no relay answered");
  });

  it("ending without a word, says the change is theirs to confirm", async () => {
    const model = scripted(calls("change_setting", { setting: "dm-reach", value: "everyone" }), says(""));
    const turn = await assistantTurn([], "anyone", deps(model));
    expect(turn.reply).toBe("That change is yours to confirm on its card.");
  });

  it("can take one off a list that is already past its most", async () => {
    const five = ["a", "b", "c", "d", "e"].map((x) => `wss://${x}.example.com/`);
    const model = scripted(
      calls("change_setting", { setting: "dm-inbox-relays", remove: ["wss://e.example.com"] }),
      says("Confirm it."),
    );
    const turn = await assistantTurn(
      [],
      "drop e",
      deps(model, { settings: async () => ({ kind: "list", values: five }) }),
    );
    expect(turn.changes[0]).toMatchObject({ remove: ["wss://e.example.com/"], after: five.slice(0, 4) });
  });

  it("refuses a thing named both to add and to remove, so the card and what's signed agree", async () => {
    const model = scripted(
      calls("change_setting", { setting: "dm-inbox-relays", add: ["wss://nos.lol"], remove: ["wss://nos.lol/"] }),
      says("Which?"),
    );
    const turn = await assistantTurn([], "nos.lol", deps(model));
    expect(turn.changes).toEqual([]);
    expect(String(toolSaid(turn).message)).toContain("both to add and to remove");
  });

  it("doesn't call someone not muted who may be on the private part of the list", async () => {
    const hex = "e".repeat(64);
    const hidden = async () => ({ kind: "list" as const, values: [], hidden: true });
    const read = scripted(calls("read_setting", { setting: "muted" }), says("Ok."));
    const one = await assistantTurn([], "who's muted?", deps(read, { settings: hidden }));
    expect(toolSaid(one)).toHaveProperty("private");

    const unmute = scripted(calls("change_setting", { setting: "muted", remove: [hex] }), says("Can't see it."));
    const two = await assistantTurn([], "unmute them", deps(unmute, { settings: hidden }));
    expect(two.changes).toEqual([]);
    expect(toolSaid(two)).toMatchObject({ status: "problems" });
    expect(String(toolSaid(two).message)).toContain("private part");
  });
});
