// @vitest-environment jsdom
/** Files on their way into a post: made ready, signed for once, sent, and kept with it. */
import { waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepPostDraft, postDraft } from "@/lib/postDrafts";

const h = vi.hoisted(() => ({
  active: "a".repeat(64),
  make: vi.fn(),
  leave: vi.fn(),
  send: vi.fn(),
  remove: vi.fn(async () => true),
}));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => ({ pubkey: h.active }) }));
vi.mock("@/services/postFiles", () => ({ makeFile: h.make }));
vi.mock("@/services/fileServer", () => ({ leaveToSend: h.leave, sendFile: h.send, deleteFiles: h.remove }));

import { addFiles, comingOf, letGoOf, shownAt, stopFile, stopFiles, tryAgain } from "./postUploads";

const me = "a".repeat(64);
const pic = (name: string) => new File([name], name, { type: "image/jpeg" });
const kept = (id: string) => postDraft(me, id)?.files ?? [];
let n = 0;
/** A draft of its own for each test, as what is on its way outlives the page. */
let id = "";

beforeEach(() => {
  localStorage.clear();
  id = `draft${++n}`;
  h.active = me;
  URL.createObjectURL = (blob) => `blob:${(blob as File).name}`;
  URL.revokeObjectURL = vi.fn();
  h.make.mockReset().mockImplementation(async (file: File, kind: string) => ({
    kind,
    blob: file,
    type: file.type,
    size: { w: 4, h: 3 },
  }));
  h.leave
    .mockReset()
    .mockImplementation(async (files: File[]) => ({ leave: "yes", hashes: files.map((f) => `#${f.name}`) }));
  h.send.mockReset().mockImplementation(async (file: File) => `https://files.test/${file.name}`);
  h.remove.mockClear();
});

describe("adding files", () => {
  it("signs once for all of them, and keeps each with the draft in the order they were picked", async () => {
    addFiles(me, { id, as: () => "photos" }, [pic("one"), pic("two")]);
    expect(comingOf(id).map((c) => [c.name, c.kind, c.stage, c.preview])).toEqual([
      ["one", "photo", "making", "blob:one"],
      ["two", "photo", "making", "blob:two"],
    ]);
    await waitFor(() => expect(comingOf(id)).toEqual([]));
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(h.leave.mock.calls[0][1]).toBe("Upload 2 photos");
    expect(postDraft(me, id)).toMatchObject({ as: "photos", text: "" });
    expect(kept(id)).toEqual([
      { kind: "photo", url: "https://files.test/one", type: "image/jpeg", hash: "#one", alt: "", size: { w: 4, h: 3 } },
      { kind: "photo", url: "https://files.test/two", type: "image/jpeg", hash: "#two", alt: "", size: { w: 4, h: 3 } },
    ]);
    // Drawn from the device's own copy, with nothing to load again.
    expect(shownAt("https://files.test/one")).toBe("blob:one");
    expect(shownAt("https://files.test/other")).toBe("https://files.test/other");
  });

  it("sends a video's still with it, under the same signature", async () => {
    const still = pic("still");
    h.make.mockResolvedValue({ kind: "video", blob: pic("film"), type: "video/mp4", secs: 48, still });
    addFiles(me, { id }, [new File(["x"], "film.mp4", { type: "video/mp4" })]);
    await waitFor(() => expect(kept(id)).toHaveLength(1));
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(h.leave.mock.calls[0][1]).toBe("Upload a video");
    expect(kept(id)[0]).toMatchObject({ secs: 48, cover: { url: "https://files.test/still", hash: "#still" } });
  });

  it("keeps the words typed meanwhile", async () => {
    let made: (v: object) => void;
    h.make.mockReturnValue(new Promise((done) => (made = done)));
    addFiles(me, { id }, [pic("one")]);
    keepPostDraft(me, { id, text: "Typed since", people: [] });
    made!({ kind: "photo", blob: pic("one"), type: "image/jpeg" });
    await waitFor(() => expect(kept(id)).toHaveLength(1));
    expect(postDraft(me, id)?.text).toBe("Typed since");
  });

  it("says why one couldn't be added while the others are, and tries it again when asked", async () => {
    h.make.mockRejectedValueOnce(new Error("This browser can't open that photo."));
    addFiles(me, { id }, [pic("bad"), pic("good")]);
    await waitFor(() => expect(kept(id)).toHaveLength(1));
    expect(comingOf(id)).toMatchObject([{ name: "bad", stage: "failed", why: "This browser can't open that photo." }]);
    tryAgain(me, { id });
    await waitFor(() => expect(kept(id)).toHaveLength(2));
    expect(comingOf(id)).toEqual([]);
  });

  it("sends nothing where the signer said no, or another account is in use by then", async () => {
    h.leave.mockRejectedValueOnce(new Error("Signing was declined."));
    addFiles(me, { id }, [pic("one")]);
    await waitFor(() => expect(comingOf(id)[0].why).toBe("Signing was declined."));
    h.active = "b".repeat(64);
    tryAgain(me, { id });
    await waitFor(() => expect(comingOf(id)[0].why).toMatch(/another account/i));
    expect(h.leave).toHaveBeenCalledTimes(1);
    expect(h.send).not.toHaveBeenCalled();
    stopFiles(id);
  });
});

describe("stopping", () => {
  it("lets go of one on its way, and never keeps it after", async () => {
    let went: (url: string) => void;
    h.send.mockReturnValueOnce(new Promise((done) => (went = done)));
    addFiles(me, { id }, [pic("one"), pic("two")]);
    await waitFor(() => expect(comingOf(id)[0].stage).toBe("sending"));
    stopFile(id, comingOf(id)[0].id);
    expect(h.send.mock.calls[0][1].signal.aborted).toBe(true);
    went!("https://files.test/one");
    await waitFor(() => expect(kept(id).map((f) => f.hash)).toEqual(["#two"]));
    // It got there all the same.
    expect(h.remove).toHaveBeenCalledWith(["#one"]);
  });
});

describe("letting go of what was sent", () => {
  const file = (hash: string, more = {}) => ({
    kind: "photo" as const,
    url: `https://files.test/${hash}`,
    type: "image/jpeg",
    hash,
    alt: "",
    ...more,
  });
  it("asks the server to delete it and its still, but not what another draft still has", () => {
    keepPostDraft(me, { id: "other", text: "", people: [], files: [file("shared")] });
    letGoOf(me, [file("shared"), file("mine", { cover: { url: "u", hash: "still" } })]);
    expect(h.remove.mock.calls).toEqual([[["mine", "still"]]]);
  });
  it("asks for nothing where there is nothing to delete", () => {
    letGoOf(me, []);
    expect(h.remove).not.toHaveBeenCalled();
  });
  it("takes a video's place with the next one, and lets the last one go", async () => {
    keepPostDraft(me, { id, text: "", people: [], files: [file("old", { kind: "video" })] });
    addFiles(me, { id }, [new File(["x"], "new", { type: "video/mp4" })]);
    await waitFor(() => expect(kept(id).map((f) => f.hash)).toEqual(["#new"]));
    expect(h.remove).toHaveBeenCalledWith(["old"]);
  });
});
