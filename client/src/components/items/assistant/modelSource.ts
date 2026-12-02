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
import { listModels, type ListedModel, type ModelList } from "@/services/modelCatalog";

/**
 * `url` is where the model is reached; `keysAt` is the provider's own page where a person makes a
 * key. `model` is the one chosen for a person who hasn't chosen: with it, a key is all they bring.
 * Each is a name its provider listed on 2026-12-02; another is picked from the provider's own list
 * (`useProviderModels`). A provider with none here has its model picked from that list. `open`:
 * its list of models is anyone's to read, so it is read before a key is typed.
 */
export const PROVIDERS = [
  {
    id: "openrouter",
    name: "OpenRouter",
    url: "https://openrouter.ai/api/v1",
    keysAt: "https://openrouter.ai/settings/keys",
    model: "anthropic/claude-opus-5.5",
    open: true,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    url: "https://api.anthropic.com/v1",
    keysAt: "https://platform.claude.com/settings/keys",
    model: "claude-opus-5-5",
    open: false,
  },
  {
    id: "openai",
    name: "OpenAI",
    url: "https://api.openai.com/v1",
    keysAt: "https://platform.openai.com/api-keys",
    model: null,
    open: false,
  },
] as const;
export type ProviderId = (typeof PROVIDERS)[number]["id"];
const chosenFor = (provider: ProviderId): string => PROVIDERS.find((p) => p.id === provider)?.model ?? "";

/** Which provider and model were last used here: a convenience this browser keeps. The key is never kept. */
const REMEMBERED = "brainstorm_add_by_asking_model";

function remembered(): { provider: ProviderId; model: string } {
  try {
    const kept = JSON.parse(localStorage.getItem(REMEMBERED) ?? "null") as {
      provider?: unknown;
      model?: unknown;
    } | null;
    const provider = PROVIDERS.find((p) => p.id === kept?.provider)?.id ?? "openrouter";
    const model = typeof kept?.model === "string" ? kept.model.trim() : "";
    return { provider, model: model || chosenFor(provider) };
  } catch {
    return { provider: "openrouter", model: chosenFor("openrouter") };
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
      // One provider's name for a model isn't another's.
      setModel(chosenFor(next));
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

/** A key is asked about once it has stopped being typed, not at each letter of it. */
const SETTLED_MS = 500;

export interface ProviderModels {
  /**
   * `needs-key`: this provider lists its models only for a key. `refused`: it refused the key.
   * `unreachable`: it couldn't be asked, which is not the same as having no models.
   */
  status: "loading" | ModelList["status"];
  /** What there is to pick from: the last list the provider gave, which a refused key doesn't take away. */
  models: ListedModel[];
  /** Whether the provider took the key as it now stands. */
  key: "accepted" | "unchecked";
}

/**
 * The provider's own list of its models, and whether it takes the key: asked of the provider from
 * this browser (services/modelCatalog). For the card a model is connected on, so the list is asked
 * for only while someone is choosing.
 */
export function useProviderModels({ provider, key }: { provider: ProviderId; key: string }): ProviderModels {
  const given = key.trim();
  const at = PROVIDERS.find((p) => p.id === provider)!;
  const asks = at.open || !!given;
  const [answer, setAnswer] = useState<{ provider: ProviderId; key: string; list: ModelList } | null>(null);
  const [listed, setListed] = useState<{ provider: ProviderId; models: ListedModel[] } | null>(null);
  useEffect(() => {
    if (!asks) return;
    // An answer for a key since changed is let go.
    let current = true;
    const timer = setTimeout(
      () => {
        void listModels({ url: at.url, key: given })
          .catch((): ModelList => ({ status: "unreachable" }))
          .then((list) => {
            if (!current) return;
            setAnswer({ provider, key: given, list });
            if (list.status === "ready") setListed({ provider, models: list.models });
          });
      },
      given ? SETTLED_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [asks, at.url, given, provider]);
  if (!asks) return { status: "needs-key", models: [], key: "unchecked" };
  const now = answer?.provider === provider && answer.key === given ? answer.list : null;
  return {
    status: now?.status ?? "loading",
    models: listed?.provider === provider ? listed.models : [],
    key: now?.status === "ready" ? now.key : "unchecked",
  };
}
