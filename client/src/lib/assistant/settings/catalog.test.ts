/**
 * The settings the chat can change (lib/assistant/settings/catalog), kept honest against what they stand
 * for: the pages named exist, the choices are the ones the app has, and what waits for the person
 * is what should.
 */
import { describe, expect, it } from "vitest";
import { nip19 } from "nostr-tools";
import {
  ASSISTANT_SETTINGS,
  TIMER_VALUES,
  applyDelta,
  normalizeAll,
  personKey,
  settingOf,
  waitsForConfirm,
  type ListSetting,
} from "@/lib/assistant/settings/catalog";
import { ASSISTANT_PAGES } from "@/lib/assistant/pages/catalog";
import { TIMER_CHOICES } from "@/lib/dm/prefs";
import { presetToBackend, type TrustPreset } from "@/services/trustThreshold";

describe("the settings the chat can change", () => {
  it("has each setting once, each on a page there is, where it names one", () => {
    const keys = ASSISTANT_SETTINGS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    const pages = new Set(ASSISTANT_PAGES.map((p) => p.key));
    for (const s of ASSISTANT_SETTINGS) if (s.page) expect(pages, s.key).toContain(s.page);
  });

  it("offers the choices the app has", () => {
    expect(Object.values(TIMER_VALUES).sort((a, b) => a - b)).toEqual(TIMER_CHOICES.map((c) => c.seconds));
    const timer = settingOf("dm-timer")!;
    expect(timer.type === "choice" && timer.choices.map((c) => c.value)).toEqual(Object.keys(TIMER_VALUES));
    const preset = settingOf("trust-preset")!;
    for (const c of preset.type === "choice" ? preset.choices : [])
      expect(presetToBackend(c.value as TrustPreset)).toBeTruthy();
    const reach = settingOf("dm-reach")!;
    expect(reach.type === "choice" && reach.choices.map((c) => c.value)).toEqual(["follows", "trusted", "everyone"]);
  });

  it("has the person confirm what is signed, what is saved on the server, and who can reach them", () => {
    const waits = ASSISTANT_SETTINGS.filter(waitsForConfirm).map((s) => s.key);
    expect(waits.sort()).toEqual(["dm-inbox-relays", "dm-reach", "file-servers", "muted", "relays", "trust-preset"]);
  });

  it("keeps a list's things as the app keeps them", () => {
    const relays = settingOf("dm-inbox-relays") as ListSetting;
    expect(normalizeAll(relays, ["nos.lol", "wss://nos.lol/", "https://x.com", 7])).toEqual({
      ok: ["wss://nos.lol/"],
      bad: ["https://x.com"],
    });
    const files = settingOf("file-servers") as ListSetting;
    expect(normalizeAll(files, ["cdn.example.com/"]).ok).toEqual(["https://cdn.example.com"]);
  });

  it("reads a person by npub, nprofile or hex", () => {
    const hex = "ab".repeat(32);
    expect(personKey(hex.toUpperCase())).toBe(hex);
    expect(personKey(nip19.npubEncode(hex))).toBe(hex);
    expect(personKey(`nostr:${nip19.nprofileEncode({ pubkey: hex })}`)).toBe(hex);
    expect(personKey("bob")).toBeNull();
  });

  it("applies a change as additions and removals, keeping the rest in order", () => {
    expect(applyDelta(["a", "b", "c"], { add: ["d", "a"], remove: ["b"] })).toEqual(["a", "c", "d"]);
  });
});
