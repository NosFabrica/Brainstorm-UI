/**
 * Where a key may be sent: over https, or to this computer, where it leaves by no wire.
 */
import { describe, expect, it } from "vitest";
import { keySafeAt } from "./modelRoute";

const safe = (address: string) => keySafeAt(new URL(address));

describe("keySafeAt", () => {
  it("takes any address over https", () => {
    expect(safe("https://openrouter.ai/api/v1")).toBe(true);
    expect(safe("https://models.example.com:8443/v1")).toBe(true);
  });

  it("takes plain http only to this computer, by any of its names", () => {
    for (const here of [
      "http://localhost:11434/v1",
      "http://LOCALHOST:11434/v1",
      "http://127.0.0.1:8080/v1",
      "http://[::1]:8080/v1",
      // A name under .localhost is this computer's too (RFC 6761), as a browser resolves it.
      "http://proxy.localhost:8080/v1",
    ])
      expect(safe(here), here).toBe(true);
  });

  it("takes no address that only looks like this computer", () => {
    for (const elsewhere of [
      "http://models.example.com/v1",
      "http://localhost.example.com/v1",
      "http://127.0.0.1.example.com/v1",
      "http://notlocalhost/v1",
      "http://127.0.0.2:8080/v1",
      "http://0.0.0.0:8080/v1",
      "http://192.168.1.10:8080/v1",
    ])
      expect(safe(elsewhere), elsewhere).toBe(false);
  });
});
