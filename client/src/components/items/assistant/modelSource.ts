/**
 * Where the assistant's model comes from: which provider, which model, and the
 * person's key for it. The one place that knows, so the drawer doesn't.
 *
 * One of these is held for the whole assistant, not per conversation: the key
 * is typed once, whichever list is being added to.
 *
 * The model is the person's to bring. Brainstorm runs none of its own: one
 * shared by everyone would cost us per request and hold many people's words.
 *
 * Today the key lives in memory, typed into the chat's own setup card. When
 * the AI model settings land (the saved, encrypted key), this is what changes:
 * the card goes on saving through them and the drawer is untouched. The model
 * itself never sees the key (services/addModel sends it to the provider).
 */
import { useEffect, useState } from "react";
import type { ModelKey } from "@/services/addModel";

/** `url` is where the model is reached; `keysAt` is the provider's own page where a person makes a key. */
export const PROVIDERS = [
  {
    id: "openrouter",
    name: "OpenRouter",
    url: "https://openrouter.ai/api/v1",
    keysAt: "https://openrouter.ai/settings/keys",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    url: "https://api.anthropic.com/v1",
    keysAt: "https://platform.claude.com/settings/keys",
  },
  { id: "openai", name: "OpenAI", url: "https://api.openai.com/v1", keysAt: "https://platform.openai.com/api-keys" },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]["id"];

/** Which provider and model were last used here: a convenience this browser keeps. The key is never kept. */
const REMEMBERED = "brainstorm_add_by_asking_model";

function remembered(): { provider: ProviderId; model: string } {
  try {
    const kept = JSON.parse(localStorage.getItem(REMEMBERED) ?? "null") as {
      provider?: unknown;
      model?: unknown;
    } | null;
    const provider = PROVIDERS.find((p) => p.id === kept?.provider)?.id ?? "openrouter";
    return { provider, model: typeof kept?.model === "string" ? kept.model : "" };
  } catch {
    return { provider: "openrouter", model: "" };
  }
}

/**
 * A development build keeps the key for the life of the tab (sessionStorage), so a reload or an
 * edit to the drawer doesn't ask for it again. No other build keeps it anywhere.
 */
const DEV_KEY = "brainstorm_add_by_asking_dev_key";

function keptKey(): string {
  if (!import.meta.env.DEV) return "";
  try {
    return sessionStorage.getItem(DEV_KEY) ?? "";
  } catch {
    return "";
  }
}

function keepKey(key: string) {
  if (!import.meta.env.DEV) return;
  try {
    if (key) sessionStorage.setItem(DEV_KEY, key);
    else sessionStorage.removeItem(DEV_KEY);
  } catch {
    // A browser that keeps nothing asks again after a reload.
  }
}

/** `owner` is whose assistant this is: the key typed by one account is not the next one's to spend. */
export function useModelSource(owner: string | null) {
  const [provider, setProviderState] = useState<ProviderId>(() => remembered().provider);
  const [model, setModel] = useState(() => remembered().model);
  const [key, setKeyState] = useState(keptKey);
  // Another account in the same tab starts with no key, from its first render.
  const [whose, setWhose] = useState(owner);
  if (whose !== owner) {
    setWhose(owner);
    setKeyState("");
  }
  const [first] = useState(owner);
  useEffect(() => {
    if (owner !== first) keepKey("");
  }, [owner, first]);
  const connected = !!model.trim() && !!key.trim();
  return {
    provider,
    model,
    key,
    /** A model and a key are both in hand. */
    connected,
    /** Another provider is another key: the one typed for the last is dropped, never sent on. */
    setProvider: (next: ProviderId) => {
      if (next === provider) return;
      setProviderState(next);
      setKeyState("");
      keepKey("");
    },
    setModel,
    setKey: (next: string) => {
      setKeyState(next);
      keepKey(next.trim());
    },
    /** What services/addModel needs to reach the model, remembered (less the key) for next time. */
    connection: (): ModelKey => {
      try {
        localStorage.setItem(REMEMBERED, JSON.stringify({ provider, model: model.trim() }));
      } catch {
        // A browser that keeps nothing asks again next time.
      }
      return { url: PROVIDERS.find((p) => p.id === provider)!.url, key: key.trim(), model: model.trim() };
    },
  };
}

export type ModelSource = ReturnType<typeof useModelSource>;
