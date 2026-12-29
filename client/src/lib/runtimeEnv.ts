type EnvKey =
  | "VITE_API_URL"
  | "VITE_NIP85_RELAY_URL"
  | "VITE_NIP46_RELAY_URL"
  | "VITE_SEARCH_RELAY_URL"
  | "VITE_TAG_RELAY_URLS"
  | "VITE_FEATURE_AGENT_SUITE"
  | "VITE_FEATURE_ASSISTANTS_ADMIN"
  | "VITE_FEATURE_OBSERVER_FALLBACK"
  | "VITE_FEATURE_ASSISTANT_FOR_ALL"
  | "VITE_IMG_PROXY"
  | "VITE_PUBLIC_ORIGIN"
  | "VITE_HOUSE_OBSERVER"
  | "VITE_MCP_URL"
  | "VITE_PHOTO_SERVER";

declare global {
  interface Window {
    __ENV__?: Partial<Record<EnvKey, string>>;
  }
}

function read(key: EnvKey): string | undefined {
  const fromWindow = typeof window !== "undefined" ? window.__ENV__?.[key] : undefined;
  // Treat unsubstituted placeholder ("__FOO__") as unset so dev fallback wins.
  if (fromWindow && !/^__.+__$/.test(fromWindow)) return fromWindow;
  const fromBuild = (import.meta.env as Record<string, string | undefined>)[key];
  return fromBuild;
}

export const env = {
  VITE_API_URL: read("VITE_API_URL") ?? "",
  VITE_NIP85_RELAY_URL: read("VITE_NIP85_RELAY_URL") ?? "",
  // Where a remote signer is paired. Unset → the NIP-85 relay.
  VITE_NIP46_RELAY_URL: read("VITE_NIP46_RELAY_URL") ?? "",
  // The SearchOverTrust relay (NIP-50 extended) behind the whole search page.
  VITE_SEARCH_RELAY_URL: read("VITE_SEARCH_RELAY_URL") ?? "",
  // Comma-separated. Unset → the tag hub from config/tagging.config.json.
  VITE_TAG_RELAY_URLS: read("VITE_TAG_RELAY_URLS") ?? "",
  VITE_FEATURE_AGENT_SUITE: read("VITE_FEATURE_AGENT_SUITE") ?? "",
  VITE_FEATURE_ASSISTANTS_ADMIN: read("VITE_FEATURE_ASSISTANTS_ADMIN") ?? "",
  // On where observer-service runs with a fallback writer (FALLBACK_URL): a schedule with no key prints anyway.
  VITE_FEATURE_OBSERVER_FALLBACK: read("VITE_FEATURE_OBSERVER_FALLBACK") ?? "",
  VITE_FEATURE_ASSISTANT_FOR_ALL: read("VITE_FEATURE_ASSISTANT_FOR_ALL") ?? "",
  // Same-origin image proxy prefix (/img). Unset → original image URLs.
  VITE_IMG_PROXY: read("VITE_IMG_PROXY") ?? "",
  // Origin for links others open and for /link-preview. Unset → this page's origin; the APK sets it.
  VITE_PUBLIC_ORIGIN: read("VITE_PUBLIC_ORIGIN") ?? "",
  // 64-hex pubkey whose Perspective logged-out readers see (services/trustSource.ts).
  // Unset → discovered from the server's NIP-05 `_` name, as before.
  VITE_HOUSE_OBSERVER: read("VITE_HOUSE_OBSERVER") ?? "",
  // The Brainstorm MCP this deployment's server serves (brainstorm-k8s: https://<domains.mcp[0]>),
  // named where the app tells people how to connect one. Unset → production's.
  VITE_MCP_URL: read("VITE_MCP_URL") ?? "",
  // The Blossom server that checks each photo before anyone can see it. Unset → no photos (config/featureFlags).
  VITE_PHOTO_SERVER: read("VITE_PHOTO_SERVER") ?? "",
} as const;

export {};
