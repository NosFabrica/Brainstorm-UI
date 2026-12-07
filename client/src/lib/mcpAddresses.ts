/**
 * Where an AI agent connects to this deployment's two MCP servers: the Brainstorm MCP
 * (brainstorm_server, sign-in) and the Relay MCP (the search relay's read-only MCP).
 * Named on /developers/mcp and in Settings › Connected apps; docker-entrypoint.sh
 * derives the same two addresses for /llms.txt and /.well-known/ai-catalog.json.
 */
import { env } from "./runtimeEnv";

/** Production's Brainstorm MCP, on the site's own host: the address when the deployment names none. */
export const DEFAULT_MCP_URL = "https://brainstorm.world/mcp";

/** Production's Relay MCP: the address when the deployment's search relay isn't a wss:// one. */
export const DEFAULT_RELAY_MCP_URL = "https://search.brainstorm.world/mcp";

/**
 * The Brainstorm MCP: `VITE_MCP_URL` when it is an https address (staging names its own),
 * else production's.
 */
export function mcpUrl(configured: string = env.VITE_MCP_URL): string {
  const value = configured.trim();
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password) return value.replace(/\/+$/, "");
  } catch {
    // not a URL: fall through to production's
  }
  return DEFAULT_MCP_URL;
}

/**
 * The Relay MCP: served by the search relay's own host at `/mcp` (brainstorm-k8s
 * charts/vespa-relay, mcp.enabled), so it follows `VITE_SEARCH_RELAY_URL` when that is a
 * wss:// address, else production's.
 */
export function relayMcpUrl(configured: string = env.VITE_SEARCH_RELAY_URL): string {
  try {
    const url = new URL(configured.trim());
    if (url.protocol === "wss:" && !url.username && !url.password) return `https://${url.host}/mcp`;
  } catch {
    // not a URL: fall through to production's
  }
  return DEFAULT_RELAY_MCP_URL;
}
