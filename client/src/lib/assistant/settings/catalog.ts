/**
 * The settings the Assistant's chat can change for the person (`change_setting`), and read for
 * them (`read_setting`): what each does, the values it takes, and how a change to it is weighed.
 * Reading and applying them is services/assistant/settings; this is what they are.
 *
 * Three ways a setting is held, and so three ways a change to it lands:
 *  - on this device (`device`): applied as the reply is shown, with Undo beside it. One that decides
 *    who can reach the person (`confirm`) waits for them to confirm it, as the others below do.
 *  - on Brainstorm's server (`server`): the person confirms it on a card first.
 *  - a list the person signs and publishes (`signed`): the person confirms it on a card that shows
 *    the list before and after. It is applied as a change (these added, those taken off) onto the
 *    list read again as it is applied, so nothing put on it elsewhere meanwhile is lost.
 *
 * Billing, the plan, signing out and the keys are not here: those are done on their pages, by the
 * person (lib/assistant/pages/catalog). Where Settings shows a setting, its page is named; the relay list
 * and the mute list are shown on no page of Settings.
 */
import { nip19 } from "nostr-tools";
import { normalizeServer } from "@/lib/blossomServers";
import { dedupeRelays } from "@/lib/relayList";

export type SettingHeld = "device" | "server" | "signed";

interface SettingBase {
  key: string;
  /** What it is, as the person reads it in the chat. */
  name: string;
  held: SettingHeld;
  /** What it decides, for the model. */
  about: string;
  /** The page of Brainstorm it is shown on (lib/assistant/pages/catalog key), where Settings shows it. */
  page?: string;
}

/** A setting that is one of a few values. */
export interface ChoiceSetting extends SettingBase {
  type: "choice";
  choices: { value: string; label: string }[];
  /** A device setting the person confirms before it changes. */
  confirm?: boolean;
}

/** A list: things added to it and taken off it. */
export interface ListSetting extends SettingBase {
  type: "list";
  held: "signed";
  /** What one thing on it is, for the model: "a relay address (wss://…)". */
  entry: string;
  /** The most it holds, where there is a most. */
  most?: number;
  /** A thing as the list keeps it, or null where it is no thing of the list's. */
  normalize: (raw: string) => string | null;
}

export type AssistantSetting = ChoiceSetting | ListSetting;

/** A relay address as kept: wss:// is taken as meant where no scheme is given. */
function relayAddress(raw: string): string | null {
  const value = raw.trim();
  // Another scheme is no relay: "https://x" would otherwise be read as a host called https.
  if (!value || (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^wss?:\/\//i.test(value))) return null;
  const [url] = dedupeRelays([/^wss?:\/\//i.test(value) ? value : `wss://${value}`]);
  return url ?? null;
}

/** A person, by their npub, nprofile or hex key: their hex key. */
export function personKey(raw: string): string | null {
  const value = raw.trim().replace(/^nostr:/i, "");
  if (/^[0-9a-f]{64}$/i.test(value)) return value.toLowerCase();
  try {
    const decoded = nip19.decode(value);
    if (decoded.type === "npub") return decoded.data;
    if (decoded.type === "nprofile") return decoded.data.pubkey;
  } catch {
    /* not a key */
  }
  return null;
}

/** The timer choices of private messages (lib/dm/prefs TIMER_CHOICES), by a name the model can say. */
export const TIMER_VALUES: Record<string, number> = { off: 0, "1-day": 86400, "1-week": 604800, "30-days": 2592000 };

export const ASSISTANT_SETTINGS: AssistantSetting[] = [
  {
    key: "dm-reach",
    name: "Who can message you",
    held: "device",
    type: "choice",
    confirm: true,
    page: "settings-messages",
    about: "Whose private messages reach the person's chats; the rest wait under requests. Kept on this device.",
    choices: [
      { value: "follows", label: "People I follow" },
      { value: "trusted", label: "People I follow, and anyone verified" },
      { value: "everyone", label: "Everyone" },
    ],
  },
  {
    key: "dm-timer",
    name: "Disappearing messages, for new chats",
    held: "device",
    type: "choice",
    page: "settings-messages",
    about: "How long messages in a new private chat last before they disappear. Kept on this device.",
    choices: [
      { value: "off", label: "Off" },
      { value: "1-day", label: "1 day" },
      { value: "1-week", label: "1 week" },
      { value: "30-days", label: "30 days" },
    ],
  },
  {
    key: "theme",
    name: "Appearance",
    held: "device",
    type: "choice",
    page: "settings-profile",
    about: "Light or dark, or as the device is set. Kept on this device.",
    choices: [
      { value: "system", label: "As the device is set" },
      { value: "light", label: "Light" },
      { value: "dark", label: "Dark" },
    ],
  },
  {
    key: "technical-view",
    name: "Technical view",
    held: "device",
    type: "choice",
    page: "settings-trust",
    about:
      "Shows the technical details on every card: event kinds and ids, which relay served an event, the query sent to a relay. Kept on this device.",
    choices: [
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ],
  },
  {
    // Without "write" and "draft", by which near every ask for a post would find it.
    key: "own-voice",
    name: "Your voice and style",
    held: "device",
    type: "choice",
    page: "settings-assistant",
    about:
      "Whether what you prepare for them sounds like them: their voice and style, copied from what they published lately, which goes to the AI model they use. Kept on this device.",
    choices: [
      { value: "on", label: "On" },
      { value: "off", label: "Off" },
    ],
  },
  {
    key: "trust-preset",
    name: "Trust perspective",
    held: "server",
    type: "choice",
    page: "settings-trust",
    about:
      "How strictly the person's web of trust weighs follows, mutes and reports when it decides who is verified. Saved on Brainstorm's server; their published scores follow at their next calculation.",
    choices: [
      { value: "relax", label: "Relax: more trusting" },
      { value: "default", label: "Default: balanced" },
      { value: "strict", label: "Strict: safety-first" },
    ],
  },
  {
    key: "dm-inbox-relays",
    name: "Message servers (inbox relays)",
    held: "signed",
    type: "list",
    page: "settings-messages",
    about:
      "Where everyone who sends the person a private message sends it, and only there (their kind 10050). With none, nobody can message them.",
    entry: "a relay address (wss://…)",
    most: 3,
    normalize: relayAddress,
  },
  {
    key: "file-servers",
    name: "File servers",
    held: "signed",
    type: "list",
    page: "settings-file-servers",
    about: "Where the person's pictures and files are uploaded, first first (their Blossom servers, kind 10063).",
    entry: "a server address (https://…)",
    normalize: normalizeServer,
  },
  {
    key: "relays",
    name: "Relays",
    held: "signed",
    type: "list",
    about:
      "The relays the person publishes to and reads from, which other apps look them up by (their relay list, kind 10002). One added is for both reading and writing; the others keep what they are for.",
    entry: "a relay address (wss://…)",
    normalize: relayAddress,
  },
  {
    key: "muted",
    name: "Muted people",
    held: "signed",
    type: "list",
    about:
      "People whose posts and messages the person doesn't see (their public mute list, kind 10000). Only the public part of it is read here.",
    entry: "a person's npub or hex key",
    normalize: personKey,
  },
];

export function settingOf(key: string): AssistantSetting | undefined {
  return ASSISTANT_SETTINGS.find((s) => s.key === key);
}

/** Whether a change to it waits for the person to confirm it. */
export function waitsForConfirm(setting: AssistantSetting): boolean {
  return setting.held !== "device" || (setting.type === "choice" && !!setting.confirm);
}

/** The label of one of a setting's choices, as the person reads it. */
export function choiceLabel(setting: AssistantSetting, value: string): string {
  return (setting.type === "choice" && setting.choices.find((c) => c.value === value)?.label) || value;
}

/** A setting as it stands: one of its choices, or what is on the list. */
export type SettingValue =
  | { kind: "choice"; value: string }
  /** `hidden`: the list has a private part too, sealed to the person, which isn't read here. */
  | { kind: "list"; values: string[]; hidden?: boolean };

/**
 * Whether a change takes a list past the most it holds. Only a change that makes it longer: a list
 * already past it (made in another app) can still be cut down.
 */
export function growsPast(setting: ListSetting, before: string[], after: string[]): boolean {
  return !!setting.most && after.length > setting.most && after.length > before.length;
}

/** A change the chat has asked for: of a choice, from one value to another; of a list, what's added and taken off. */
export type SettingChange =
  | { id: string; setting: string; type: "choice"; from: string; to: string }
  | {
      id: string;
      setting: string;
      type: "list";
      add: string[];
      remove: string[];
      /** The list as it was read when the change was asked for, and as the change would leave it. */
      before: string[];
      after: string[];
    };

/** A list with a change applied: those taken off go, those added join at the end, each once. */
export function applyDelta(list: string[], { add, remove }: { add: string[]; remove: string[] }): string[] {
  const kept = list.filter((x) => !remove.includes(x));
  return [...kept, ...add.filter((x) => !kept.includes(x))].filter((x, i, all) => all.indexOf(x) === i);
}

/** Things the model named, as the list keeps them, and those that are no thing of its. */
export function normalizeAll(setting: ListSetting, raw: unknown): { ok: string[]; bad: string[] } {
  const all = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  const ok: string[] = [];
  const bad: string[] = [];
  for (const one of all) {
    const normal = setting.normalize(one);
    if (normal === null) bad.push(one);
    else if (!ok.includes(normal)) ok.push(normal);
  }
  return { ok, bad };
}
