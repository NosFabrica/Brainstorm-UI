// @vitest-environment node
/**
 * The dlist-builder skill's helper (skills/dlist-builder/scripts/dlist.mjs) run as a
 * person runs it, in plain Node, against the list module built from this commit
 * (vite.lists.config.ts): what it writes for nak to sign is what the app would publish.
 */
import { spawnSync } from "child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build } from "vite";
import dictionaryConfig from "@/config/dictionary.config.json";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const skill = path.join(root, "skills", "dlist-builder");
const dir = mkdtempSync(path.join(tmpdir(), "dlist-skill-"));
const cli = path.join(dir, "dlist.mjs");

const AUTHOR = "2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331";
const NPUB = "npub19ma2w9dmk3kat0nt0k5dwuqzvmg3va9ezwup0zkakhpwv0vcwvcsg8axkl";
const COMMUNITY = `39998:${"8".repeat(64)}:cat-breed`;
const SIGNED_TEMPLATE = "5".repeat(64);
const list = path.join(skill, "examples", "cat-breeds", "cat-breeds.list.json");
const sample = path.join(skill, "examples", "cat-breeds", "cat-breeds.items.sample.jsonl");

const run = (...args: string[]) => {
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const write = (name: string, lines: unknown[]) => {
  const file = path.join(dir, name);
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return file;
};
const events = (file: string) =>
  readFileSync(file, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { kind: number; tags: string[][] });
const tag = (ev: { tags: string[][] }, name: string) => ev.tags.find((t) => t[0] === name);

beforeAll(async () => {
  await build({
    configFile: path.join(root, "vite.lists.config.ts"),
    logLevel: "silent",
    build: { outDir: path.join(dir, "lib") },
  });
  copyFileSync(path.join(skill, "scripts", "dlist.mjs"), cli);
}, 60_000);

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the dlist-builder skill's helper", () => {
  it("checks the example and reads its items as the app would", () => {
    const r = run("check", list, "--items", sample);
    expect(r.code).toBe(0);
    expect(r.out).toContain("Items: 8 read, 8 drafted, 0 blocked");
    expect(r.out).toContain('"Neva Masquerade" — colorpoint sister breed of the Siberian cat [image, link]');
  });

  it("stops at a new URL template, writing it for nak to publish before the list", () => {
    const out = path.join(dir, "first");
    const r = run("build", list, "--author", NPUB, "--out", out, "--items", sample);
    expect(r.code).toBe(0);
    const [template] = events(path.join(out, "templates.unsigned.jsonl"));
    expect(template.kind).toBe(9999);
    expect(tag(template, "z")?.[1]).toBe(dictionaryConfig.roles["url-templates"]);
    expect(tag(template, "url-template")?.[1]).toBe("https://www.wikidata.org/wiki/{id}");
    expect(r.out).toContain("--signed-templates");
  });

  it("writes the header pinning the published template, and items at their source's ids", () => {
    const signed = write("signed.jsonl", [
      { id: SIGNED_TEMPLATE, kind: 9999, tags: [["url-template", "https://www.wikidata.org/wiki/{id}"]] },
    ]);
    const out = path.join(dir, "second");
    const r = run(
      "build",
      list,
      "--author",
      NPUB,
      "--out",
      out,
      "--items",
      sample,
      "--signed-templates",
      signed,
      "--concept",
    );
    expect(r.code).toBe(0);
    const [header] = events(path.join(out, "header.unsigned.jsonl"));
    expect(header.kind).toBe(39998);
    expect(tag(header, "link")?.slice(0, 2)).toEqual(["link", SIGNED_TEMPLATE]);
    expect(header.tags).toContainEqual(["b", `39998:${AUTHOR}:cat-breeds`, "pointer"]);
    expect(header.tags).toContainEqual(["r", "https://creativecommons.org/publicdomain/zero/1.0/"]);
    const items = events(path.join(out, "items.unsigned.jsonl"));
    expect(items).toHaveLength(8);
    expect(items[0].tags.slice(0, 3)).toEqual([
      ["d", "wikidata-q42599"],
      ["z", `39998:${AUTHOR}:cat-breeds`],
      ["name", "Neva Masquerade"],
    ]);
    expect(readFileSync(path.join(out, "preview.html"), "utf8")).toContain("<h2>Neva Masquerade</h2>");
  });

  it("files a version's items under the list it is a version of", () => {
    const headers = write("headers.jsonl", [
      {
        id: "1".repeat(64),
        pubkey: "8".repeat(64),
        kind: 39998,
        created_at: 1,
        tags: [
          ["d", "cat-breed"],
          ["names", "cat breed", "cat breeds"],
        ],
      },
    ]);
    const signed = write("signed2.jsonl", [
      { id: SIGNED_TEMPLATE, kind: 9999, tags: [["url-template", "https://www.wikidata.org/wiki/{id}"]] },
    ]);
    const out = path.join(dir, "version");
    const r = run(
      "build",
      list,
      "--author",
      NPUB,
      "--out",
      out,
      "--items",
      sample,
      "--signed-templates",
      signed,
      "--version-of",
      COMMUNITY,
      "--headers",
      headers,
    );
    expect(r.code).toBe(0);
    expect(r.err).toContain('should reuse the d of the list it\'s a version of ("cat-breed")');
    const [header] = events(path.join(out, "header.unsigned.jsonl"));
    expect(header.tags.filter((t) => t[0] === "b")).toEqual([["b", COMMUNITY, "pointer"]]);
    expect(tag(events(path.join(out, "items.unsigned.jsonl"))[0], "z")?.[1]).toBe(COMMUNITY);
  });

  it("blocks an item with a field the list doesn't declare, or another item's d, and puts a place at its cells", () => {
    const places = write("places.json", [
      {
        d: "places",
        tags: [
          ["names", "Place", "Places"],
          ["required", "name", "Name"],
          ["optional", "g", "Where"],
          ["display", "location", "g"],
        ],
      },
    ]);
    const items = write("places.jsonl", [
      { d: "osm-node-1", values: { name: "Café" }, at: { lat: 40.7128, lon: -74.006 } },
      { d: "osm-node-1", values: { name: "Café again" } },
      { d: "osm-node-2", values: { name: "Bar", stars: 5 } },
    ]);
    const out = path.join(dir, "places");
    const r = run("build", places, "--author", NPUB, "--out", out, "--items", items);
    expect(r.out).toContain("Items: 3 read, 1 drafted, 2 blocked");
    const [cafe] = events(path.join(out, "items.unsigned.jsonl"));
    expect(cafe.tags.filter((t) => t[0] === "g").map((t) => t[1])).toEqual(["dr5regw3p", "dr5reg", "dr5re", "dr5r"]);
  });

  it("refuses a secret key", () => {
    const r = run("build", list, "--author", "nsec1qqqq", "--out", path.join(dir, "x"));
    expect(r.code).toBe(1);
    expect(r.err).toContain("that's a secret key");
  });
});
