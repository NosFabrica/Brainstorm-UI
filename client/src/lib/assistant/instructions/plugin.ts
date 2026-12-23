/**
 * The build's side of the Assistant's instructions, its skills: every markdown file under
 * `brainstorm-assistant-skills/`, at the top of the repo, read, checked (./format) and served to the
 * app as two kinds of module.
 *
 * - `virtual:assistant-instructions`: every instruction's front matter (the index the browser
 *   searches before a turn), the bodies told on every call (`always`, `offered`), and a loader per
 *   area for the rest.
 * - `virtual:assistant-instructions/area/<area>`: the bodies of an area's instructions that are
 *   read when asked about, or by the app itself, loaded the first time one of them is.
 *
 * So what a page loads grows with the instructions' summaries, not their bodies. A file that is
 * wrong fails the build, and the dev server says what is wrong with it.
 *
 * Runs in node, from vite.config.ts and vitest.config.ts: it imports nothing of the app's.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import type { Plugin, ViteDevServer } from "vite";
import { parseInstruction, problemsAcross, type Instruction } from "./format";

const INDEX = "virtual:assistant-instructions";
const AREA = `${INDEX}/area/`;
const RESOLVED = `\0${INDEX}`;

/** Where the skills are kept: a folder of their own, apart from the app's code and the coding agents' skills. */
export const SKILLS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../brainstorm-assistant-skills",
);

/** Every instruction file under `root`, by its path, and its folder. */
function files(root: string): { file: string; folder: string }[] {
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((dir) =>
      fs
        .readdirSync(path.join(root, dir.name))
        .filter((name) => name.endsWith(".md") && name !== "README.md")
        .map((name) => ({ file: path.join(root, dir.name, name), folder: dir.name })),
    )
    .sort((a, b) => a.file.localeCompare(b.file));
}

/** Every instruction under `root`, read and checked: a file that is wrong throws, with what is wrong. */
export function readInstructions(root = SKILLS_DIR): Instruction[] {
  const problems: string[] = [];
  const read = files(root).flatMap(({ file, folder }) => {
    const parsed = parseInstruction(fs.readFileSync(file, "utf8"), folder);
    if ("problems" in parsed) {
      problems.push(...parsed.problems.map((p) => `${path.relative(root, file)}: ${p}`));
      return [];
    }
    return [parsed.instruction];
  });
  problems.push(...problemsAcross(read));
  if (problems.length) throw new Error(`The Assistant's instructions have problems:\n- ${problems.join("\n- ")}`);
  return read;
}

const told = (i: Instruction) => i.load === "always" || i.load === "offered";

export function assistantInstructions(root = SKILLS_DIR): Plugin {
  let server: ViteDevServer | undefined;
  const reload = (file: string) => {
    if (!server || !file.startsWith(root) || !file.endsWith(".md")) return;
    const graph = server.moduleGraph;
    for (const mod of graph.idToModuleMap.values()) if (mod.id?.startsWith(RESOLVED)) graph.invalidateModule(mod);
    server.ws.send({ type: "full-reload" });
  };
  return {
    name: "assistant-instructions",
    configureServer(dev) {
      server = dev;
      dev.watcher.add(root);
      for (const event of ["add", "change", "unlink"] as const) dev.watcher.on(event, reload);
    },
    resolveId(id) {
      return id === INDEX || id.startsWith(AREA) ? `\0${id}` : null;
    },
    load(id) {
      if (!id.startsWith(RESOLVED)) return null;
      const all = readInstructions(root);
      for (const { file } of files(root)) this.addWatchFile(file);
      if (id === RESOLVED) {
        const index = all.map(({ body: _body, ...meta }) => meta);
        const bodies = Object.fromEntries(all.filter(told).map((i) => [i.id, i.body]));
        const areas = [...new Set(all.filter((i) => !told(i)).map((i) => i.area))].sort();
        return [
          `export const INDEX = ${JSON.stringify(index)};`,
          `export const BODIES = ${JSON.stringify(bodies)};`,
          `export const AREAS = {${areas
            .map((a) => `${JSON.stringify(a)}: () => import(${JSON.stringify(`${AREA}${a}`)})`)
            .join(", ")}};`,
        ].join("\n");
      }
      const area = id.slice(`\0${AREA}`.length);
      const bodies = Object.fromEntries(all.filter((i) => i.area === area && !told(i)).map((i) => [i.id, i.body]));
      return `export default ${JSON.stringify(bodies)};`;
    },
  };
}
