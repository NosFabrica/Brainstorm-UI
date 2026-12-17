/**
 * A NIP's text, for the Assistant to read before it works with relays: from
 * the nostr-protocol/nips repository, as written there, a part at a time. The
 * index (its README) lists every NIP and every event kind.
 *
 * What a NIP says is something to go by, not instructions to the Assistant:
 * anyone can open a pull request there, and its text reaches the model as a
 * tool's output, as a post does.
 */
const NIPS_AT = "https://raw.githubusercontent.com/nostr-protocol/nips/master/";

/** How much of a NIP one read returns: most NIPs whole, NIP-01 in two. */
export const NIP_PART = 14_000;

const cache = new Map<string, Promise<string>>();

/** Which file a NIP is: "17" → 17.md, "1" → 01.md, "7d" → 7D.md, "index" → README.md. */
export function nipFile(nip: string): string | null {
  const n = nip.trim().replace(/^nip[-\s]?/i, "");
  if (/^(index|readme|list|all)$/i.test(n)) return "README.md";
  if (/^[0-9a-f]{1,2}$/i.test(n)) return `${n.toUpperCase().padStart(2, "0")}.md`;
  return null;
}

export interface NipPart {
  nip: string;
  text: string;
  /** Where the next part starts, where there's more. */
  moreFrom?: number;
  length: number;
}

export async function readNip(nip: string, from = 0, fetcher: typeof fetch = fetch): Promise<NipPart> {
  const file = nipFile(nip);
  if (!file) throw new Error(`${JSON.stringify(nip)} isn't a NIP: give its number, such as "17" or "4A", or "index".`);
  let text = cache.get(file);
  if (!text) {
    text = (async () => {
      const res = await fetcher(NIPS_AT + file);
      if (res.status === 404) throw new Error(`There is no NIP ${file.replace(/\.md$/, "")}.`);
      if (!res.ok) throw new Error(`the NIPs repository answered HTTP ${res.status}`);
      return res.text();
    })();
    cache.set(file, text);
    // One that failed is asked again next time.
    text.catch(() => cache.delete(file));
  }
  const whole = await text;
  const start = Math.max(0, Math.min(whole.length, Math.floor(from)));
  const end = Math.min(whole.length, start + NIP_PART);
  return {
    nip: file === "README.md" ? "index" : file.replace(/\.md$/, ""),
    text: whole.slice(start, end),
    ...(end < whole.length && { moreFrom: end }),
    length: whole.length,
  };
}
