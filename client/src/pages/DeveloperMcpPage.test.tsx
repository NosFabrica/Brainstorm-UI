// @vitest-environment jsdom
/**
 * /developers/mcp names this deployment's two MCP servers (staging its own), every tool
 * each serves, and where agents discover them.
 */
import { describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";

vi.mock("@/components/InfoPageLayout", () => ({ InfoPageLayout: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/lib/runtimeEnv", () => ({
  env: {
    VITE_MCP_URL: "https://mcp-staging.example.test/",
    VITE_SEARCH_RELAY_URL: "wss://search-staging.example.test/",
  },
}));

import DeveloperMcpPage from "./DeveloperMcpPage";

describe("DeveloperMcpPage", () => {
  it("names this deployment's addresses, in the table and the configs", () => {
    render(<DeveloperMcpPage />);
    expect(screen.getByTestId("text-mcp-url").textContent).toBe("https://mcp-staging.example.test");
    expect(screen.getByTestId("text-relay-mcp-url").textContent).toBe("https://search-staging.example.test/mcp/<npub>");
    const cli = screen.getByTestId("code-mcp-claude-code").textContent ?? "";
    expect(cli).toContain("claude mcp add --transport http brainstorm https://mcp-staging.example.test");
    expect(cli).toContain("brainstorm-relay https://search-staging.example.test/mcp/<your npub>");
    expect(screen.getByTestId("code-mcp-json-config").textContent).toContain(
      '"url": "https://mcp-staging.example.test"',
    );
  });

  it("lists every tool each server serves", () => {
    render(<DeveloperMcpPage />);
    const tools = (id: string) =>
      within(screen.getByTestId(id))
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.querySelector("code")?.textContent);
    expect(tools("table-relay-tools")).toEqual(["events_search", "events_count"]);
    expect(tools("table-brainstorm-tools")).toEqual([
      "brainstorm_trust",
      "brainstorm_profile",
      "brainstorm_connections",
      "brainstorm_path",
      "brainstorm_alerts",
      "brainstorm_merchants",
      "my_graperank",
      "my_preset",
      "my_subscription",
      "my_support",
      "my_assistant",
    ]);
  });

  it("points at the server cards, the registry names and llms.txt", () => {
    render(<DeveloperMcpPage />);
    const text = screen.getByTestId("card-mcp-discovery").textContent ?? "";
    expect(text).toContain("https://mcp-staging.example.test/server-card");
    expect(text).toContain("https://search-staging.example.test/mcp/server-card");
    expect(text).toContain("world.brainstorm/brainstorm");
    expect(text).toContain("world.brainstorm/relay");
    expect(text).toContain("/llms.txt");
  });
});
