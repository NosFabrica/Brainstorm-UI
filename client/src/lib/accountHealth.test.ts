import { describe, expect, it } from "vitest";
import {
  accountChecks,
  markLists,
  verdictOf,
  withTested,
  worstFirst,
  type AccountReadings,
  type HealthCheck,
} from "./accountHealth";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const DAY = 86_400_000;
const GOOD: AccountReadings = {
  compromised: false,
  flagged: false,
  backup: "done",
  profile: { name: true, picture: true, nip05: "me@a.test", nip05Status: "verified" },
  follows: 40,
  run: { status: "Success", internal_publication_status: "SUCCESS", ta_status: "success", updatedAt: NOW - DAY },
  scores: "brainstorm",
  lists: { relays: 3, "dm-inbox-relays": 1, "file-servers": 1 },
};
const of = (over: Partial<AccountReadings>) => accountChecks({ ...GOOD, ...over }, NOW);
const one = (id: string, over: Partial<AccountReadings>) => of(over).find((c) => c.id === id)!;

describe("an account's health", () => {
  it("is healthy only where everything was read and nothing is wrong", () => {
    expect(verdictOf(of({}))).toBe("healthy");
  });

  it("never calls what couldn't be read healthy, nor something to fix", () => {
    const checks = accountChecks({ backup: "elsewhere", lists: {} }, NOW);
    expect(checks.filter((c) => c.level !== "unknown").map((c) => c.id)).toEqual(["backup"]);
    expect(verdictOf(checks)).toBe("nothing-wrong-found");
    for (const key of ["compromised", "flagged", "profile", "follows", "run", "scores"] as const)
      expect(verdictOf(of({ [key]: undefined })), key).toBe("nothing-wrong-found");
  });

  it("puts a stolen, flagged or unsaved key before the rest", () => {
    expect(verdictOf(of({ compromised: true }))).toBe("urgent");
    expect(verdictOf(of({ flagged: true }))).toBe("urgent");
    expect(verdictOf(of({ backup: "download" }))).toBe("urgent");
    expect(worstFirst(of({ backup: "recovery-password", profile: null }))[0].id).toBe("backup");
  });

  it("reads each part of a run: one calculated and not published has failed, not under way", () => {
    const run = GOOD.run!;
    expect(one("run", { run: null }).level).toBe("fix");
    expect(one("run", { run: { ...run, status: "failure" } }).detail).toMatch(/calculation failed/);
    expect(one("run", { run: { ...run, ta_status: "FAILURE" } }).detail).toMatch(/publishing them failed/);
    expect(one("run", { run: { ...run, ta_status: "waiting" } })).toMatchObject({ level: "ok" });
    expect(one("run", { run: { ...run, updatedAt: NOW - 15 * DAY } })).toMatchObject({ level: "fix" });
  });

  it("leaves scores by another provider alone", () => {
    const checks = of({ scores: "elsewhere", run: null });
    expect(checks.some((c) => c.id === "run")).toBe(false);
    expect(verdictOf(checks)).toBe("healthy");
  });

  it("holds an address that names someone else against them, and one out of reach not", () => {
    const profile = GOOD.profile!;
    expect(one("nip05", { profile: { ...profile, nip05Status: "invalid" } }).level).toBe("fix");
    expect(one("nip05", { profile: { ...profile, nip05Status: "unknown" } }).level).toBe("unknown");
    expect(one("nip05", { profile: { name: true, picture: true } }).level).toBe("optional");
  });

  it("needs a relay list, and only suggests the others", () => {
    const checks = of({ lists: { relays: 0, "dm-inbox-relays": 0, "file-servers": 0 } });
    expect(checks.filter((c) => c.id.startsWith("list-")).map((c) => c.level)).toEqual(["fix", "optional", "optional"]);
  });
});

const row = (url: string, level: HealthCheck["level"], over: Partial<HealthCheck> = {}): HealthCheck => ({
  id: url,
  area: "found",
  level,
  title: url,
  detail: "",
  on: { list: "relays", url },
  ...over,
});

describe("the relays of a list", () => {
  it("are urgent only when none of them works", () => {
    expect(markLists([row("a", "fix"), row("b", "ok")]).some((c) => c.urgent)).toBe(false);
    expect(markLists([row("a", "fix"), row("b", "fix")]).every((c) => c.urgent)).toBe(true);
    expect(markLists([row("a", "fix", { on: { list: "file-servers", url: "a" } })])[0].urgent).toBeUndefined();
  });

  it("may simply go when down, where another does what they did", () => {
    const relay = (url: string, level: HealthCheck["level"], use: ("write" | "read")[], over = {}) =>
      row(url, level, { on: { list: "relays", url, use }, ...over });
    const gone = (...checks: HealthCheck[]) =>
      markLists(checks)
        .filter((c) => c.removable)
        .map((c) => c.id);
    const down = relay("a", "fix", ["write", "read"], { down: true });
    expect(gone(down, relay("b", "ok", ["write", "read"]))).toEqual(["a"]);
    expect(gone(down, relay("b", "unknown", ["write"], { untested: true }), relay("c", "ok", ["read"]))).toEqual(["a"]);
    // The only one they're answered on, the only one that works, or one that is up and refuses.
    expect(gone(down, relay("b", "ok", ["write"]))).toEqual([]);
    expect(gone(down, relay("b", "fix", ["write", "read"]), relay("c", "unknown", ["write", "read"]))).toEqual([]);
    expect(gone(relay("a", "fix", ["write"]), relay("b", "ok", ["write"]))).toEqual([]);
    const server = (url: string, over = {}) => row(url, "ok", { on: { list: "file-servers", url }, ...over });
    expect(gone(server("s", { level: "fix", down: true }), server("t"))).toEqual(["s"]);
    // Weighed anew: a mark from before doesn't stand.
    expect(gone({ ...down, removable: true })).toEqual([]);
  });

  it("keep what a test found where looking can't tell, and not where it can", () => {
    const tested = [row("a", "ok"), row("b", "ok")];
    const now = withTested([row("a", "unknown", { untested: true }), row("b", "fix")], tested);
    expect(now.map((c) => c.level)).toEqual(["ok", "fix"]);
  });

  it("drop what a test found of a list changed since, or never found out", () => {
    const look = [row("a", "unknown", { untested: true, about: ["new"] })];
    expect(withTested(look, [row("a", "fix", { about: ["old"] })])).toEqual(look);
    expect(withTested(look, [row("a", "fix", { about: ["old", "new"] })])[0].level).toBe("fix");
    expect(withTested(look, [row("a", "unknown", { untested: true, about: ["new"], detail: "Later." })])).toEqual(look);
  });
});
