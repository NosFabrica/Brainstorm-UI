// @vitest-environment jsdom
/** Score tuning over the API: what an account may tune, its weights and its algorithm. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { stubAccount } from "@/test/accountStub";

const active = vi.hoisted(() => ({ account: undefined as unknown }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => active.account }));

import { apiClient } from "@/services/api";
import { WeightErrors } from "@/services/api/graperank";

function mockFetch(response: Partial<Response> & { json?: () => Promise<unknown> }) {
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, ...response });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const PRESETS = {
  code: 200,
  data: {
    presets: [],
    custom: { id: "CUSTOM", params: { rigor: 0.9 } },
    canTune: true,
    algorithm: "graperank",
    algorithms: [{ name: "graperank", label: "GrapeRank", explanation: "The standard scoring." }],
    defaults: { rigor: 0.5 },
    paramsSchema: {
      properties: {
        rigor: { title: "Rigor", description: "How much evidence it takes.", minimum: 0, maximum: 1 },
      },
    },
  },
};

describe("score tuning API", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    active.account = undefined;
  });

  it("reads what the account may tune, with each weight's label, explanation and range", async () => {
    active.account = stubAccount("session-token");
    const fetchMock = mockFetch({ json: async () => PRESETS });

    const tuning = await apiClient.getScoreTuning();

    expect(new URL((fetchMock.mock.calls[0] as [string])[0]).pathname).toBe("/user/graperank/presets");
    expect(tuning).toEqual({
      canTune: true,
      algorithm: "graperank",
      algorithms: [{ name: "graperank", label: "GrapeRank", explanation: "The standard scoring." }],
      defaults: { rigor: 0.5 },
      custom: { rigor: 0.9 },
      params: [{ name: "rigor", label: "Rigor", explanation: "How much evidence it takes.", min: 0, max: 1 }],
    });
  });

  it("treats a server that says nothing about tuning as no tuning", async () => {
    active.account = stubAccount("session-token");
    mockFetch({ json: async () => ({ code: 200, data: { presets: [], custom: null } }) });

    const tuning = await apiClient.getScoreTuning();

    expect(tuning.canTune).toBe(false);
    expect(tuning.params).toEqual([]);
    expect(tuning.custom).toBeNull();
  });

  it("saves the weights", async () => {
    active.account = stubAccount("session-token");
    const fetchMock = mockFetch({ status: 204 });

    await apiClient.saveCustomWeights({ rigor: 0.7 });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/user/graperank/preset/custom");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ rigor: 0.7 });
  });

  it("names the fields the server refused", async () => {
    active.account = stubAccount("session-token");
    mockFetch({
      ok: false,
      status: 422,
      json: async () => ({
        detail: [{ loc: ["body", "rigor"], msg: "Input should be less than or equal to 1" }],
      }),
    });

    const error = await apiClient.saveCustomWeights({ rigor: 1.5 }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(WeightErrors);
    expect((error as WeightErrors).fields).toEqual({ rigor: "Input should be less than or equal to 1" });
  });

  it("chooses an algorithm", async () => {
    active.account = stubAccount("session-token");
    const fetchMock = mockFetch({ json: async () => ({ code: 200, data: { algorithm: "graperank_jacobi" } }) });

    await apiClient.setScoreAlgorithm("graperank_jacobi");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(new URL(url).pathname).toBe("/user/score-algorithm");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ algorithm: "graperank_jacobi" });
  });
});
