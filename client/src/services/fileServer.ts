/**
 * The server a post's photos, video and sound go to, which checks each one before anyone can open it
 * (PHOTO_SERVER). They go nowhere else: with no such server nothing is sent, and one it turns down
 * isn't tried elsewhere. It speaks Blossom (BUD-02, BUD-11, BUD-12).
 */
import { signingFailure } from "@/accounts/signing";
import { PHOTO_SERVER } from "@/config/featureFlags";
import { blossomAuth, sha256Hex, uploadAuth } from "@/services/blossom";

const NOT_WORKING = "The file server isn't working right now. Try again shortly.";

function server(): string {
  if (!PHOTO_SERVER) throw new Error("You can't add files yet.");
  return PHOTO_SERVER;
}

/** Leave to send some files, signed once for all of them, and their hashes. Throws, in words for the writer. */
export async function leaveToSend(files: Blob[], says: string): Promise<{ leave: string; hashes: string[] }> {
  const to = server();
  const hashes: string[] = [];
  // One at a time: each is read whole.
  for (const file of files) hashes.push(await sha256Hex(file));
  try {
    return { leave: await uploadAuth(hashes, says, [to]), hashes };
  } catch (e) {
    throw new Error(signingFailure(e).error || "It wasn't added.");
  }
}

/** Sends one, and says where it is. Throws, in words for the writer. */
export function sendFile(
  blob: Blob,
  {
    leave,
    what,
    onFar,
    signal,
  }: {
    leave: string;
    what: "photo" | "video" | "audio";
    /** How much of it has gone, from 0 to 1. */
    onFar?: (far: number) => void;
    signal?: AbortSignal;
  },
): Promise<string> {
  const to = server();
  return new Promise((done, failed) => {
    const fail = (why: string) => failed(new Error(why));
    const asked = new XMLHttpRequest();
    asked.open("PUT", `${to}/upload`);
    asked.setRequestHeader("Authorization", leave);
    asked.setRequestHeader("Content-Type", blob.type);
    asked.upload.onprogress = (e) => {
      if (e.lengthComputable) onFar?.(e.loaded / e.total);
    };
    asked.onerror = () => fail("Couldn't reach the file server. Try again.");
    asked.onabort = () => fail("It was stopped.");
    asked.onload = () => {
      const { status } = asked;
      if (status === 413) return fail(`That ${what} is too large for the file server.`);
      if (status >= 500) return fail(NOT_WORKING);
      if (status >= 300 || status < 200) {
        // Blossom says why in a header (BUD-01).
        const why = asked.getResponseHeader("X-Reason")?.trim().slice(0, 200);
        return fail(`This ${what} wasn't accepted${why ? `: ${why}` : "."}`);
      }
      let url: unknown;
      try {
        url = (JSON.parse(asked.responseText) as { url?: unknown } | null)?.url;
      } catch {
        // Not JSON: no address in it.
      }
      if (typeof url === "string" && /^https:\/\/\S+$/.test(url)) done(url);
      else fail(NOT_WORKING);
    };
    if (signal?.aborted) return fail("It was stopped.");
    signal?.addEventListener("abort", () => asked.abort(), { once: true });
    asked.send(blob);
  });
}

/** Asks it to delete some, by their hashes. False where it didn't, or the writer's signer said no. */
export async function deleteFiles(hashes: string[]): Promise<boolean> {
  if (!hashes.length) return true;
  try {
    const to = server();
    const says = hashes.length > 1 ? `Delete ${hashes.length} files` : "Delete a file";
    const leave = await blossomAuth("delete", hashes, says, [to]);
    const went = await Promise.all(
      hashes.map((hash) => fetch(`${to}/${hash}`, { method: "DELETE", headers: { Authorization: leave } })),
    );
    return went.every(({ ok, status }) => ok || status === 404);
  } catch {
    return false;
  }
}
