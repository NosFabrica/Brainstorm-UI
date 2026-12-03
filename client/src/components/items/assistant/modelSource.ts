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
import { keySafeAt } from "@/services/modelRoute";

/**
 * `url` is where the model is reached; `keysAt` is the provider's own page where a person makes a
 * key. `model` is the one chosen for a person who hasn't chosen: with it, a key is all they bring.
 * Each is a name its provider listed on 2026-12-02; another is picked from the provider's own list
 * (`useProviderModels`). A provider with none here has its model picked from that list. `open`:
 * its list of models is anyone's to read, so it is read before a key is typed.
 *
 * A provider with no `url` is reached at an address the person gives, as any service that answers
 * the OpenAI way has one (`https://host/v1`): a route of their own (`custom`), or a provider that
 * is reached through something the person runs, whose usual address the box `starts` on.
 */
export interface Provider {
  id: string;
  name: string;
  /** What it is, in a line, for someone choosing between them. */
  hint: string;
  url: string | null;
  starts?: string;
  keysAt: string | null;
  model: string | null;
  open: boolean;
  /** Where its list of models isn't asked for the OpenAI way: how it is (services/modelCatalog). */
  speaks?: "routstr";
  /** What `keysAt` is called, where it isn't a page that makes a key. */
  keysSays?: string;
  /** What the address is called, where it has a name of its own. */
  addressSays?: string;
  /** What a person should know before they give this provider an address and a key. */
  note?: string;
}

export const PROVIDERS = [
  {
    id: "openrouter",
    name: "OpenRouter",
    hint: "Many models with one key",
    url: "https://openrouter.ai/api/v1",
    keysAt: "https://openrouter.ai/settings/keys",
    model: "anthropic/claude-opus-5.5",
    open: true,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    hint: "Claude models",
    url: "https://api.anthropic.com/v1",
    keysAt: "https://platform.claude.com/settings/keys",
    model: "claude-opus-5-5",
    open: false,
  },
  {
    id: "openai",
    name: "OpenAI",
    hint: "GPT models",
    url: "https://api.openai.com/v1",
    keysAt: "https://platform.openai.com/api-keys",
    model: null,
    open: false,
  },
  // Maple answers only inside an attested, encrypted session, which its own proxy holds: there is
  // no address of Maple's a web page can call as it calls the others. The proxy runs on the
  // person's computer (Maple Research's "Local Proxy", or the standalone one) and answers the
  // OpenAI way there, to a web page once its CORS setting is on. No model is chosen: none of its
  // names has been checked with a key.
  {
    id: "maple",
    name: "Maple",
    hint: "Private models, through Maple's proxy on this computer",
    url: null,
    starts: "http://127.0.0.1:8080/v1",
    keysAt: "https://maple.ai/docs/proxy",
    keysSays: "Set up Maple Proxy and get a key",
    addressSays: "Maple Proxy's address",
    note: "Maple answers through Maple Proxy running on this computer, with its setting for browser clients (CORS) turned on.",
    model: null,
    open: false,
  },
  // Routstr is not one service but many nodes, each run by someone else, each holding its own
  // balances against its own keys (a key from one node is nothing to another). No node is ours to
  // choose for a person, so none is filled in. A node's list of models is anyone's to read, and
  // names them as that node does: no model is chosen either.
  {
    id: "routstr",
    name: "Routstr",
    hint: "Paid in sats, at a node you pick",
    url: null,
    keysAt: "https://routstr.com/providers",
    keysSays: "Find a Routstr node",
    addressSays: "Node address",
    note: "A Routstr node holds your balance against a key it made (sk-…), and that key works on that node only. A Cashu token pasted as the key is handed to the node whole the first time it's used. Keep the balance small.",
    model: null,
    open: true,
    speaks: "routstr",
  },
  {
    id: "custom",
    name: "Custom",
    hint: "Any OpenAI-style address of your own",
    url: null,
    keysAt: null,
    model: null,
    open: false,
  },
] as const satisfies readonly Provider[];
export type ProviderId = (typeof PROVIDERS)[number]["id"];
export const providerOf = (id: ProviderId): Provider => PROVIDERS.find((p) => p.id === id)!;
const chosenFor = (provider: ProviderId): string => providerOf(provider).model ?? "";

/**
 * Which provider and model were last used here, and the address of a route of the person's own:
 * a convenience this browser keeps. The key is never kept.
 */
const REMEMBERED = "brainstorm_add_by_asking_model";

function remembered(): { provider: ProviderId; model: string; address: string } {
  try {
    const kept = JSON.parse(localStorage.getItem(REMEMBERED) ?? "null") as {
      provider?: unknown;
      model?: unknown;
      address?: unknown;
    } | null;
    const provider = PROVIDERS.find((p) => p.id === kept?.provider)?.id ?? "openrouter";
    const model = typeof kept?.model === "string" ? kept.model.trim() : "";
    const address = typeof kept?.address === "string" ? kept.address.trim() : "";
    return { provider, model: model || chosenFor(provider), address: address || (providerOf(provider).starts ?? "") };
  } catch {
    return { provider: "openrouter", model: chosenFor("openrouter"), address: "" };
  }
}

/**
 * What is wrong with an address a person gave, or null. `insecure`: in cleartext to somewhere other
 * than this computer, where a key is given to everyone on the way (services/modelRoute). `credentials`: it carries a name and password, which would be kept
 * wherever the address is. `extra`: it goes on past the path, with a `?` or `#`, which would be kept
 * with the address (a key some services put there) and breaks what is asked at it. `unreadable`: not an address at all.
 */
export type AddressProblem = "insecure" | "credentials" | "extra" | "unreadable";

function problemWith(address: string): AddressProblem | null {
  const given = address.trim();
  if (!given) return null;
  let at: URL;
  try {
    at = new URL(given);
  } catch {
    return "unreadable";
  }
  if (!/^https?:$/.test(at.protocol)) return "unreadable";
  if (!keySafeAt(at)) return "insecure";
  if (at.username || at.password) return "credentials";
  return at.search || at.hash || /[?#]/.test(given) ? "extra" : null;
}

/** Where a provider's model is reached: its own address, or the one the person gave, or "" while there's none to use. */
function reachedAt(provider: ProviderId, address: string): string {
  const fixed = providerOf(provider).url;
  return fixed ?? (problemWith(address) ? "" : address.trim());
}

/**
 * A development build keeps the key for the life of the tab (sessionStorage), so a reload or an
 * edit to the drawer doesn't ask for it again. No other build keeps it anywhere. It is kept with
 * where it was typed for, and comes back only there: what is remembered of the connection is the
 * last one used, which may not be the one the key was last typed for.
 */
const DEV_KEY = "brainstorm_add_by_asking_dev_key";

function keptKey(provider: ProviderId, address: string): string {
  if (!import.meta.env.DEV) return "";
  try {
    const kept = JSON.parse(sessionStorage.getItem(DEV_KEY) ?? "null") as {
      key?: unknown;
      provider?: unknown;
      address?: unknown;
    } | null;
    return typeof kept?.key === "string" && kept.provider === provider && kept.address === address.trim()
      ? kept.key
      : "";
  } catch {
    return "";
  }
}

function keepKey(key: string, provider?: ProviderId, address = "") {
  if (!import.meta.env.DEV) return;
  try {
    if (key && provider) sessionStorage.setItem(DEV_KEY, JSON.stringify({ key, provider, address: address.trim() }));
    else sessionStorage.removeItem(DEV_KEY);
  } catch {
    // A browser that keeps nothing asks again after a reload.
  }
}

/** `owner` is whose assistant this is: the key typed by one account is not the next one's to spend. */
export function useModelSource(owner: string | null) {
  const [provider, setProviderState] = useState<ProviderId>(() => remembered().provider);
  const [model, setModel] = useState(() => remembered().model);
  const [key, setKeyState] = useState(() => keptKey(remembered().provider, remembered().address));
  const [address, setAddressState] = useState(() => remembered().address);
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
  /** Where the model is reached: the provider's own address, or the one the person gave. */
  const addressProblem = providerOf(provider).url ? null : problemWith(address);
  const url = reachedAt(provider, address);
  const connected = !!url && !!model.trim() && !!key.trim();
  return {
    provider,
    model,
    key,
    address,
    /** What is wrong with the address as it stands, for saying so beside it. */
    addressProblem,
    /** Another address is another place: the key typed for the last is dropped, never sent on. */
    setAddress: (next: string) => {
      if (next.trim() === address.trim()) return setAddressState(next);
      setAddressState(next);
      setKeyState("");
      keepKey("");
    },
    /** Somewhere to reach a model, a model and a key are all in hand. */
    connected,
    /** Another provider is another key: the one typed for the last is dropped, never sent on. */
    setProvider: (next: ProviderId) => {
      if (next === provider) return;
      setProviderState(next);
      // One provider's name for a model isn't another's.
      setModel(chosenFor(next));
      // Nor is its address.
      setAddressState(providerOf(next).starts ?? "");
      setKeyState("");
      keepKey("");
    },
    setModel,
    setKey: (next: string) => {
      setKeyState(next);
      keepKey(next.trim(), provider, address);
    },
    /** What services/addModel needs to reach the model, remembered (less the key) for next time. */
    connection: (): ModelKey => {
      try {
        localStorage.setItem(
          REMEMBERED,
          JSON.stringify({ provider, model: model.trim(), ...(address.trim() && { address: address.trim() }) }),
        );
      } catch {
        // A browser that keeps nothing asks again next time.
      }
      return { url, key: key.trim(), model: model.trim() };
    },
  };
}

export type ModelSource = ReturnType<typeof useModelSource>;

/** A key is asked about once it has stopped being typed, not at each letter of it. */
const SETTLED_MS = 500;

export interface ProviderModels {
  /**
   * `needs-address`: a route of the person's own, with no address yet that a key may be sent to.
   * `needs-key`: this provider lists its models only for a key. `refused`: it refused the key.
   * `unreachable`: it couldn't be asked, which is not the same as having no models.
   */
  status: "loading" | "needs-address" | ModelList["status"];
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
export function useProviderModels({
  provider,
  key,
  address = "",
}: {
  provider: ProviderId;
  key: string;
  address?: string;
}): ProviderModels {
  const given = key.trim();
  const url = reachedAt(provider, address);
  const { open, speaks } = providerOf(provider);
  const asks = !!url && (open || !!given);
  // Typed by hand, the address is some other host's name at each letter: it is asked once it settles, as a key is.
  const typed = providerOf(provider).url === null;
  const [answer, setAnswer] = useState<{ provider: ProviderId; url: string; key: string; list: ModelList } | null>(
    null,
  );
  const [listed, setListed] = useState<{ provider: ProviderId; url: string; models: ListedModel[] } | null>(null);
  useEffect(() => {
    if (!asks) return;
    // An answer for a key since changed is let go.
    let current = true;
    const timer = setTimeout(
      () => {
        void listModels({ url, key: given, ...(speaks && { as: speaks }) })
          .catch((): ModelList => ({ status: "unreachable" }))
          .then((list) => {
            if (!current) return;
            setAnswer({ provider, url, key: given, list });
            if (list.status === "ready") setListed({ provider, url, models: list.models });
          });
      },
      given || typed ? SETTLED_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [asks, provider, url, given, speaks, typed]);
  if (!url) return { status: "needs-address", models: [], key: "unchecked" };
  if (!asks) return { status: "needs-key", models: [], key: "unchecked" };
  const now = answer?.provider === provider && answer.url === url && answer.key === given ? answer.list : null;
  return {
    status: now?.status ?? "loading",
    models: listed?.provider === provider && listed.url === url ? listed.models : [],
    key: now?.status === "ready" ? now.key : "unchecked",
  };
}
