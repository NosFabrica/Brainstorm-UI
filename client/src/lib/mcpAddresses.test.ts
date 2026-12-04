import { describe, expect, it } from "vitest";
import { DEFAULT_RELAY_MCP_URL, relayMcpUrl } from "./mcpAddresses";

describe("the Relay MCP address", () => {
  it("is the search relay's own host at /mcp, so staging names staging's", () => {
    expect(relayMcpUrl("wss://search.brainstorm.world/")).toBe("https://search.brainstorm.world/mcp");
    expect(relayMcpUrl(" wss://search-staging.example.test ")).toBe("https://search-staging.example.test/mcp");
    expect(relayMcpUrl("wss://relay.example.test:8443/x")).toBe("https://relay.example.test:8443/mcp");
  });

  it("is production's when the search relay isn't a wss:// address", () => {
    for (const configured of [
      "",
      "__VITE_SEARCH_RELAY_URL__",
      "ws://localhost:7777",
      "https://x.test",
      "wss://u:p@x.test",
    ]) {
      expect(relayMcpUrl(configured)).toBe(DEFAULT_RELAY_MCP_URL);
    }
    expect(DEFAULT_RELAY_MCP_URL).toBe("https://search.brainstorm.world/mcp");
  });
});
