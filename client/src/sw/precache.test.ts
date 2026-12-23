import { describe, expect, it } from "vitest";
import app from "../App.tsx?raw";
import { precacheLists, SHELL_PARTS, type BuiltFile } from "./precache";

const chunk = (fileName: string, extra: Partial<BuiltFile> = {}): BuiltFile => ({ type: "chunk", fileName, ...extra });
const asset = (fileName: string): BuiltFile => ({ type: "asset", fileName });

function bundle(files: BuiltFile[]): Record<string, BuiltFile> {
  return Object.fromEntries(files.map((f) => [f.fileName, f]));
}

const BUILD = bundle([
  chunk("assets/index.js", {
    isEntry: true,
    imports: ["assets/vendor.js"],
    viteMetadata: { importedCss: new Set(["assets/index.css"]) },
  }),
  chunk("assets/vendor.js"),
  asset("assets/index.css"),
  chunk("assets/MessagesPage.js", {
    isDynamicEntry: true,
    facadeModuleId: "/app/client/src/pages/MessagesPage.tsx",
    imports: ["assets/vendor.js", "assets/chat.js"],
    viteMetadata: { importedCss: new Set(["assets/MessagesPage.css"]) },
  }),
  chunk("assets/chat.js"),
  asset("assets/MessagesPage.css"),
  chunk("assets/AdminPage.js", { isDynamicEntry: true, facadeModuleId: "/app/client/src/pages/AdminPage.tsx" }),
  chunk("assets/PrintJobHost.js", {
    isDynamicEntry: true,
    facadeModuleId: "/app/client/src/components/frontPage/PrintJobHost.tsx",
    imports: ["assets/vendor.js", "assets/schedule.js"],
  }),
  chunk("assets/schedule.js"),
  asset("assets/figtree-latin-wght-normal-abc.woff2"),
  asset("assets/figtree-latin-ext-wght-normal-abc.woff2"),
  asset("assets/ibm-plex-mono-cyrillic-400-normal-abc.woff2"),
  asset("assets/hero.webp"),
]);

describe("precacheLists", () => {
  it("names the entry script, which a page of this build loads", () => {
    expect(precacheLists(BUILD, ["MessagesPage"]).entry).toBe("assets/index.js");
  });

  it("keeps the entry with everything it imports, its CSS and the Latin fonts as the shell", () => {
    expect(precacheLists(BUILD, ["MessagesPage"], []).shell).toEqual([
      "assets/figtree-latin-wght-normal-abc.woff2",
      "assets/index.css",
      "assets/index.js",
      "assets/vendor.js",
    ]);
  });

  it("keeps an app-wide part loaded apart from the entry in the shell: every page mounts it, offline too", () => {
    const { shell, routes } = precacheLists(BUILD, ["MessagesPage"], ["PrintJobHost"]);
    expect(shell).toEqual(expect.arrayContaining(["assets/PrintJobHost.js", "assets/schedule.js"]));
    expect(routes).not.toContain("assets/PrintJobHost.js");
  });

  it("keeps the named screens apart, without what the shell already holds", () => {
    const { routes } = precacheLists(BUILD, ["MessagesPage"]);
    expect(routes).toEqual(["assets/MessagesPage.css", "assets/MessagesPage.js", "assets/chat.js"]);
    expect(routes).not.toContain("assets/AdminPage.js");
  });

  // Rollup leaves the module out for a page whose chunk also holds what other pages share: EventPage's was
  // dropped from the installed app that way, with only a warning in the build.
  it("knows a screen by its chunk's name where the build doesn't say which module it is", () => {
    const shared = bundle([
      chunk("assets/index.js", { isEntry: true }),
      chunk("assets/EventPage.js", { isDynamicEntry: true, facadeModuleId: null, name: "EventPage" }),
    ]);
    const { routes, missing } = precacheLists(shared, ["EventPage"], []);
    expect(routes).toEqual(["assets/EventPage.js"]);
    expect(missing).toEqual([]);
  });

  it("names a screen the build has no chunk for, so a rename can't drop it silently", () => {
    expect(precacheLists(BUILD, ["MessagesPage", "GonePage"], ["PrintJobHost", "GoneHost"]).missing).toEqual([
      "GonePage",
      "GoneHost",
    ]);
  });
});

describe("the shell's parts", () => {
  it("are every lazy part the app mounts on all its pages: one left out fails an offline launch", () => {
    const lazy = [...app.matchAll(/^const (\w+) = lazyWithReload/gm)].map((m) => m[1]);
    const everywhere = lazy.filter((name) => new RegExp(`^(?!.*<Route).*<${name}\\b`, "m").test(app));
    expect(everywhere).toContain("PrintJobHost");
    expect([...SHELL_PARTS].sort()).toEqual(everywhere.sort());
  });
});
