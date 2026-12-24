import { connectionSpeed } from "@/lib/connection";
import { pool, warmRelay } from "@/lib/relayPool";
import { PROFILE_RELAYS } from "@/lib/relays";
import { warmSearchRelay } from "@/lib/searchRelay";

/**
 * Open the sockets nearly every page asks first — the search relay's and the main two
 * profile relays' — so the first read or search doesn't wait for a handshake. Not on a
 * slow connection or with data-saver on: there they would compete with the page itself.
 */
export function warmConnections(): void {
  if (connectionSpeed() !== "normal") return;
  warmSearchRelay();
  for (const url of PROFILE_RELAYS.slice(0, 2)) warmRelay(pool.relay(url));
}
