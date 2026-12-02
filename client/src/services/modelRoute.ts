/**
 * Where a person's model key may be sent: the one rule, for everything that
 * sends it (services/addModel, services/modelCatalog) or asks for an address
 * to send it to (the assistant's setup).
 *
 * Over https, or to this computer itself. In cleartext to anywhere else, a key
 * is given to everyone on the way; to this computer it leaves by no wire, which
 * is how a model run here (or a provider's own local proxy) is reached.
 */
const THIS_COMPUTER = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function keySafeAt(at: URL): boolean {
  if (at.protocol === "https:") return true;
  return at.protocol === "http:" && (THIS_COMPUTER.has(at.hostname) || at.hostname.endsWith(".localhost"));
}
