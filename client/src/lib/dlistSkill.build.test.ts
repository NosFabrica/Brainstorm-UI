// @vitest-environment node
/**
 * The dlist-builder skill's helper (skills/dlist-builder/scripts/dlist.mjs) run as a
 * person runs it, in plain Node, against the list module built from this commit
 * (vite.lists.config.ts): what it writes for nak to sign is what the app would publish.
 */
import { spawnSync } from "child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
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
const TEMPLATE = "https://github.com/{username}";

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
// A list that links through a URL template nobody has published yet.
const linked = () =>
  write("accounts.json", [
    {
      d: "accounts",
      tags: [
        ["names", "Account", "Accounts"],
        ["required", "username", "Username"],
        ["link", "profile", "wss://dcosl.brainstorm.world", "username", "username"],
      ],
      templates: [{ ref: "profile", name: "Profile", template: TEMPLATE }],
      example: { username: "fiatjaf" },
    },
  ]);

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
    const r = run("build", linked(), "--author", NPUB, "--out", out);
    expect(r.code).toBe(0);
    const [template] = events(path.join(out, "templates.unsigned.jsonl"));
    expect(template.kind).toBe(9999);
    expect(tag(template, "z")?.[1]).toBe(dictionaryConfig.roles["url-templates"]);
    expect(tag(template, "url-template")?.[1]).toBe(TEMPLATE);
    expect(r.out).toContain("--signed-templates");
  });

  it("writes the header pinning the template once it is published", () => {
    const signed = write("signed.jsonl", [{ id: SIGNED_TEMPLATE, kind: 9999, tags: [["url-template", TEMPLATE]] }]);
    const out = path.join(dir, "linked");
    const r = run("build", linked(), "--author", NPUB, "--out", out, "--signed-templates", signed);
    expect(r.code).toBe(0);
    const [header] = events(path.join(out, "header.unsigned.jsonl"));
    expect(tag(header, "link")?.slice(0, 2)).toEqual(["link", SIGNED_TEMPLATE]);
  });

  it("writes the header alone, previewing its example, when no items are given", () => {
    const out = path.join(dir, "header-only");
    const r = run("build", list, "--author", NPUB, "--out", out);
    expect(r.code).toBe(0);
    expect(existsSync(path.join(out, "header.unsigned.jsonl"))).toBe(true);
    expect(existsSync(path.join(out, "items.unsigned.jsonl"))).toBe(false);
    expect(readFileSync(path.join(out, "preview.html"), "utf8")).toContain("<h2>Abyssinian</h2>");
  });

  it("writes the header and items at the ids the items file gives", () => {
    const out = path.join(dir, "second");
    const r = run("build", list, "--author", NPUB, "--out", out, "--items", sample, "--concept");
    expect(r.code).toBe(0);
    const [header] = events(path.join(out, "header.unsigned.jsonl"));
    expect(header.kind).toBe(39998);
    expect(header.tags).toContainEqual(["b", `39998:${AUTHOR}:cat-breeds`, "pointer"]);
    const items = events(path.join(out, "items.unsigned.jsonl"));
    expect(items).toHaveLength(8);
    expect(items[0].tags.slice(0, 3)).toEqual([
      ["d", "neva-masquerade"],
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

describe("the dlist-items skill's helper", () => {
  const items = path.join(root, "skills", "dlist-items", "scripts");
  const OTHER = "9".repeat(64);
  // The cat breeds header as published, and the items its author already has on it.
  const published = () => {
    const out = path.join(dir, "published");
    run("build", list, "--author", NPUB, "--out", out, "--concept");
    const [header] = events(path.join(out, "header.unsigned.jsonl"));
    const z = ["z", `39998:${AUTHOR}:cat-breeds`];
    const item = (pubkey: string, d: string, name: string, more: string[][] = []) => ({
      id: `${pubkey.slice(0, 1)}${d}`.padEnd(64, "0").slice(0, 64),
      pubkey,
      kind: 39999,
      created_at: 1,
      tags: [["d", d], z, ["name", name], ...more],
    });
    return {
      header: write("header.jsonl", [{ ...header, id: "1".repeat(64), pubkey: AUTHOR, created_at: 1 }]),
      existing: write("existing.jsonl", [
        item(AUTHOR, "siamese", "Siamese", [["origin", "Thailand"]]),
        item(AUTHOR, "abyssinian", "Abyssinian"),
        item(OTHER, "manx-cat", "Manx"),
      ]),
    };
  };

  it("is the dlist-builder skill's helper, copied whole", () => {
    for (const file of ["dlist.mjs", "package.json", "lib/lists.js"])
      expect(readFileSync(path.join(items, file), "utf8"), file).toBe(
        readFileSync(path.join(skill, "scripts", file), "utf8"),
      );
  });

  it("briefs a published list: its fields, its rules, and the items already on it", () => {
    const { header, existing } = published();
    const r = run("brief", header, "--existing", existing, "--signer", NPUB, "--json");
    expect(r.code).toBe(0);
    const brief = JSON.parse(r.out);
    expect(brief.list).toBe(`39998:${AUTHOR}:cat-breeds`);
    expect(brief.sameBy).toBe("name");
    expect(brief.fields.find((f: { name: string }) => f.name === "image")).toMatchObject({
      requirement: "optional",
      roles: ["image"],
      rule: "an http(s) URL of an image",
    });
    expect(brief.existing).toMatchObject({ total: 3, yours: 2, others: 1 });
  });

  it("fits items: updates, duplicates, others' items and blocks, doubtful first, fit notes kept out of events", () => {
    const { header, existing } = published();
    const fitted = write("fitted.jsonl", [
      { d: "siamese", values: { name: "Siamese" }, fit: { from: "p. 1", fields: { name: "copied" } } },
      { d: "abby", values: { name: "abyssinian" }, fit: { from: "p. 1", fields: { name: "copied" } } },
      {
        d: "manx",
        values: { name: "Manx" },
        fit: { from: "p. 2", fields: { name: "copied" }, left: { tail: "none" } },
      },
      { d: "sphynx", values: { name: "Sphynx", colour: "pink" } },
      {
        d: "bengal",
        values: { name: "Bengal", origin: "United States" },
        fit: { from: "p. 3", doubt: "the caption may name the cat, not the breed", fields: { origin: "inferred" } },
      },
    ]);
    const out = path.join(dir, "fitted");
    const r = run("fit", header, fitted, "--existing", existing, "--signer", NPUB, "--out", out, "--json");
    expect(r.code).toBe(2);
    const report = JSON.parse(r.out);
    expect(report).toMatchObject({ read: 5, ready: 4, new: 3, updates: 1, blocked: 1, noField: { tail: 1 } });
    const codes = (d: string) =>
      report.items.find((i: { d: string }) => i.d === d).problems.map((p: { code: string }) => p.code);
    expect(codes("siamese")).toEqual(["drops-values"]);
    expect(codes("abby")).toEqual(["maybe-duplicate"]);
    expect(codes("manx")).toEqual(["listed-by-others"]);
    expect(codes("sphynx")).toContain("undeclared");
    expect(report.items.map((i: { d: string }) => i.d).slice(0, 3)).toEqual(["sphynx", "abby", "bengal"]);
    const built = events(path.join(out, "items.unsigned.jsonl"));
    expect(built).toHaveLength(4);
    expect(JSON.stringify(built)).not.toMatch(/p\. 1|caption|inferred/);
    expect(built.every((e) => tag(e, "z")?.[1] === `39998:${AUTHOR}:cat-breeds`)).toBe(true);
    expect(readFileSync(path.join(out, "preview.html"), "utf8")).toContain("Doubt: the caption may name the cat");
  });

  it("leaves out what the fitter says to, counts others' items, and fields the fitter didn't fill", () => {
    const { header, existing } = published();
    const fitted = write("left.jsonl", [
      { d: "manx", values: { name: "Manx" } },
      {
        d: "persian",
        values: { name: "Persian" },
        fit: { fields: { name: "copied" }, left: { origin: "Iran", coat: "long" } },
      },
      { d: "sphynx", values: { name: "Sphynx", colour: "pink" }, leave: "the list has no colour" },
      { d: "manx-cat", values: { name: "Manx Cat" } },
    ]);
    const out = path.join(dir, "left");
    const r = run("fit", header, fitted, "--existing", existing, "--signer", NPUB, "--out", out, "--json");
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report).toMatchObject({
      read: 4,
      ready: 3,
      new: 3,
      listedByOthers: 2,
      blocked: 0,
      leftOut: 1,
      noField: { coat: 1 },
      fieldUnused: { origin: 1 },
    });
    expect(report.items.find((i: { d: string }) => i.d === "sphynx")).toMatchObject({
      status: "left",
      leave: "the list has no colour",
    });
    const codes = (d: string) =>
      report.items.find((i: { d: string }) => i.d === d).problems.map((p: { code: string }) => p.code);
    expect(codes("manx-cat")).toEqual(["same-d-by-others"]);
    expect(codes("manx")).toEqual(["listed-by-others"]);
    expect(
      events(path.join(out, "items.unsigned.jsonl"))
        .map((e) => tag(e, "d")?.[1])
        .sort(),
    ).toEqual(["manx", "manx-cat", "persian"]);
    // The count to check against is the signer's, read through every page.
    expect(r.err).toContain(`-a ${AUTHOR} -t z=39998:${AUTHOR}:cat-breeds --paginate`);
  });

  it("writes one tag per value at a field the list's items repeat, and joins a list elsewhere", () => {
    const { header } = published();
    const existing = write("repeating.jsonl", [
      {
        id: "7".repeat(64),
        pubkey: AUTHOR,
        kind: 39999,
        created_at: 1,
        tags: [
          ["d", "egyptian-mau"],
          ["z", `39998:${AUTHOR}:cat-breeds`],
          ["name", "Egyptian Mau"],
          ["origin", "Egypt"],
          ["origin", "Italy"],
        ],
      },
    ]);
    const brief = JSON.parse(run("brief", header, "--existing", existing, "--json").out);
    expect(brief.repeats).toEqual([{ field: "origin", items: 1 }]);

    // Updating that item with fewer values says which ones the update would drop.
    const update = write("repeat-update.jsonl", [
      { d: "egyptian-mau", values: { name: "Egyptian Mau", origin: ["Egypt"] } },
    ]);
    const updated = JSON.parse(run("fit", header, update, "--existing", existing, "--signer", NPUB, "--json").out);
    expect(updated.items[0].problems).toEqual([
      expect.objectContaining({
        code: "drops-values",
        field: "origin",
        message: expect.stringContaining('origin "Italy"'),
      }),
    ]);

    const fitted = write("repeats.jsonl", [
      { d: "aegean", values: { name: "Aegean", origin: ["Greece", "Cyprus", "Greece"] } },
    ]);
    const out = path.join(dir, "repeats");
    const r = run("fit", header, fitted, "--existing", existing, "--out", out, "--json");
    expect(r.code).toBe(0);
    const report = JSON.parse(r.out);
    expect(report.repeats).toEqual(["origin"]);
    expect(report.items[0].problems.map((p: { code: string }) => p.code)).not.toContain("repeated");
    const [item] = events(path.join(out, "items.unsigned.jsonl"));
    expect(item.tags.filter((t) => t[0] === "origin")).toEqual([
      ["origin", "Greece"],
      ["origin", "Cyprus"],
    ]);

    // A list whose items don't repeat the field keeps it one value, unless the person names it.
    const { existing: plain } = published();
    const joined = path.join(dir, "joined");
    run("fit", header, fitted, "--existing", plain, "--out", joined, "--json");
    expect(events(path.join(joined, "items.unsigned.jsonl"))[0].tags.filter((t) => t[0] === "origin")).toEqual([
      ["origin", "Greece, Cyprus, Greece"],
    ]);
    const named = path.join(dir, "named");
    run("fit", header, fitted, "--existing", plain, "--repeat", "origin", "--out", named, "--json");
    expect(events(path.join(named, "items.unsigned.jsonl"))[0].tags.filter((t) => t[0] === "origin")).toHaveLength(2);
    expect(run("fit", header, fitted, "--repeat", "colour").err).toContain(
      `--repeat colour: the list doesn't declare "colour"`,
    );
  });

  it("refuses a secret key for the signer", () => {
    const { header } = published();
    const r = run("brief", header, "--signer", "nsec1qqqq");
    expect(r.code).toBe(1);
    expect(r.err).toContain("that's a secret key");
  });
});
