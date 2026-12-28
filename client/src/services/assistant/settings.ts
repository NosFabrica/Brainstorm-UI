/**
 * Reading and applying the settings the Assistant's chat can change (lib/assistant/settings/catalog), in the
 * browser, as the person: a list they sign is signed here (accounts/signing `signAs`) and sent from
 * here to their relays; the trust preset is saved with their own session.
 *
 * A list's change is applied onto the list as it is read again just before, never onto the copy
 * shown when the change was asked for: something added to it elsewhere since stays on it.
 */
import type { NostrEvent } from "nostr-tools";
import { activeAccount, signAs, signingFailure, type PublishOutcome } from "@/accounts/signing";
import { invalidatePresetDrivenReads, trustPresetQueryKey } from "@/hooks/useTrustPresetSync";
import {
  TIMER_VALUES,
  applyDelta,
  growsPast,
  settingOf,
  type AssistantSetting,
  type ListSetting,
  type SettingChange,
  type SettingValue,
} from "@/lib/assistant/settings/catalog";
import { BLOSSOM_SERVER_LIST_KIND, parseBlossomServers } from "@/lib/blossomServers";
import { DM_RELAY_LIST_KIND, parseDmRelays } from "@/lib/dm/inboxRelays";
import { readDmPrefs, updateDmPrefs, type DmReach } from "@/lib/dm/prefs";
import { eventStore } from "@/lib/eventStore";
import { ownVoiceOn, setOwnVoice } from "@/lib/ownVoice";
import { queryClient } from "@/lib/queryClient";
import { RELAY_LIST_KIND, dedupeRelays } from "@/lib/relayList";
import { LIST_NOT_READ, createdAtPast, probeReplaceable } from "@/lib/replaceableDraft";
import { setTechnicalView, technicalViewOn } from "@/lib/technicalView";
import type { ThemeChoice } from "@/lib/theme";
import { apiClient } from "@/services/api";
import { publishBlossomServers } from "@/services/blossom";
import { publishInboxRelays } from "@/services/dm";
import { publishToRelays } from "@/services/nostr";
import { muteUser, unmuteUser } from "@/services/socialActions";
import { presetFromBackend, presetToBackend, setActivePreset, type TrustPreset } from "@/services/trustThreshold";

/** What reading and applying need of the page: whose settings, and the theme, which lives in React. */
export interface SettingsEnv {
  pubkey: string;
  theme: ThemeChoice;
  setTheme: (choice: ThemeChoice) => void;
}

export type ApplyResult = { ok: true; after?: string[] } | { ok: false; error: string; cancelled?: boolean };

const MUTE_LIST_KIND = 10000;

/** The kind each signed list is published as. */
const LIST_KIND: Record<string, number> = {
  "dm-inbox-relays": DM_RELAY_LIST_KIND,
  "file-servers": BLOSSOM_SERVER_LIST_KIND,
  relays: RELAY_LIST_KIND,
  muted: MUTE_LIST_KIND,
};

/** The things a signed list's event names, as the setting keeps them. */
function entriesOf(key: string, event: NostrEvent | null): string[] {
  if (!event) return [];
  if (key === "dm-inbox-relays") return parseDmRelays(event);
  if (key === "file-servers") return parseBlossomServers(event);
  if (key === "relays") return dedupeRelays(event.tags.filter((t) => t[0] === "r" && t[1]).map((t) => t[1]));
  // The public part only: a private mute is sealed to the person, and reading it would ask their signer.
  return [...new Set(event.tags.filter((t) => t[0] === "p" && /^[0-9a-f]{64}$/.test(t[1] ?? "")).map((t) => t[1]))];
}

/** A signed list's newest version, read from the person's relays: unread is an error, never an empty list. */
async function readList(setting: ListSetting, pubkey: string): Promise<NostrEvent | null> {
  const probe = await probeReplaceable(LIST_KIND[setting.key], pubkey);
  if (!probe.event && !probe.provenAbsent) throw new Error(LIST_NOT_READ);
  return probe.event ?? null;
}

export async function readSetting(setting: AssistantSetting, env: SettingsEnv): Promise<SettingValue> {
  if (setting.type === "list") {
    const event = await readList(setting, env.pubkey);
    // A mute list's content is its private part, sealed to the person (NIP-51).
    const hidden = setting.key === "muted" && !!event?.content.trim();
    return { kind: "list", values: entriesOf(setting.key, event), ...(hidden && { hidden }) };
  }
  const choice = (value: string): SettingValue => ({ kind: "choice", value });
  switch (setting.key) {
    case "dm-reach":
      return choice(readDmPrefs(env.pubkey).reach);
    case "dm-timer": {
      const seconds = readDmPrefs(env.pubkey).defaultTimer;
      return choice(Object.entries(TIMER_VALUES).find(([, s]) => s === seconds)?.[0] ?? "off");
    }
    case "theme":
      return choice(env.theme);
    case "technical-view":
      return choice(technicalViewOn() ? "on" : "off");
    case "own-voice":
      return choice(ownVoiceOn() ? "on" : "off");
    case "trust-preset": {
      const answer = await queryClient.fetchQuery({
        queryKey: trustPresetQueryKey(env.pubkey),
        queryFn: () => apiClient.getGrapeRankPreset(),
        staleTime: 5 * 60_000,
      });
      return choice(presetFromBackend(answer?.data?.preset));
    }
  }
  throw new Error(`There is no setting ${setting.key}.`);
}

async function applyChoice(key: string, to: string, env: SettingsEnv): Promise<ApplyResult> {
  switch (key) {
    case "dm-reach":
      updateDmPrefs(env.pubkey, (p) => ({ ...p, reach: to as DmReach }));
      return { ok: true };
    case "dm-timer":
      updateDmPrefs(env.pubkey, (p) => ({ ...p, defaultTimer: TIMER_VALUES[to] ?? 0 }));
      return { ok: true };
    case "theme":
      env.setTheme(to as ThemeChoice);
      return { ok: true };
    case "technical-view":
      setTechnicalView(to === "on");
      return { ok: true };
    case "own-voice":
      setOwnVoice(to === "on");
      return { ok: true };
    case "trust-preset": {
      const preset = to as TrustPreset;
      await apiClient.setGrapeRankPreset(presetToBackend(preset));
      setActivePreset(preset);
      queryClient.setQueryData(trustPresetQueryKey(env.pubkey), { data: { preset: presetToBackend(preset) } });
      invalidatePresetDrivenReads(queryClient);
      return { ok: true };
    }
  }
  return { ok: false, error: `There is no setting ${key}.` };
}

/** A NIP-65 list with relays added and taken off: those it keeps keep what they are for. */
function relayListTags(event: NostrEvent | null, add: string[], remove: string[]): string[][] {
  const tags = (event?.tags ?? []).filter((t) => {
    if (t[0] !== "r" || !t[1]) return true;
    const [url] = dedupeRelays([t[1]]);
    return !url || !remove.includes(url);
  });
  const held = new Set(entriesOf("relays", event ? { ...event, tags } : null));
  return [...tags, ...add.filter((url) => !held.has(url)).map((url) => ["r", url])];
}

async function applyList(setting: ListSetting, add: string[], remove: string[], pubkey: string): Promise<ApplyResult> {
  if (setting.key === "muted") {
    // Each read again and changed by socialActions itself, one at a time, private mutes kept.
    for (const who of add) {
      const done = await muteUser(who);
      if (!done.success) return { ok: false, error: done.error ?? "Couldn't mute them.", cancelled: done.cancelled };
    }
    for (const who of remove) {
      const done = await unmuteUser(who);
      if (!done.success) return { ok: false, error: done.error ?? "Couldn't unmute them.", cancelled: done.cancelled };
    }
    return { ok: true };
  }
  const event = await readList(setting, pubkey);
  const now = entriesOf(setting.key, event);
  const after = applyDelta(now, { add, remove });
  if (after.length === now.length && after.every((x, i) => x === now[i])) return { ok: true, after };
  if (growsPast(setting, now, after))
    return { ok: false, error: `That would make ${after.length}; it holds at most ${setting.most}.` };
  const createdAt = createdAtPast(event);
  const outcome =
    setting.key === "dm-inbox-relays"
      ? await publishInboxRelays(after, { createdAt })
      : setting.key === "file-servers"
        ? await publishBlossomServers(after, { createdAt })
        : await publishRelays(relayListTags(event, add, remove), createdAt);
  if (!outcome.success)
    return { ok: false, error: outcome.error ?? "It couldn't be published.", cancelled: outcome.cancelled };
  return { ok: true, after };
}

async function publishRelays(tags: string[][], createdAt: number): Promise<PublishOutcome> {
  const account = activeAccount();
  if (!account) return { success: false, error: "Sign in first." };
  try {
    const signed = await signAs(account, { kind: RELAY_LIST_KIND, tags, content: "", created_at: createdAt });
    eventStore.add(signed);
    return await publishToRelays(signed);
  } catch (e) {
    return signingFailure(e);
  }
}

/** Applies a change the chat asked for, as the person. Undoing a choice is applying it the other way. */
export async function applySetting(change: SettingChange, env: SettingsEnv): Promise<ApplyResult> {
  const setting = settingOf(change.setting);
  if (!setting) return { ok: false, error: `There is no setting ${change.setting}.` };
  try {
    if (change.type === "choice") return await applyChoice(setting.key, change.to, env);
    if (setting.type !== "list") return { ok: false, error: "That isn't a list." };
    return await applyList(setting, change.add, change.remove, env.pubkey);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
