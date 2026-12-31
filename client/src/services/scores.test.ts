import { afterEach, describe, expect, it, vi } from "vitest";
import { SCORED_LEAGUES } from "@/config/scores";
import { ASKED, SEASON } from "@/test/openLigaDb";
import { fetchSeason, scoresFor } from "./scores";

const [PL] = SCORED_LEAGUES;
const answers = (body: string, init: ResponseInit = {}) => {
  const asked = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, init));
  vi.stubGlobal("fetch", asked);
  return asked;
};
const DATE = "Wed, 30 Dec 2026 03:09:00 GMT";
afterEach(() => vi.unstubAllGlobals());

describe("a league's season", () => {
  it("is asked of our own origin, and says when the source was asked", async () => {
    const asked = answers(JSON.stringify(SEASON), { headers: { "X-Asked-At": DATE } });
    const season = await fetchSeason(PL, ASKED);
    expect(asked.mock.calls[0][0]).toBe("/openligadb/pl/2026");
    expect(season?.matches).toHaveLength(380);
    expect(season?.askedAt).toBe(ASKED);
  });

  it("claims no time when the answer doesn't give one", async () => {
    answers(JSON.stringify(SEASON));
    expect((await fetchSeason(PL, ASKED))?.askedAt).toBeNull();
  });

  it("is none when the source is down, answers something else, or can't be reached", async () => {
    answers("busy", { status: 503 });
    expect(await fetchSeason(PL, ASKED)).toBeNull();
    // The APK has no such address: it answers with the app's own page.
    answers("<!doctype html><html></html>");
    expect(await fetchSeason(PL, ASKED)).toBeNull();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
    expect(await fetchSeason(PL, ASKED)).toBeNull();
  });
});

describe("the scores for a reader's teams", () => {
  it("asks once for a league, whichever of its teams they follow, and names none of them", async () => {
    const asked = answers(JSON.stringify(SEASON));
    const scores = await scoresFor(["Liverpool", "Benfica", "Arsenal"], ASKED);
    expect(asked.mock.calls.map(([url]) => url)).toEqual(["/openligadb/pl/2026"]);
    expect(scores.map((s) => s.team.name)).toEqual(["Liverpool", "Arsenal"]);
    expect(scores[0].season.league).toBe(PL);
  });

  it("asks nothing for teams in no covered league, and gives none when the source doesn't answer", async () => {
    const asked = answers("busy", { status: 503 });
    expect(await scoresFor(["Benfica"], ASKED)).toEqual([]);
    expect(asked).not.toHaveBeenCalled();
    expect(await scoresFor(["Liverpool"], ASKED)).toEqual([]);
  });

  it("a print that is stopped stops the asking", async () => {
    let given: AbortSignal | null | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        given = init?.signal;
        return new Promise((_, reject) => given?.addEventListener("abort", () => reject(new Error("stopped"))));
      }),
    );
    const stop = new AbortController();
    const asking = scoresFor(["Liverpool"], ASKED, stop.signal);
    stop.abort();
    expect(await asking).toEqual([]);
    expect(given?.aborted).toBe(true);
  });
});
