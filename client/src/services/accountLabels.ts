import { getBrainstormApi } from "@/services/api/core";
import { capSettledMemo } from "@/lib/boundedMap";

/**
 * What readers are told an account is: a scam, an impersonation (and of whom),
 * a bot. The server's public `/labels` answers up to 100 keys a request, so
 * lookups made within a short window go out together and each key is asked once
 * a session, as services/compromised does it.
 *
 * `null` is "asked, nothing to tell". A failed request reads as that too, for this
 * once: an outage must never paint an account as a scam. A server that doesn't
 * publish labels answers 404, and is not asked again.
 */
export interface AccountLabel {
  label: "scam" | "impersonation" | null;
  /** For an impersonation, the account it copies, when known. */
  copies: string | null;
  bot: boolean;
}

const BATCH_WINDOW_MS = 50;
const MAX_BATCH = 100;
const TIMEOUT_MS = 8000;
const MAX_SETTLED = 10_000;
const HEX_PUBKEY = /^[0-9a-f]{64}$/;

const settled = new Map<string, AccountLabel | null>();
const asked = new Map<string, true>();
let queued = new Set<string>();
let timer: ReturnType<typeof setTimeout> | undefined;
let unpublished = false;
let generation = 0;
const listeners = new Set<() => void>();

export function subscribeLabels(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function labelOf(row: unknown): [string, AccountLabel | null] | null {
  if (!row || typeof row !== "object") return null;
  const r = row as Record<string, unknown>;
  if (typeof r.pubkey !== "string") return null;
  const label = r.label === "scam" || r.label === "impersonation" ? r.label : null;
  const bot = r.bot === true;
  const copies = typeof r.copies === "string" && HEX_PUBKEY.test(r.copies) ? r.copies : null;
  return [r.pubkey, label || bot ? { label, copies, bot } : null];
}

async function ask(pubkeys: string[]): Promise<Map<string, AccountLabel | null> | null> {
  try {
    const response = await fetch(`${getBrainstormApi()}/labels`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pubkeys }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404 || response.status === 405) unpublished = true;
    if (!response.ok) return null;
    const json = (await response.json()) as { data?: { results?: unknown[] } };
    return new Map((json.data?.results ?? []).flatMap((row) => [labelOf(row)].filter((x) => x !== null)));
  } catch {
    return null;
  }
}

function flush(): void {
  timer = undefined;
  const batch = [...queued];
  queued = new Set();
  const gen = generation;
  for (let i = 0; i < batch.length; i += MAX_BATCH) {
    const chunk = batch.slice(i, i + MAX_BATCH);
    void ask(chunk).then((found) => {
      if (gen !== generation) return;
      for (const pubkey of chunk) {
        // Not answered: the next one shown asks again.
        if (found) settled.set(pubkey, found.get(pubkey) ?? null);
        else asked.delete(pubkey);
      }
      capSettledMemo(asked, settled, MAX_SETTLED);
      if (found) for (const listener of [...listeners]) listener();
    });
  }
}

export function lookupLabel(rawPubkey: string): void {
  const pubkey = rawPubkey.toLowerCase();
  if (unpublished || asked.has(pubkey) || !HEX_PUBKEY.test(pubkey)) return;
  asked.set(pubkey, true);
  queued.add(pubkey);
  timer ??= setTimeout(flush, BATCH_WINDOW_MS);
}

/** The same object until the key is answered again: a useSyncExternalStore snapshot. */
export function settledLabel(rawPubkey: string): AccountLabel | null {
  return settled.get(rawPubkey.toLowerCase()) ?? null;
}

/** Test seam. */
export function __resetLabels(): void {
  generation++;
  clearTimeout(timer);
  timer = undefined;
  queued = new Set();
  settled.clear();
  asked.clear();
  unpublished = false;
}
