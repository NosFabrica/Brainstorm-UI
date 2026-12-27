import { vi } from "vitest";

/** Stands in for the server's `/blocked`: `blocked` may change, `down` fails every ask. */
export function blockedServer(blocked: string[], length = 3) {
  const state = { blocked: new Set(blocked), down: false, checked: [] as string[][], prefixAsks: 0 };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/blocked/prefixes")) state.prefixAsks++;
      if (state.down) throw new TypeError("down");
      if (String(url).endsWith("/blocked/prefixes"))
        return Response.json({
          data: { prefix_length: length, prefixes: [...new Set([...state.blocked].map((p) => p.slice(0, length)))] },
        });
      const { pubkeys } = JSON.parse(String(init?.body)) as { pubkeys: string[] };
      state.checked.push(pubkeys);
      return Response.json({
        data: { results: pubkeys.map((pubkey) => ({ pubkey, blocked: state.blocked.has(pubkey) })) },
      });
    }),
  );
  return state;
}
