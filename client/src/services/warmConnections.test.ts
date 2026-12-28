import { beforeEach, expect, it, vi } from "vitest";
import type { ConnectionSpeed } from "@/lib/connection";

let speed: ConnectionSpeed;
const warmed: string[] = [];
vi.mock("@/lib/connection", () => ({ connectionSpeed: () => speed }));
vi.mock("@/lib/searchRelay", () => ({ warmSearchRelay: () => void warmed.push("search") }));
vi.mock("@/lib/relayPool", () => ({
  pool: { relay: (url: string) => ({ url }) },
  warmRelay: (relay: { url: string }) => void warmed.push(relay.url),
}));

import { warmConnections } from "./warmConnections";

beforeEach(() => void (warmed.length = 0));

it("opens the search socket and the main two profile relays'", () => {
  speed = "normal";
  warmConnections();
  expect(warmed).toEqual(["search", "wss://relay.damus.io/", "wss://nos.lol/"]);
});

it.each(["slow", "very-slow"] as const)("opens nothing ahead on a %s connection", (s) => {
  speed = s;
  warmConnections();
  expect(warmed).toEqual([]);
});
