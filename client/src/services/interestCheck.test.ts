import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetHeldSchedules } from "@/lib/frontPage/heldSchedule";

const engine = vi.hoisted(() => ({ checkInterest: vi.fn() }));
vi.mock("@/services/printEngine", () => ({ checkInterest: engine.checkInterest }));

import { checkReaderInterest } from "./interestCheck";

const A = "a".repeat(64);
const B = "b".repeat(64);

describe("checkReaderInterest (a team or a topic, checked as the reader adds it)", () => {
  beforeEach(() => {
    forgetHeldSchedules();
    engine.checkInterest.mockReset();
  });

  it("asks what a print would find, through the reader's own lens", async () => {
    engine.checkInterest.mockResolvedValue({ state: "found", posts: 12 });
    const signal = new AbortController().signal;
    expect(await checkReaderInterest(A, "Benfica", signal)).toEqual({ state: "found", posts: 12 });
    expect(engine.checkInterest).toHaveBeenCalledWith({ observer: A, name: "Benfica", signal });
  });

  it("asks once for the same words and the same reader, however they are written", async () => {
    engine.checkInterest.mockResolvedValue({ state: "quiet" });
    await checkReaderInterest(A, "Benfika");
    expect(await checkReaderInterest(A, "  BENFIKA! ")).toEqual({ state: "quiet" });
    expect(engine.checkInterest).toHaveBeenCalledTimes(1);
    // Another reader trusts other people: their answer is their own.
    await checkReaderInterest(B, "Benfika");
    expect(engine.checkInterest).toHaveBeenCalledTimes(2);
  });

  it("asks about an outlet by its site, and keeps its answer apart from a topic of the same words", async () => {
    engine.checkInterest.mockResolvedValue({ state: "found", posts: 4 });
    const signal = new AbortController().signal;
    expect(await checkReaderInterest(A, "NPR", signal, "npr.org")).toEqual({ state: "found", posts: 4 });
    expect(engine.checkInterest).toHaveBeenCalledWith({ observer: A, name: "NPR", site: "npr.org", signal });
    // Asked once for the site, whatever the outlet is called.
    await checkReaderInterest(A, "National Public Radio", signal, "npr.org");
    expect(engine.checkInterest).toHaveBeenCalledTimes(1);
    // The topic "npr org" is another question.
    await checkReaderInterest(A, "npr org", signal);
    expect(engine.checkInterest).toHaveBeenCalledTimes(2);
  });

  it("asks again after a check that couldn't be made, and after sign-out", async () => {
    engine.checkInterest.mockResolvedValueOnce({ state: "unknown" }).mockResolvedValue({ state: "found", posts: 3 });
    expect(await checkReaderInterest(A, "Jazz")).toEqual({ state: "unknown" });
    expect(await checkReaderInterest(A, "Jazz")).toEqual({ state: "found", posts: 3 });
    expect(engine.checkInterest).toHaveBeenCalledTimes(2);
    forgetHeldSchedules();
    await checkReaderInterest(A, "Jazz");
    expect(engine.checkInterest).toHaveBeenCalledTimes(3);
  });

  it("answers a name with nothing to search for without loading anything", async () => {
    expect(await checkReaderInterest(A, "!!!")).toEqual({ state: "unsearchable" });
    expect(engine.checkInterest).not.toHaveBeenCalled();
  });
});
