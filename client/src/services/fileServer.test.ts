/** Files sent to the server that checks them, and to no other. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeXhr } from "@/test/fakeXhr";

const h = vi.hoisted(() => ({
  server: "https://files.test" as string | null,
  leave: vi.fn(),
  leaveToDelete: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/config/featureFlags", () => ({
  get PHOTO_SERVER() {
    return h.server;
  },
}));
vi.mock("@/services/blossom", () => ({
  sha256Hex: async (blob: Blob) => `hash of ${await blob.text()}`,
  uploadAuth: h.leave,
  blossomAuth: h.leaveToDelete,
}));
vi.mock("@/accounts/signing", () => ({ signingFailure: () => ({ success: false, error: "Signing was declined." }) }));

import { deleteFiles, leaveToSend, sendFile } from "./fileServer";

const film = new Blob(["film"], { type: "video/mp4" });
const send = (more: Partial<Parameters<typeof sendFile>[1]> = {}) =>
  sendFile(film, { leave: "Nostr abc", what: "video", ...more });

beforeEach(() => {
  h.server = "https://files.test";
  h.leave.mockReset().mockResolvedValue("Nostr abc");
  h.leaveToDelete.mockReset().mockResolvedValue("Nostr del");
  h.fetch.mockReset().mockResolvedValue(new Response(""));
  vi.stubGlobal("fetch", h.fetch);
  FakeXhr.begin();
});

describe("leave to send", () => {
  it("is asked for once for all of them, for that server alone", async () => {
    const still = new Blob(["still"]);
    expect(await leaveToSend([film, still], "Upload a video")).toEqual({
      leave: "Nostr abc",
      hashes: ["hash of film", "hash of still"],
    });
    expect(h.leave.mock.calls).toEqual([[["hash of film", "hash of still"], "Upload a video", ["https://files.test"]]]);
  });
  it("isn't asked for while no server checks them", async () => {
    h.server = null;
    await expect(leaveToSend([film], "Upload")).rejects.toThrow("You can't add files yet.");
    expect(h.leave).not.toHaveBeenCalled();
  });
  it("says so where the signer turned it down", async () => {
    h.leave.mockRejectedValue(new Error("no"));
    await expect(leaveToSend([film], "Upload")).rejects.toThrow("Signing was declined.");
  });
});

describe("sending one", () => {
  it("says how far it is, and where it is once it is there", async () => {
    const far = vi.fn();
    const sent = send({ onFar: far });
    const [asked] = FakeXhr.all;
    expect([asked.method, asked.url, asked.sent, asked.headers]).toEqual([
      "PUT",
      "https://files.test/upload",
      film,
      { Authorization: "Nostr abc", "Content-Type": "video/mp4" },
    ]);
    asked.progress(25, 100);
    asked.answer(200, { url: "https://files.test/aa.mp4" });
    expect(await sent).toBe("https://files.test/aa.mp4");
    expect(far.mock.calls).toEqual([[0.25]]);
  });

  it.each([
    [413, {}, {}, "That video is too large for the file server."],
    [403, {}, { "X-Reason": "Not allowed" }, "This video wasn't accepted: Not allowed"],
    [400, {}, {}, "This video wasn't accepted."],
    [500, {}, {}, "The file server isn't working right now. Try again shortly."],
    [200, { url: "javascript:alert(1)" }, {}, "The file server isn't working right now. Try again shortly."],
    [200, "not JSON", {}, "The file server isn't working right now. Try again shortly."],
  ])("says why where it wasn't taken (%i), and tries nowhere else", async (status, said, headers, why) => {
    const sent = send();
    FakeXhr.all[0].answer(status, said, headers);
    await expect(sent).rejects.toThrow(why);
    expect(FakeXhr.all).toHaveLength(1);
  });

  it("says so where it can't be reached, and stops when told to", async () => {
    const lost = send();
    FakeXhr.all[0].fail();
    await expect(lost).rejects.toThrow("Couldn't reach the file server. Try again.");
    const stop = new AbortController();
    const stopped = send({ signal: stop.signal });
    stop.abort();
    await expect(stopped).rejects.toThrow();
    expect(FakeXhr.all[1].aborted).toBe(true);
  });
});

describe("deleting", () => {
  it("asks once for all of them, by their names on the server", async () => {
    expect(await deleteFiles(["aa", "bb"])).toBe(true);
    expect(h.leaveToDelete.mock.calls).toEqual([["delete", ["aa", "bb"], "Delete 2 files", ["https://files.test"]]]);
    expect(h.fetch.mock.calls).toEqual([
      ["https://files.test/aa", { method: "DELETE", headers: { Authorization: "Nostr del" } }],
      ["https://files.test/bb", { method: "DELETE", headers: { Authorization: "Nostr del" } }],
    ]);
  });
  it("says whether they went; one that was gone already did", async () => {
    h.fetch.mockResolvedValue(new Response("", { status: 404 }));
    expect(await deleteFiles(["aa"])).toBe(true);
    h.fetch.mockResolvedValue(new Response("", { status: 500 }));
    expect(await deleteFiles(["aa"])).toBe(false);
    h.leaveToDelete.mockRejectedValue(new Error("no"));
    expect(await deleteFiles(["aa"])).toBe(false);
    expect(await deleteFiles([])).toBe(true);
  });
});
