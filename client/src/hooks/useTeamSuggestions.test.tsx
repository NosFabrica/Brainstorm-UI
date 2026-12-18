import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useTeamListed, useTeamSuggestions } from "./useTeamSuggestions";

const AUTHOR = "a".repeat(64);
const STRANGER = "b".repeat(64);
const LIST = `39998:${AUTHOR}:sports-teams`;
const item = (pubkey: string, name: string) => ({
  pubkey,
  tags: [
    ["z", LIST],
    ["name", name],
    ["sport", "Football"],
    ["country", "Germany"],
  ],
});

const state = vi.hoisted(() => ({
  list: null as string | null,
  items: undefined as { pubkey: string; tags: string[][] }[] | undefined,
  asked: [] as string[][],
}));
vi.mock("@/config/dictionary", () => ({ observerList: () => state.list }));
vi.mock("@/hooks/useConceptItems", () => ({
  useListItems: (headers: string[]) => {
    state.asked.push(headers);
    return { data: state.items && { items: state.items, truncated: false }, isPending: !state.items };
  },
}));

beforeEach(() => {
  state.list = null;
  state.items = undefined;
  state.asked = [];
});

describe("useTeamSuggestions (the Sports Teams list, as what the Teams field offers)", () => {
  it("offers the teams the list's own author filed, by what is typed", () => {
    state.list = LIST;
    state.items = [item(AUTHOR, "Borussia Dortmund"), item(STRANGER, "Borussia Fake")];
    const { result } = renderHook(() => useTeamSuggestions());
    expect(state.asked.at(-1)).toEqual([LIST]);
    expect(result.current?.("bor")).toEqual([{ name: "Borussia Dortmund", line: "Football · Germany" }]);
  });

  it("with no list configured, or none of its items read yet, asks for nothing and offers nothing", () => {
    expect(renderHook(() => useTeamSuggestions()).result.current).toBeUndefined();
    expect(state.asked.at(-1)).toEqual([]);
    state.list = LIST;
    expect(renderHook(() => useTeamSuggestions()).result.current).toBeUndefined();
    state.items = [item(STRANGER, "Borussia Fake")];
    expect(renderHook(() => useTeamSuggestions()).result.current).toBeUndefined();
  });
});

describe("useTeamListed (whether a name is one the Sports Teams list holds)", () => {
  it("knows a team the list's own author filed, and not a stranger's or a misspelling", () => {
    state.list = LIST;
    state.items = [item(AUTHOR, "Borussia Dortmund"), item(STRANGER, "Borussia Fake")];
    const { result } = renderHook(() => useTeamListed());
    expect(result.current?.("borussia dortmund")).toBe(true);
    expect(result.current?.("Borussia Dortmnd")).toBe(false);
    expect(result.current?.("Borussia Fake")).toBe(false);
  });

  it("with no list configured, or nothing of the author's read yet, knows nothing", () => {
    expect(renderHook(() => useTeamListed()).result.current).toBeUndefined();
    state.list = LIST;
    expect(renderHook(() => useTeamListed()).result.current).toBeUndefined();
    state.items = [item(STRANGER, "Borussia Fake")];
    expect(renderHook(() => useTeamListed()).result.current).toBeUndefined();
  });
});
