/**
 * Applying the chat's settings changes (services/assistant/settings): a list's change lands on the
 * list as it is read again just before, never on the copy shown when it was asked for.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NostrEvent } from "nostr-tools";

const h = vi.hoisted(() => ({
  probe: vi.fn(),
  inbox: vi.fn(),
  blossom: vi.fn(),
  publish: vi.fn(),
  sign: vi.fn(),
  mute: vi.fn(),
  unmute: vi.fn(),
}));
vi.mock("@/lib/replaceableDraft", async (real) => ({
  ...(await real<typeof import("@/lib/replaceableDraft")>()),
  probeReplaceable: h.probe,
}));
vi.mock("@/services/dm", () => ({ publishInboxRelays: h.inbox }));
vi.mock("@/services/blossom", () => ({ publishBlossomServers: h.blossom }));
vi.mock("@/services/nostr", () => ({ publishToRelays: h.publish }));
vi.mock("@/services/socialActions", () => ({ muteUser: h.mute, unmuteUser: h.unmute }));
vi.mock("@/accounts/signing", () => ({
  activeAccount: () => ({ pubkey: "me" }),
  signAs: h.sign,
  signingFailure: (e: unknown) => ({ success: false, error: String(e) }),
}));

import { applySetting, readSetting, type SettingsEnv } from "./settings";
import { ownVoiceOn } from "@/lib/ownVoice";
import { settingOf, type SettingChange } from "@/lib/assistant/settings/catalog";

const env: SettingsEnv = { pubkey: "a".repeat(64), theme: "light", setTheme: vi.fn() };
const list = (kind: number, tags: string[][], created_at = 100): NostrEvent =>
  ({ id: `e${created_at}`, pubkey: env.pubkey, kind, created_at, tags, content: "", sig: "" }) as NostrEvent;

beforeEach(() => {
  vi.clearAllMocks();
  h.inbox.mockResolvedValue({ success: true });
  h.publish.mockResolvedValue({ success: true });
  h.sign.mockImplementation(async (_a: unknown, t: object) => ({ ...t, id: "signed", pubkey: env.pubkey, sig: "" }));
  h.mute.mockResolvedValue({ success: true });
  h.unmute.mockResolvedValue({ success: true });
});

describe("applying the chat's settings changes", () => {
  it("adds to the inbox relays as they are now, keeping one added elsewhere since", async () => {
    // Asked for against [a, b]; meanwhile c was added from another app.
    h.probe.mockResolvedValue({
      event: list(10050, [
        ["relay", "wss://a.example.com/"],
        ["relay", "wss://c.example.com/"],
      ]),
      provenAbsent: false,
    });
    const change: SettingChange = {
      id: "s1",
      setting: "dm-inbox-relays",
      type: "list",
      add: ["wss://d.example.com/"],
      remove: ["wss://b.example.com/"],
      before: ["wss://a.example.com/", "wss://b.example.com/"],
      after: ["wss://a.example.com/", "wss://d.example.com/"],
    };
    const done = await applySetting(change, env);
    expect(done).toEqual({ ok: true, after: ["wss://a.example.com/", "wss://c.example.com/", "wss://d.example.com/"] });
    expect(h.inbox).toHaveBeenCalledWith(["wss://a.example.com/", "wss://c.example.com/", "wss://d.example.com/"], {
      createdAt: expect.any(Number),
    });
  });

  it("refuses to publish over a list it couldn't read", async () => {
    h.probe.mockResolvedValue({ event: undefined, provenAbsent: false });
    const change: SettingChange = {
      id: "s1",
      setting: "file-servers",
      type: "list",
      add: ["https://cdn.example.com"],
      remove: [],
      before: [],
      after: ["https://cdn.example.com"],
    };
    const done = await applySetting(change, env);
    expect(done.ok).toBe(false);
    expect(h.blossom).not.toHaveBeenCalled();
    await expect(readSetting(settingOf("file-servers")!, env)).rejects.toThrow();
  });

  it("keeps what each relay on the relay list is for, past the newest version", async () => {
    h.probe.mockResolvedValue({
      event: list(
        10002,
        [
          ["r", "wss://read.example.com", "read"],
          ["r", "wss://old.example.com"],
        ],
        5_000_000_000,
      ),
      provenAbsent: false,
    });
    const done = await applySetting(
      {
        id: "s1",
        setting: "relays",
        type: "list",
        add: ["wss://new.example.com/"],
        remove: ["wss://old.example.com/"],
        before: [],
        after: [],
      },
      env,
    );
    expect(done.ok).toBe(true);
    const signed = h.sign.mock.calls[0][1];
    expect(signed.kind).toBe(10002);
    expect(signed.created_at).toBe(5_000_000_001);
    expect(signed.tags).toEqual([
      ["r", "wss://read.example.com", "read"],
      ["r", "wss://new.example.com/"],
    ]);
  });

  it("mutes and unmutes through the mute list's own read", async () => {
    const done = await applySetting(
      {
        id: "s1",
        setting: "muted",
        type: "list",
        add: ["b".repeat(64)],
        remove: ["c".repeat(64)],
        before: [],
        after: [],
      },
      env,
    );
    expect(done.ok).toBe(true);
    expect(h.mute).toHaveBeenCalledWith("b".repeat(64));
    expect(h.unmute).toHaveBeenCalledWith("c".repeat(64));
  });

  it("leaves it to the person when they decline to sign", async () => {
    h.mute.mockResolvedValue({ success: false, cancelled: true });
    const done = await applySetting(
      { id: "s1", setting: "muted", type: "list", add: ["b".repeat(64)], remove: [], before: [], after: [] },
      env,
    );
    expect(done).toMatchObject({ ok: false, cancelled: true });
  });

  it("changes a device's theme through the page's own", async () => {
    const done = await applySetting({ id: "s1", setting: "theme", type: "choice", from: "light", to: "dark" }, env);
    expect(done.ok).toBe(true);
    expect(env.setTheme).toHaveBeenCalledWith("dark");
    expect(await readSetting(settingOf("theme")!, env)).toEqual({ kind: "choice", value: "light" });
  });

  it("takes one off an inbox list already past its most, and refuses to grow it", async () => {
    const five = ["a", "b", "c", "d", "e"].map((x) => ["relay", `wss://${x}.example.com/`]);
    h.probe.mockResolvedValue({ event: list(10050, five), provenAbsent: false });
    const cut = await applySetting(
      {
        id: "s1",
        setting: "dm-inbox-relays",
        type: "list",
        add: [],
        remove: ["wss://e.example.com/"],
        before: [],
        after: [],
      },
      env,
    );
    expect(cut.ok).toBe(true);
    const grow = await applySetting(
      {
        id: "s2",
        setting: "dm-inbox-relays",
        type: "list",
        add: ["wss://f.example.com/"],
        remove: [],
        before: [],
        after: [],
      },
      env,
    );
    expect(grow.ok).toBe(false);
  });

  it("says a mute list has a private part it can't read", async () => {
    h.probe.mockResolvedValue({
      event: { ...list(10000, [["p", "b".repeat(64)]]), content: "sealed?iv=x" },
      provenAbsent: false,
    });
    expect(await readSetting(settingOf("muted")!, env)).toEqual({
      kind: "list",
      values: ["b".repeat(64)],
      hidden: true,
    });
  });

  it("turns the drafts written as they write off and on, on this device", async () => {
    const setting = settingOf("own-voice")!;
    const change = (to: string): SettingChange => ({ id: "s1", setting: "own-voice", type: "choice", from: "", to });
    expect(await readSetting(setting, env)).toEqual({ kind: "choice", value: "on" });
    expect(await applySetting(change("off"), env)).toEqual({ ok: true });
    expect(ownVoiceOn()).toBe(false);
    expect(await readSetting(setting, env)).toEqual({ kind: "choice", value: "off" });
    await applySetting(change("on"), env);
    expect(ownVoiceOn()).toBe(true);
  });
});
