/**
 * The format of an Assistant instruction (docs/agents/assistant-instructions.md): a markdown file
 * whose front matter says what it is for, and whose body is what the model is told.
 *
 * ```markdown
 * ---
 * id: search.trending
 * area: search
 * summary: What's trending, which hashtags are popular this week
 * tools: [search_relay, chart_search]
 * asks:
 *   - what's trending on nostr this week
 * ---
 * Search notes with sort recent and limit 100, then chart_search by hashtag…
 * ```
 *
 * Read in two places: by the build (./plugin, in node, which checks every file and fails the build
 * on one that is wrong), and by the checks in ./instructions.test. So this file imports nothing of
 * the app's: no `@/`, nothing of the browser.
 */

/** When the model is told an instruction. */
export const LOADS = {
  /** On every call: who the chat is, and what holds whatever it's asked. Kept few. */
  always: "every call",
  /** On every call where all of its `tools` are offered: a capability's own ways. */
  offered: "every call where its tools are offered",
  /** When it's asked about: found by what the person said, or read by the model (`read_instruction`). */
  asked: "when it's asked about",
  /** Never in the chat: read by code of the app's that asks a model something of its own (`readInstruction`). */
  app: "only by the app's own code",
} as const;
export type Load = keyof typeof LOADS;

export interface InstructionMeta {
  /** `<area>.<name>`: unique, and what read_instruction takes. */
  id: string;
  /** Which part of the chat it is of: its folder's name, a capability's id or `core`. */
  area: string;
  /** One line, what it's for: what the model reads of it before it reads the whole. */
  summary: string;
  /** Said only where every one of these tools is offered. */
  tools: string[];
  /** What a person says that it's for: how it is found, and the cases it's tested by. */
  asks: string[];
  load: Load;
  /** In the prompt, an instruction of a lower `order` first; then by id. */
  order: number;
  /** Who keeps it: a team or a person's handle. */
  owner?: string;
  /** Its line in the chat's / menu, where it has one: something a person picks to do. */
  menu?: SlashItem;
}

/** One line of the chat's / menu. */
export interface SlashItem {
  /** What is typed after the /: one word. */
  slash: string;
  title: string;
  /** What it does, in a few words. */
  hint: string;
  /** What the empty message box asks for once it's picked. Without it, there is nothing to add: `says` is it whole. */
  prompt?: string;
  /** What picking it says by itself, where the person adds nothing. */
  says?: string;
}

export interface Instruction extends InstructionMeta {
  body: string;
}

/** The longest a summary may be: it is read on every call where its instruction may be found. */
export const SUMMARY_MOST = 160;
/**
 * The longest an instruction may be, in characters: about 1,000 tokens. Each is one action, read
 * whole and paid for by whoever is asking, so a longer one is two.
 */
export const BODY_MOST = 4000;

const MENU_FIELDS = ["slash", "title", "hint"] as const;
const MENU_WORDS = ["prompt", "says"] as const;
const FIELDS = new Set([
  "id",
  "area",
  "summary",
  "tools",
  "asks",
  "load",
  "order",
  "owner",
  ...MENU_FIELDS,
  ...MENU_WORDS,
]);

/** A scalar of the front matter: as it is, or what a pair of quotes holds. */
function scalar(raw: string): string {
  const s = raw.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.at(-1) === '"') || (s[0] === "'" && s.at(-1) === "'")))
    return s.slice(1, -1);
  return s;
}

/** `[a, b]` as a list. */
function inlineList(raw: string): string[] {
  return raw.trim().slice(1, -1).split(",").map(scalar).filter(Boolean);
}

/**
 * One instruction file, read: its front matter and its body, or what is wrong with it. `folder` is
 * the folder it's in, which its area must be.
 */
export function parseInstruction(text: string, folder?: string): { instruction: Instruction } | { problems: string[] } {
  const problems: string[] = [];
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!match) return { problems: ["It has no front matter: start it with --- and its fields, then --- again."] };
  const [, head, rest] = match;
  const fields: Record<string, string | string[]> = {};
  let listOf: string | null = null;
  for (const line of head.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      if (!listOf) problems.push(`"${line.trim()}" is an item of no field.`);
      else (fields[listOf] as string[]).push(scalar(item[1]));
      continue;
    }
    const pair = /^([a-z]+):\s*(.*)$/.exec(line);
    if (!pair) {
      problems.push(`"${line}" isn't a field: write it as name: value.`);
      continue;
    }
    const [, key, value] = pair;
    if (!FIELDS.has(key)) problems.push(`There is no field "${key}". The fields are: ${[...FIELDS].join(", ")}.`);
    if (key in fields) problems.push(`"${key}" is given twice.`);
    listOf = null;
    if (!value.trim()) {
      fields[key] = [];
      listOf = key;
    } else if (value.trim().startsWith("[")) fields[key] = inlineList(value);
    else fields[key] = scalar(value);
  }
  const one = (key: string) => (typeof fields[key] === "string" ? (fields[key] as string) : "");
  const many = (key: string) => {
    const v = fields[key];
    return Array.isArray(v) ? v : typeof v === "string" && v ? [v] : [];
  };
  const id = one("id");
  const area = one("area");
  const summary = one("summary");
  const load = (one("load") || "asked") as Load;
  const order = one("order") ? Number(one("order")) : 100;
  const body = rest.trim();
  if (!id) problems.push("It has no id.");
  if (!area) problems.push("It has no area.");
  if (id && area && !id.startsWith(`${area}.`))
    problems.push(`Its id "${id}" doesn't start with its area, "${area}.".`);
  if (id && !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(id))
    problems.push(`Its id "${id}" isn't <area>.<name> in lowercase letters, digits and hyphens.`);
  if (folder && area && area !== folder) problems.push(`Its area is "${area}", but it is in the folder "${folder}".`);
  if (!summary) problems.push("It has no summary.");
  if (summary.length > SUMMARY_MOST)
    problems.push(`Its summary is ${summary.length} characters: at most ${SUMMARY_MOST}.`);
  if (!(load in LOADS)) problems.push(`Its load "${load}" isn't one of ${Object.keys(LOADS).join(", ")}.`);
  if (!Number.isFinite(order)) problems.push(`Its order "${one("order")}" isn't a number.`);
  if (load === "asked" && !many("asks").length)
    problems.push("It is read when asked about, so it needs asks: what a person says that it's for.");
  if (load === "offered" && !many("tools").length)
    problems.push("It is told where its tools are offered, so it needs tools.");
  if (body.length > BODY_MOST)
    problems.push(`It is ${body.length} characters: at most ${BODY_MOST}. Split it into one file an action.`);
  if (!body) problems.push("It has no body.");
  const missing = MENU_FIELDS.filter((f) => !one(f));
  const words = MENU_WORDS.filter((f) => one(f));
  const inMenu = missing.length < MENU_FIELDS.length || words.length > 0;
  if (inMenu && missing.length)
    problems.push(
      `It is in the / menu, so it needs slash, title, hint, and prompt or says: it has no ${missing.join(", ")}.`,
    );
  else if (inMenu && words.length !== 1)
    problems.push(
      "It is in the / menu, so it needs one of prompt (what to say with it) and says (what it says by itself).",
    );
  if (one("slash") && !/^[a-z]+$/.test(one("slash")))
    problems.push(`Its slash "${one("slash")}" isn't one word of lowercase letters.`);
  if (problems.length) return { problems };
  return {
    instruction: {
      id,
      area,
      summary,
      tools: many("tools"),
      asks: many("asks"),
      load,
      order,
      ...(one("owner") && { owner: one("owner") }),
      ...(inMenu && {
        menu: { slash: one("slash"), title: one("title"), hint: one("hint"), [words[0]]: one(words[0]) },
      }),
      body,
    },
  };
}

/** What is wrong across the instructions together: an id, or a name in the / menu, given twice. */
export function problemsAcross(instructions: Pick<Instruction, "id" | "menu">[]): string[] {
  const twice = (names: string[]) => [...new Set(names.filter((name, i) => names.indexOf(name) !== i))];
  return [
    ...twice(instructions.map((i) => i.id)).map((id) => `The id "${id}" is given to more than one instruction.`),
    ...twice(instructions.flatMap((i) => i.menu?.slash ?? [])).map(
      (slash) => `The / menu's "${slash}" is given to more than one instruction.`,
    ),
  ];
}
