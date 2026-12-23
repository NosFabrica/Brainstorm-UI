/**
 * The person's own file servers (BUD-03), asked whether they answer and, only when the person pressed
 * for it (`send`), sent two tiny files: a picture, and bytes nobody can read, as an attachment to a
 * private message is. Each is fetched back, compared, and deleted (lib/relayHealth judges).
 */
import type { BrainstormAccount } from "@/accounts/metadata";
import type { HealthCheck } from "@/lib/accountHealth";
import { inTurn } from "@/lib/inTurn";
import { serverRow, type FilesSent, type FileTook } from "@/lib/relayHealth";
import { blossomAuth, sha256Hex } from "@/services/blossom";

const WAIT_MS = 12_000;
const AT_ONCE = 4;

export interface ServersAsked {
  servers: string[];
  send: boolean;
  account?: BrainstormAccount;
  /** One signature at a time, among all that are asking (services/assistant/health). */
  signing?: <T>(sign: () => Promise<T>) => Promise<T>;
  /** Test seams. */
  fetch?: typeof fetch;
  picture?: () => Promise<Blob>;
}

/** Any answer at all: a page of another site can't always read it, and needn't. */
async function answers(server: string, get: typeof fetch): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await get(server, { method: "GET", mode: "no-cors", cache: "no-store", signal: AbortSignal.timeout(WAIT_MS) });
      return true;
    } catch {
      // Asked once more.
    }
  }
  return false;
}

/** A few random dots: no two tests make the same file, so none deletes a file someone else keeps there. */
async function drawPicture(): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 8;
  const on = canvas.getContext("2d");
  if (!on) throw new Error("no canvas");
  const image = on.createImageData(8, 8);
  crypto.getRandomValues(image.data);
  for (let i = 3; i < image.data.length; i += 4) image.data[i] = 255;
  on.putImageData(image, 0, 0);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture"))), "image/png"),
  );
}

const sealedFile = () => new Blob([crypto.getRandomValues(new Uint8Array(256))], { type: "application/octet-stream" });

interface TestFile {
  blob: Blob;
  hash: string;
  upload: string;
  delete: string;
}

/** Where it says it put the file, if that is somewhere a page may fetch, and where the spec has it. */
function whereIs(server: string, hash: string, said: unknown): string[] {
  const spec = `${server}/${hash}`;
  try {
    const url = new URL(String((said as { url?: unknown } | null)?.url ?? ""));
    if (url.protocol === "https:") return [...new Set([url.toString(), spec])];
  } catch {
    // It said nothing usable.
  }
  return [spec];
}

/** The file fetched back. A read that fails without an answer is the browser's or the network's, not a lost file. */
async function readBack(urls: string[], hash: string, get: typeof fetch): Promise<FileTook> {
  let took: FileTook = { is: "lost" };
  for (const url of urls) {
    try {
      const back = await get(url, { cache: "no-store", signal: AbortSignal.timeout(WAIT_MS) });
      if (!back.ok) continue;
      if ((await sha256Hex(await back.blob())) === hash) return { is: "yes" };
      took = { is: "changed" };
    } catch {
      if (took.is === "lost") took = { is: "unread" };
    }
  }
  return took;
}

async function tryFile(server: string, file: TestFile, get: typeof fetch): Promise<{ took: FileTook; left: boolean }> {
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2 && !response; attempt++) {
    response = await get(`${server}/upload`, {
      method: "PUT",
      headers: { Authorization: file.upload, "Content-Type": file.blob.type },
      body: file.blob,
      signal: AbortSignal.timeout(WAIT_MS),
    }).catch(() => null);
  }
  const drop = async () => {
    const gone = await get(`${server}/${file.hash}`, {
      method: "DELETE",
      headers: { Authorization: file.delete },
      signal: AbortSignal.timeout(WAIT_MS),
    }).catch(() => null);
    return !!gone && (gone.ok || gone.status === 404);
  };
  if (!response) {
    // It may have landed all the same.
    await drop();
    return { took: { is: "silent" }, left: false };
  }
  if (!response.ok) {
    const why = response.headers.get("X-Reason") || `error ${response.status}`;
    return { took: { is: "no", why }, left: false };
  }
  const said: unknown = await response.json().catch(() => null);
  const took = await readBack(whereIs(server, file.hash, said), file.hash, get);
  return { took, left: !(await drop()) };
}

/** Each file, and leave to put it there and take it away again: all signed before anything is sent. */
async function testFiles(
  ask: ServersAsked,
): Promise<{ picture: TestFile; sealed: TestFile } | "unsigned" | "no-picture"> {
  const signing = ask.signing ?? ((sign) => sign());
  const signed = async (blob: Blob): Promise<TestFile> => {
    const hash = await sha256Hex(blob);
    return {
      blob,
      hash,
      upload: await signing(() => blossomAuth("upload", hash, "Test this file server", ask.servers, ask.account)),
      delete: await signing(() => blossomAuth("delete", hash, "Delete the test file", ask.servers, ask.account)),
    };
  };
  const blob = await (ask.picture ?? drawPicture)().catch(() => null);
  if (!blob) return "no-picture";
  try {
    // One after the other: a signer shows one question at a time.
    return { picture: await signed(blob), sealed: await signed(sealedFile()) };
  } catch {
    return "unsigned";
  }
}

export async function checkServers(ask: ServersAsked): Promise<{ rows: HealthCheck[]; reached: boolean }> {
  // Called as the window's own: a browser refuses it otherwise.
  const get: typeof fetch = ask.fetch ?? ((...args) => fetch(...args));
  const turn = inTurn(AT_ONCE);
  const up = await Promise.all(ask.servers.map((server) => turn(() => answers(server, get))));
  const files = ask.send && up.some(Boolean) ? await testFiles(ask) : null;
  const rows = await Promise.all(
    ask.servers.map((server, i) =>
      turn(async () => {
        if (!files || !up[i]) return serverRow(server, up[i]);
        if (typeof files === "string") return serverRow(server, true, files);
        const picture = await tryFile(server, files.picture, get);
        const sealed = await tryFile(server, files.sealed, get);
        const sent: FilesSent = { picture: picture.took, sealed: sealed.took, left: picture.left || sealed.left };
        return serverRow(server, true, sent);
      }),
    ),
  );
  return { rows, reached: up.some(Boolean) };
}
