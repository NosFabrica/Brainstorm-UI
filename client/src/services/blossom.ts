/**
 * Blossom uploads (BUD-02), signed by the Active Account — profile pictures
 * (components/ImageUpload) and private-message attachments, which are
 * encrypted before they get here (lib/dm/fileCrypto).
 */
import type { NostrEvent } from "nostr-tools";
import { accountManager } from "@/accounts";
import type { BrainstormAccount } from "@/accounts/metadata";
import { activeAccount, signAs, signingFailure, type PublishOutcome } from "@/accounts/signing";
import { eventStore } from "@/lib/eventStore";
import { BLOSSOM_SERVER_LIST_KIND, blossomServerTags } from "@/lib/blossomServers";
import { publishToRelays } from "@/services/nostr";

/**
 * A BUD-11 `Authorization` header, signed by `account`, else by the Active Account. A flow
 * that outlives a moment (publishing the Observer) passes the account it started for: an
 * account switched in meanwhile must never sign for the other one's files.
 */
export async function nostrAuthHeader(
  template: { kind: number; tags: string[][]; content: string },
  account: BrainstormAccount | undefined = activeAccount(),
): Promise<string> {
  if (!account) throw new Error("Sign in to upload a file.");
  const signed = await signAs(account, template);
  return `Nostr ${btoa(JSON.stringify(signed))}`;
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const BLOSSOM_SERVER = "https://blossom.primal.net";

/** BUD-11 `server` tags: each server's lowercase domain, once. */
export function serverScopeTags(servers: string[]): string[][] {
  const domains: string[] = [];
  for (const server of servers) {
    try {
      const domain = new URL(server).hostname.toLowerCase();
      if (domain && !domains.includes(domain)) domains.push(domain);
    } catch {
      // Not a URL: it can't be uploaded to either.
    }
  }
  return domains.map((domain) => ["server", domain]);
}

/** Leave to upload or delete a file, or several at once, at `servers` and nowhere else, for ten minutes: a header, signed. */
export const blossomAuth = (
  verb: "upload" | "delete",
  hash: string | string[],
  description: string,
  servers: string[],
  account?: BrainstormAccount,
): Promise<string> =>
  // One signature serves every server we try, and only those: a BUD-11 `server` tag
  // per domain, so a server that saw the token can't spend it anywhere else.
  nostrAuthHeader(
    {
      kind: 24242,
      tags: [
        ["t", verb],
        ...[hash].flat().map((one) => ["x", one]),
        ...serverScopeTags(servers),
        ["expiration", String(Math.floor(Date.now() / 1000) + 600)],
      ],
      content: description,
    },
    account,
  );

/** Leave to upload (`blossomAuth`). */
export const uploadAuth = (hash: string | string[], description: string, servers: string[]): Promise<string> =>
  blossomAuth("upload", hash, description, servers);

/**
 * Upload a blob; resolves to its URL. `description` is the auth event's human-readable
 * line. Each server in `servers` is tried in turn until one takes it.
 */
export async function uploadToBlossom(
  blob: Blob,
  description = "Upload image",
  servers: string[] = [BLOSSOM_SERVER],
): Promise<string> {
  const hash = await sha256Hex(blob);
  const auth = await uploadAuth(hash, description, servers);
  for (const server of servers) {
    try {
      const response = await fetch(`${server}/upload`, {
        method: "PUT",
        headers: { Authorization: auth, "Content-Type": blob.type || "application/octet-stream" },
        body: blob,
      });
      if (!response.ok) continue;
      const data = await response.json();
      if (data?.url) return data.url as string;
    } catch {
      // Unreachable or not JSON: the next server.
    }
  }
  throw new Error("blossom failed");
}

/** Publish the account's Blossom server list (BUD-03, kind 10063) to its outbox relays. */
export async function publishBlossomServers(
  servers: string[],
  /** Seconds: past the version this edit replaces (hooks/useReplaceableListDraft). */
  { createdAt }: { createdAt?: number } = {},
): Promise<PublishOutcome> {
  const account = accountManager.active;
  if (!account) return { success: false, error: "Sign in first." };
  let signed: NostrEvent;
  try {
    signed = await signAs(account, {
      kind: BLOSSOM_SERVER_LIST_KIND,
      tags: blossomServerTags(servers),
      content: "",
      ...(createdAt ? { created_at: createdAt } : {}),
    });
  } catch (error) {
    return signingFailure(error);
  }
  eventStore.add(signed);
  return publishToRelays(signed, [], { need: 1, timeoutMs: 8000 });
}
