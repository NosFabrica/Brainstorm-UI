import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => vi.fn(async (verb: string, hash: string) => `${verb}:${hash}`));
vi.mock("@/services/blossom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/blossom")>()),
  blossomAuth: auth,
}));
import { checkServers } from "./healthFiles";

const S = "https://files.test";
const picture = async () => new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });

function server(
  opts: { refuses?: string; keeps?: boolean; swaps?: boolean; down?: boolean; cdn?: "blocked" | "only" } = {},
) {
  const held = new Map<string, Blob>();
  const asked: string[] = [];
  const get = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? "GET";
    asked.push(method);
    if (url.startsWith("https://cdn.test/")) throw new TypeError("blocked");
    if (opts.down) throw new TypeError("failed");
    const token = (init.headers as Record<string, string> | undefined)?.Authorization?.split(":")[1] ?? "";
    if (method === "PUT") {
      const body = init.body as Blob;
      if (opts.refuses === body.type) return new Response("", { status: 415, headers: { "X-Reason": "media only" } });
      held.set(token, opts.swaps ? new Blob(["other"]) : body);
      return Response.json({ url: `${opts.cdn ? "https://cdn.test" : S}/${token}` });
    }
    const hash = url.slice(S.length + 1);
    if (method === "DELETE") {
      if (opts.keeps) return new Response("", { status: 403 });
      held.delete(hash);
      return new Response("");
    }
    if (!hash) return new Response("home");
    const blob = opts.cdn === "only" ? undefined : held.get(hash);
    return blob ? new Response(await blob.arrayBuffer()) : new Response("", { status: 404 });
  });
  return { held, asked, fetch: get as unknown as typeof fetch };
}

describe("the person's file servers", () => {
  beforeEach(() => {
    auth.mockClear();
  });

  it("are only asked whether they answer until it is pressed", async () => {
    const s = server();
    const { rows } = await checkServers({ servers: [S], send: false, fetch: s.fetch, picture });
    expect(s.asked).toEqual(["GET"]);
    expect(auth).not.toHaveBeenCalled();
    expect(rows[0]).toMatchObject({ level: "unknown", untested: true });
    const down = await checkServers({ servers: [S], send: true, fetch: server({ down: true }).fetch, picture });
    expect(down).toMatchObject({ reached: false, rows: [{ level: "fix" }] });
    expect(auth).not.toHaveBeenCalled();
  });

  it("are sent both files, which are compared and deleted", async () => {
    const s = server();
    const { rows } = await checkServers({ servers: [S], send: true, fetch: s.fetch, picture });
    expect(rows[0]).toMatchObject({ level: "ok" });
    expect(s.asked.filter((m) => m === "PUT")).toHaveLength(2);
    expect(s.held.size).toBe(0);
  });

  it("aren't blamed where the browser may not read the address they gave", async () => {
    const sent = async (cdn: "blocked" | "only") =>
      (await checkServers({ servers: [S], send: true, fetch: server({ cdn }).fetch, picture })).rows[0];
    expect(await sent("blocked")).toMatchObject({ level: "ok" });
    expect(await sent("only")).toMatchObject({ level: "unknown" });
  });

  it("aren't tested, and fail nothing else, where no picture can be made", async () => {
    const none = () => Promise.reject(new Error("no canvas"));
    const { rows, reached } = await checkServers({ servers: [S], send: true, fetch: server().fetch, picture: none });
    expect(reached).toBe(true);
    expect(rows[0].detail).toMatch(/couldn't make a picture/);
  });

  it("are fine for pictures where they refuse an encrypted file, in their words", async () => {
    const s = server({ refuses: "application/octet-stream" });
    const { rows } = await checkServers({ servers: [S], send: true, fetch: s.fetch, picture });
    expect(rows[0].level).toBe("optional");
    expect(rows[0].detail).toMatch(/Pictures work\..*media only/);
  });

  it("are told apart by a changed file, one left behind, and a signer that said no", async () => {
    const swaps = await checkServers({ servers: [S], send: true, fetch: server({ swaps: true }).fetch, picture });
    expect(swaps.rows[0]).toMatchObject({ level: "fix" });
    const keeps = await checkServers({ servers: [S], send: true, fetch: server({ keeps: true }).fetch, picture });
    expect(keeps.rows[0].detail).toMatch(/test file is still there/);
    auth.mockRejectedValueOnce(new Error("no"));
    const s = server();
    const unsigned = await checkServers({ servers: [S], send: true, fetch: s.fetch, picture });
    expect(unsigned.rows[0]).toMatchObject({ level: "unknown" });
    expect(s.asked).not.toContain("PUT");
  });
});
