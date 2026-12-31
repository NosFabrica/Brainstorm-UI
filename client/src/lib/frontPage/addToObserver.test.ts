import { describe, expect, it } from "vitest";
import type { TaskTags } from "@/lib/scheduledTasks";
import { emptyObserverSchedule } from "./observerSchedule";
import { observerList, withObserverList } from "./readerSettings";
import { standing, withTeam } from "./addToObserver";

const teams = (...names: string[]) => withObserverList(emptyObserverSchedule(), "teams", names);

describe("adding a team to the reader's Observer", () => {
  it("goes after the ones they follow, and everything else stays as it was", () => {
    const held: TaskTags = teams("Chicago Bulls");
    const before = { ...held, private: [...held.private, ["topics", "Jazz"]] };
    const after = withTeam(before, "Benfica");
    expect(observerList(after, "teams")).toEqual(["Chicago Bulls", "Benfica"]);
    expect(observerList(after, "topics")).toEqual(["Jazz"]);
    expect(standing(before, "Benfica")).toBe("open");
    expect(standing(after, "Benfica")).toBe("added");
  });

  it("one they follow already is added, whatever its case, and adding it changes nothing", () => {
    const held = teams("BENFICA");
    expect(standing(held, "Benfica")).toBe("added");
    expect(withTeam(held, "Benfica")).toBe(held);
  });

  it("with five already there is no room, and nothing is pushed out", () => {
    const held = teams("A", "B", "C", "D", "E");
    expect(standing(held, "Benfica")).toBe("full");
    expect(withTeam(held, "Benfica")).toBe(held);
    // One of the five is still one of theirs.
    expect(standing(held, "C")).toBe("added");
  });

  it("a name longer than the Observer keeps is found again after it was cut", () => {
    const long = "A club with a very long name that goes on past forty";
    expect(standing(withTeam(emptyObserverSchedule(), long), long)).toBe("added");
  });
});
