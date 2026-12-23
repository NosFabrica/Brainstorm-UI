/**
 * The settings capability: reading and changing the person's settings (`read_setting`,
 * `change_setting`), each one of ./catalog. A change is not made here: it is weighed against the
 * setting as it stands and handed back in the turn's `changes`, for the drawer to apply at once or
 * once the person confirms it on its card (./catalog `waitsForConfirm`).
 */
import { PROPOSE_ACTION } from "@/lib/assistant/actions/actions";
import { CHANGED } from "@/lib/assistant/claims";
import type { Instruction } from "@/lib/assistant/instructions/format";
import type { CapabilityModule, ToolSpec } from "@/lib/assistant/types";
import {
  ASSISTANT_SETTINGS,
  applyDelta,
  choiceLabel,
  growsPast,
  normalizeAll,
  settingOf,
  waitsForConfirm,
  type AssistantSetting,
  type SettingChange,
  type SettingValue,
} from "./catalog";

export const READ_SETTING = "read_setting";
export const CHANGE_SETTING = "change_setting";

/** Each setting by its key and name, as the tool lists them. */
const settingsIndex = () => ASSISTANT_SETTINGS.map((s) => `- ${s.key}: ${s.name}`).join("\n");

/**
 * What a setting decides, where it is kept, and what it takes, as an instruction read when asked
 * about: found by what the person says of it, so the tool names each only by its key and name.
 */
export function settingInstruction(s: AssistantSetting): Instruction {
  const takes =
    s.type === "choice"
      ? `Choices: ${s.choices.map((c) => `${c.value} (${c.label})`).join(", ")}.`
      : `A list of ${s.entry}${s.most ? `, at most ${s.most}` : ""}.`;
  const lands = waitsForConfirm(s) ? "The person confirms a change." : "A change is made at once, with Undo.";
  return {
    id: `settings.${s.key}`,
    area: "settings",
    summary: `The setting ${s.name}`,
    tools: [READ_SETTING, CHANGE_SETTING],
    asks: [s.about, ...(s.type === "choice" ? s.choices.map((c) => `${c.value} ${c.label}`) : [])],
    load: "asked",
    order: 100,
    owner: "assistant",
    body: `Setting "${s.key}" (${s.name}): ${s.about} ${takes} ${lands}`,
  };
}

/** The one setting that is changed elsewhere, where the chat can propose acts on people: with everyone on a card. */
const MUTED = "muted";

/** Each setting's instruction; muting's says whose it is where acts can be proposed. */
const settingInstructions = (acting: boolean): Instruction[] =>
  ASSISTANT_SETTINGS.map((s) => {
    const made = settingInstruction(s);
    return acting && s.key === MUTED
      ? {
          ...made,
          tools: [READ_SETTING, PROPOSE_ACTION],
          body: `Setting "${s.key}" (${s.name}): ${s.about} Read it with ${READ_SETTING}. It isn't changed as a setting: to mute or unmute someone, use ${PROPOSE_ACTION} with action mute or unmute, and the person confirms it on its card.`,
        }
      : made;
  });

/** The keys are in the description, each with its setting, and not again as an enum: `noSuchSetting` answers one that is none. */
function readSettingTool(): ToolSpec {
  return {
    name: READ_SETTING,
    description: `Read what one of the person's settings is set to. Reading changes nothing. What each decides and takes is in Brainstorm's instructions, as settings.<key>. The settings, by key:\n${settingsIndex()}`,
    inputSchema: {
      type: "object",
      properties: {
        setting: { type: "string", description: "Which setting, by its key." },
      },
      required: ["setting"],
      additionalProperties: false,
    },
  };
}

function changeSettingTool(): ToolSpec {
  return {
    name: CHANGE_SETTING,
    description:
      "Change one of the person's settings (listed with read_setting). For a setting of choices, give value. For a list, give add and remove: what is on it already and not named stays. Reports changed (made as your reply is shown, with Undo), waiting (shown to the person on a card to confirm), unchanged, or what is wrong.",
    inputSchema: {
      type: "object",
      properties: {
        setting: { type: "string", description: "Which setting, by its key." },
        value: { type: "string", description: "For a setting of choices: the choice, by its value." },
        add: { type: "array", items: { type: "string" }, description: "For a list: what to put on it." },
        remove: { type: "array", items: { type: "string" }, description: "For a list: what to take off it." },
      },
      required: ["setting"],
      additionalProperties: false,
    },
  };
}

/** What the model is told of a list's private part, which it can't see. */
const PRIVATE_PART = "It has a private part too, which can't be read or changed here: anyone on it is not in holds.";

/** A setting as the model reads it. */
function settingOutput(key: string, value: SettingValue) {
  const setting = settingOf(key)!;
  return value.kind === "choice"
    ? { status: "read", setting: key, name: setting.name, value: value.value, means: choiceLabel(setting, value.value) }
    : {
        status: "read",
        setting: key,
        name: setting.name,
        holds: value.values,
        count: value.values.length,
        ...(value.hidden && { private: PRIVATE_PART }),
      };
}

/** What a call to change_setting comes to: a change to hand back, or what to tell the model instead. */
async function settingChange(
  input: unknown,
  read: (key: string) => Promise<SettingValue>,
  id: string,
): Promise<{ change: SettingChange | null; output: unknown }> {
  const { setting: key, value, add, remove } = (input ?? {}) as Record<string, unknown>;
  const setting = typeof key === "string" ? settingOf(key.trim()) : undefined;
  if (!setting)
    return {
      change: null,
      output: {
        status: "error",
        message: `There is no such setting. They are: ${ASSISTANT_SETTINGS.map((s) => s.key).join(", ")}.`,
      },
    };
  const confirm = waitsForConfirm(setting);
  const told = (change: SettingChange) => ({
    change,
    output: confirm
      ? {
          status: "waiting",
          id,
          message:
            "Shown to the person on a card to confirm. Nothing has changed until they do: ask them to look it over.",
        }
      : { status: "changed", id, message: "Changed as your reply is shown. They can undo it beside your reply." },
  });
  if (setting.type === "choice") {
    const to = typeof value === "string" ? value.trim() : "";
    if (!setting.choices.some((c) => c.value === to))
      return {
        change: null,
        output: {
          status: "problems",
          message: `Nothing was changed: give value as one of ${setting.choices.map((c) => `"${c.value}"`).join(", ")}.`,
        },
      };
    const now = await read(setting.key);
    const from = now.kind === "choice" ? now.value : "";
    if (from === to)
      return { change: null, output: { status: "unchanged", message: `It is ${choiceLabel(setting, to)} already.` } };
    return told({ id, setting: setting.key, type: "choice", from, to });
  }
  const adding = normalizeAll(setting, add);
  const removing = normalizeAll(setting, remove);
  const bad = [...adding.bad, ...removing.bad];
  if (bad.length)
    return {
      change: null,
      output: { status: "problems", message: `Nothing was changed: ${JSON.stringify(bad)} isn't ${setting.entry}.` },
    };
  // Named both to add and to take off, a thing is neither: what the card shows and what is signed must agree.
  const both = adding.ok.filter((x) => removing.ok.includes(x));
  const toAdd = adding.ok.filter((x) => !both.includes(x));
  const toRemove = removing.ok.filter((x) => !both.includes(x));
  if (!toAdd.length && !toRemove.length)
    return {
      change: null,
      output: {
        status: "problems",
        message: both.length
          ? `Nothing was changed: ${JSON.stringify(both)} was named both to add and to remove. Say which.`
          : "Nothing was changed: say what to add or remove.",
      },
    };
  const now = await read(setting.key);
  const before = now.kind === "list" ? now.values : [];
  const hidden = now.kind === "list" && !!now.hidden;
  // One to take off that isn't on the part that can be read may be on the private part: it can't
  // be told from not being on the list, so it isn't said to be either.
  const unseen = hidden ? toRemove.filter((x) => !before.includes(x)) : [];
  if (unseen.length)
    return {
      change: null,
      output: {
        status: "problems",
        message: `Nothing was changed: ${JSON.stringify(unseen)} isn't on the public part of the list. ${PRIVATE_PART} Say so: don't say they aren't on it.`,
      },
    };
  const after = applyDelta(before, { add: toAdd, remove: toRemove });
  if (growsPast(setting, before, after))
    return {
      change: null,
      output: {
        status: "problems",
        message: `Nothing was changed: that would make ${after.length}, and it holds at most ${setting.most}. It holds ${JSON.stringify(before)}.`,
      },
    };
  if (after.length === before.length && after.every((x, i) => x === before[i]))
    return { change: null, output: { status: "unchanged", message: "The list is that way already.", holds: before } };
  return told({
    id,
    setting: setting.key,
    type: "list",
    add: toAdd.filter((x) => !before.includes(x)),
    remove: toRemove.filter((x) => before.includes(x)),
    before,
    after,
  });
}

const noSuchSetting = () => ({
  status: "error",
  message: `There is no such setting. They are: ${ASSISTANT_SETTINGS.map((s) => s.key).join(", ")}.`,
});

export const settings: CapabilityModule = {
  id: "settings",
  open: (deps, turn) => {
    const readSetting = deps.settings;
    if (!readSetting) return null;
    const changes: SettingChange[] = [];
    return {
      id: "settings",
      claims: [CHANGED],
      tools: [readSettingTool(), changeSettingTool()],
      rules: [],
      instructions: settingInstructions(!!deps.acting),
      // One at a time: a change is weighed against the setting as it stands, a change before it in the turn counted.
      queue: () => "settings",
      run: async (call) => {
        turn.doing({ at: "settings" });
        const key = (call.input as { setting?: unknown } | null)?.setting;
        try {
          if (call.name === READ_SETTING) {
            const setting = typeof key === "string" ? settingOf(key.trim()) : undefined;
            return setting ? settingOutput(setting.key, await readSetting(setting.key)) : noSuchSetting();
          }
          // One way to mute: with everyone on a card, names and all.
          if (deps.acting && typeof key === "string" && key.trim() === MUTED)
            return {
              status: "error",
              message: `Nothing was changed: muting and unmuting people is ${PROPOSE_ACTION}'s, with action mute or unmute.`,
            };
          const made = await settingChange(call.input, readSetting, `setting-${turn.tail()}`);
          if (made.change) {
            const at = changes.findIndex((c) => c.setting === made.change!.setting);
            if (at >= 0) changes.splice(at, 1);
            changes.push(made.change);
          }
          return made.output;
        } catch (e) {
          return {
            status: "error",
            message: `That setting couldn't be read just now (${e instanceof Error ? e.message : String(e)}). Nothing was changed: say so, and that it can be asked for again.`,
          };
        }
      },
      ending: () =>
        !changes.length
          ? null
          : changes.some((c) => waitsForConfirm(settingOf(c.setting)!))
            ? "That change is yours to confirm on its card."
            : "Done. You can undo it beside this message.",
      parts: () => ({ changes }),
    };
  },
};
