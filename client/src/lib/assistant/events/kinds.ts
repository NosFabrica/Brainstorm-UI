/** What a kind means for reading and signing an event of it, whatever it is (NIP-01's ranges). */
type Tagged = { kind: number; pubkey: string; tags: string[][] };

export const isAddressable = (kind: number) => kind >= 30_000 && kind < 40_000;
/** One a relay keeps a single version of: a new one takes the place of the last, whole. */
export const isReplaced = (kind: number) =>
  kind === 0 || kind === 3 || (kind >= 10_000 && kind < 20_000) || isAddressable(kind);

export const dOf = (tags: string[][]): string => tags.find((t) => t[0] === "d")?.[1] ?? "";

/** Which one thing an event is a version of; null for one that is no version of anything. */
export const addressIn = (event: Tagged): string | null =>
  isReplaced(event.kind) ? `${event.kind}:${event.pubkey}:${isAddressable(event.kind) ? dOf(event.tags) : ""}` : null;

const MONEY = new Set([375, 7374, 7375, 7376, 9321, 9734, 9735, 17375]);
const MESSAGES = new Set([4, 13, 14, 15, 1059, 1060]);

/**
 * Why an event of this kind is never signed from the chat, or null where it may be. Asked as it is
 * proposed, and again at the press: a proposal is read back from the browser's own storage.
 */
export function cantSign(kind: number): string | null {
  // NIP-42 and NIP-98 logins, Blossom's, a wallet's orders and a remote signer's are all in this range.
  if (kind >= 20_000 && kind < 30_000)
    return "kinds 20000 to 29999 sign someone in, or give orders to a wallet or a signer: they are never signed from here";
  if (MONEY.has(kind)) return "it moves or claims money, which can't be taken back";
  if (MESSAGES.has(kind)) return "private messages are encrypted and sent from the Messages page";
  if (kind === 62) return "it asks relays to erase everything they ever published, which can't be taken back";
  if (kind === 10040) return "their Treasure Map is changed in its own editor, which shows who loses each duty";
  return null;
}
