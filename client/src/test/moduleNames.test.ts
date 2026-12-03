// @vitest-environment node
/**
 * Two modules in one folder may not share a name but for its letter case.
 *
 * An import names a module without its extension, so `./Filters` and `./filters`
 * are two files to Linux and one to a Mac or to Windows, whose file systems fold
 * case: there the second import finds the first file. CI builds on Linux and sees
 * nothing wrong, while every checkout on a laptop fails to typecheck, lint, build
 * and run the tests of whatever imports the pair.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** What an import calls a file: its name without the extension a resolver adds. A folder keeps its name. */
const moduleName = (entry: fs.Dirent) => (entry.isDirectory() ? entry.name : entry.name.replace(/\.[cm]?[jt]sx?$/, ""));

/** Each set of names in one folder that an import can only tell apart by case. */
function sharedButForCase(dir: string): string[][] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const spellings = new Map<string, Map<string, string[]>>();
  for (const entry of entries) {
    const name = moduleName(entry);
    const spelt = spellings.get(name.toLowerCase()) ?? new Map<string, string[]>();
    spelt.set(name, [...(spelt.get(name) ?? []), path.relative(SRC, path.join(dir, entry.name))]);
    spellings.set(name.toLowerCase(), spelt);
  }
  const here = Array.from(spellings.values())
    .filter((spelt) => spelt.size > 1)
    .map((spelt) => Array.from(spelt.values()).flat().sort());
  const below = entries
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => sharedButForCase(path.join(dir, entry.name)));
  return [...here, ...below];
}

describe("module names under client/src", () => {
  it("differ by more than letter case within a folder", () => {
    expect(sharedButForCase(SRC)).toEqual([]);
  });
});
