/**
 * Where the assistant's model comes from: which provider, which model, and the
 * person's key for it. The one place that knows, so the drawer doesn't.
 *
 * One of these is held for the whole assistant, not per conversation: the key
 * is typed once, whichever list is being added to.
 *
 * Brainstorm AI (lib/houseModel) answers by default: the model Brainstorm runs, counted against
 * the reader's plan, so nothing has to be brought. A key of the person's own, saved or typed for
 * this session, answers in its place, unless the person named Brainstorm AI as their model
 * (lib/houseChoice): then it answers over their saved keys too (docs/adr/0014).
 *
 * The key is the one the person saved in their AI model settings (kind 12000,
 * hooks/useAgentKeys), read here and never written. Without one, or when the
 * person asks, a key typed into the chat's own setup card answers for this
 * session and is kept nowhere. The model itself never sees the key
 * (services/addModel sends it to the provider).
 */
import { useEffect, useState } from "react";
import type { AgentKeysState } from "@/hooks/useAgentKeys";
import { useHouseChoice } from "@/hooks/useHouseChoice";
import { accountKey } from "@/lib/accountStorage";
import { AGENT_PRESETS, apiRoot, isSecureAgentUrl, keyEnding, presetForUrl, type AgentKey } from "@/lib/agentKeys";
import { houseRoot, type HouseModel } from "@/lib/houseModel";
import type { ModelKey } from "@/services/addModel";
import { listModels, type ListedModel, type ModelList } from "@/services/modelCatalog";

/**
 * A provider a key can be typed for. Which there are, their names, addresses and where each hands
 * out keys are the AI model settings' own list (lib/agentKeys `AGENT_PRESETS`): one list, kept in
 * one place. What is added here is what only the chat needs to know of some of them.
 *
 * `url` is where the model is reached, or null for a route of the person's own, reached at an
 * address they give, as any service that answers the OpenAI way has one (`https://host/v1`).
 * `model` is the one chosen for a person who hasn't chosen: with it, a key is all they bring. Each
 * is a name its provider listed on 2026-12-02; another is picked from the provider's own list
 * (`useProviderModels`). `open`: its list of models is anyone's to read, so it is read before a
 * key is typed. `keyless`: it runs on the person's computer and takes no key.
 */
export interface Provider {
  id: string;
  name: string;
  /** What it is, in a few words, for someone choosing between them. Empty where its name says it. */
  hint: string;
  url: string | null;
  keysAt: string | null;
  model: string | null;
  open: boolean;
  keyless: boolean;
  /** Where its list of models isn't asked for the OpenAI way: how it is (services/modelCatalog). */
  speaks?: "routstr";
  /** What `keysAt` is called, where it isn't a page that makes a key. */
  keysSays?: string;
  /** What a person should know before they give this provider a key. */
  note?: string;
}

/** What the chat knows of a provider beyond the shared list: it drafts by tool calls, with a key typed here. */
const CHAT_KNOWS: Record<
  string,
  Partial<Pick<Provider, "hint" | "model" | "open" | "speaks" | "keysSays" | "note">>
> = {
  openrouter: { hint: "Many models with one key", model: "anthropic/claude-opus-5.5", open: true },
  anthropic: { model: "claude-opus-5-5" },
  // A Routstr node's list of models is anyone's to read, and names them as that node does: no
  // model is chosen. Each node holds its own balances against its own keys.
  routstr: {
    open: true,
    speaks: "routstr",
    note: "Routstr holds your balance against a key it made (sk-…). A Cashu token pasted as the key is handed to it whole the first time it's used. Keep the balance small. For another Routstr node, choose Custom and give its address.",
  },
  // No model is chosen: none of Maple's names has been checked with a key.
  maple: {
    keysSays: "Set up Maple Proxy and get a key",
    note: "Maple answers through Maple Proxy running on this computer at its usual address (127.0.0.1:8080), with its setting for browser clients (CORS) turned on. For a proxy at another address, choose Custom.",
  },
  ollama: { hint: "Runs on this computer, no key" },
  lmstudio: { hint: "Runs on this computer, no key" },
  custom: { hint: "Any OpenAI-style address of your own" },
};

export const PROVIDERS: readonly Provider[] = AGENT_PRESETS.map((preset) => ({
  id: preset.id,
  name: preset.name,
  hint: preset.hint ?? "",
  url: preset.url || null,
  keysAt: preset.keyPage ?? null,
  model: null,
  open: !!preset.keyless,
  keyless: !!preset.keyless,
  ...CHAT_KNOWS[preset.id],
}));
export type ProviderId = string;
const FIRST = PROVIDERS[0].id;
/** A route of the person's own, reached at an address they give. */
const OWN_ROUTE = "custom";
export const providerOf = (id: ProviderId): Provider => PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[0];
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
    const known = PROVIDERS.find((p) => p.id === kept?.provider) ?? PROVIDERS[0];
    const model = typeof kept?.model === "string" ? kept.model.trim() : "";
    const keptAddress = typeof kept?.address === "string" ? kept.address.trim() : "";
    // A provider that once took an address of the person's choosing may since have one of its own
    // (Routstr, Maple). The address they chose is theirs still, as a route of their own: a key meant
    // for it is never sent to ours in its place.
    const theirs = !!known.url && !!keptAddress && apiRoot(keptAddress) !== apiRoot(known.url);
    const provider = theirs ? OWN_ROUTE : known.id;
    // Kept only for a route of the person's own: a provider with an address of its own has no other.
    const address = providerOf(provider).url === null ? keptAddress : "";
    return { provider, model: model || chosenFor(provider), address };
  } catch {
    return { provider: FIRST, model: chosenFor(FIRST), address: "" };
  }
}

/**
 * What is wrong with an address a person gave, or null. `insecure`: in cleartext to somewhere other
 * than this computer, where a key is given to everyone on the way (lib/agentKeys `isSecureAgentUrl`). `credentials`: it carries a name and password, which would be kept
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
  // Asked as for an address a key will go to: the key is typed after it.
  if (!isSecureAgentUrl(given, "a key")) return "insecure";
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

/**
 * The person's saved AI model keys (kind 12000, hooks/useAgentKeys): saved once in Settings, by this
 * app or another, and read here. The chat never writes them.
 */
export type SavedKeys = AgentKeysState & { reveal: () => void };
const NONE_SAVED: SavedKeys = { status: "none", reveal: () => {} };

/** The model chosen for a saved key's provider, where one is: a saved key is then all a person brings. */
const chosenAt = (url: string): string => {
  const preset = presetForUrl(url);
  return preset ? chosenFor(preset.id) : "";
};

/**
 * What this browser keeps of an account's saved keys as the chat uses them: which one, told by
 * where it is for and its last four characters (none of a short one: lib/agentKeys `keyEnding`),
 * and the model picked at each provider's address.
 * Never a key. The model isn't in the saved event, which holds keys only.
 */
interface SavedChoices {
  key?: { at: string; ends: string };
  models: Record<string, string>;
}

const markOf = (key: AgentKey) => ({ at: apiRoot(key.url), ends: keyEnding(key.key) });

function savedChoices(owner: string | null): SavedChoices {
  try {
    const kept = owner
      ? (JSON.parse(localStorage.getItem(accountKey("brainstorm_assistant_model", owner)) ?? "null") as {
          key?: { at?: unknown; ends?: unknown };
          models?: unknown;
        } | null)
      : null;
    const models = kept?.models && typeof kept.models === "object" ? kept.models : {};
    return {
      ...(typeof kept?.key?.at === "string" &&
        typeof kept.key.ends === "string" && { key: { at: kept.key.at, ends: kept.key.ends } }),
      models: Object.fromEntries(
        Object.entries(models).filter((kv): kv is [string, string] => typeof kv[1] === "string"),
      ),
    };
  } catch {
    return { models: {} };
  }
}

/** The model remembered for a provider that takes no key, forgotten: the provider stays, for the card. */
function forgetKeylessModel() {
  try {
    const kept = JSON.parse(localStorage.getItem(REMEMBERED) ?? "null") as Record<string, unknown> | null;
    if (kept && typeof kept === "object") localStorage.setItem(REMEMBERED, JSON.stringify({ ...kept, model: "" }));
  } catch {
    // A browser that keeps nothing remembers nothing to forget.
  }
}

function keepSavedChoices(owner: string | null, choices: SavedChoices) {
  if (!owner) return;
  try {
    localStorage.setItem(accountKey("brainstorm_assistant_model", owner), JSON.stringify(choices));
  } catch {
    // A browser that keeps nothing asks again next time.
  }
}

/** `owner` is whose assistant this is: the key typed by one account is not the next one's to spend. */
export function useModelSource(
  owner: string | null,
  saved: SavedKeys = NONE_SAVED,
  house: HouseModel = { status: "off" },
) {
  const [provider, setProviderState] = useState<ProviderId>(() => remembered().provider);
  const [model, setModel] = useState(() => remembered().model);
  const [key, setKeyState] = useState(() => keptKey(remembered().provider, remembered().address));
  const [address, setAddressState] = useState(() => remembered().address);
  // A model of the person's own is one they keyed, or one that takes no key that they chose (one on
  // this computer): either answers in place of Brainstorm AI.
  const [own, setOwnState] = useState(
    () => !!key.trim() || (providerOf(remembered().provider).keyless && !!remembered().model.trim()),
  );
  // Another account in the same tab starts with no key, from its first render.
  const [whose, setWhose] = useState(owner);
  if (whose !== owner) {
    setWhose(owner);
    setKeyState("");
    setOwnState(false);
  }
  const [first] = useState(owner);
  useEffect(() => {
    if (owner !== first) keepKey("");
  }, [owner, first]);
  /** Where the model is reached: the provider's own address, or the one the person gave. */
  const addressProblem = providerOf(provider).url ? null : problemWith(address);
  const url = reachedAt(provider, address);
  // A key for this session answers once it is asked for and is whole: typed, or of a provider that
  // takes none. Otherwise the saved one does.
  const typedWhole = !!key.trim() || (providerOf(provider).keyless && !!url);
  // Of several saved, the one the person picked, now or last time here. Else the first, which is
  // the one every app uses. A pick that is no longer on the list is no pick.
  const [pickedKey, setPickedKey] = useState<{ owner: string | null; key: AgentKey } | null>(null);
  const savedKeys = saved.status === "ready" ? saved.keys : [];
  // A pick made now is told by the key itself, which is in hand: two at one provider can end the
  // same. One from last time is told by what this browser kept of it, which is never the key.
  const pickedHere =
    pickedKey?.owner === owner
      ? savedKeys.find((k) => k.url === pickedKey.key.url && k.key === pickedKey.key.key)
      : undefined;
  const marked = pickedKey?.owner === owner ? markOf(pickedKey.key) : savedChoices(owner).key;
  const savedKey: AgentKey | null =
    pickedHere ??
    ((marked && savedKeys.find((k) => markOf(k).at === marked.at && markOf(k).ends === marked.ends)) ||
      (savedKeys[0] ?? null));
  // A saved key answers unless a key for this session is asked for and whole; with neither, Brainstorm
  // AI does, where it is offered; a session's key, once asked for, is the one being connected.
  // Brainstorm AI answers only where nothing of the person's own is saved, or what is can't be
  // read by this account: a key that is there but locked, or whose signer didn't answer, is
  // theirs to unlock first (the setup card says how), never passed over for their plan.
  const nothingSaved =
    saved.status === "none" || saved.status === "unreadable" || (saved.status === "ready" && savedKeys.length === 0);
  // Named as their model (lib/houseChoice), it answers over their saved keys too, and whatever waits
  // to be unlocked: only a key typed for this session, once whole, answers in its place.
  const [houseNamed, nameHouse] = useHouseChoice(owner);
  const typedAnswers = own && typedWhole;
  const houseReady = house.status === "ready";
  const using: { from: "saved"; key: AgentKey } | { from: "house"; model: string } | { from: "typed" } =
    houseNamed && houseReady && !typedAnswers
      ? { from: "house", model: house.model }
      : savedKey && !typedAnswers
        ? { from: "saved", key: savedKey }
        : !savedKey && !own && nothingSaved && houseReady
          ? { from: "house", model: house.model }
          : { from: "typed" };
  // The model picked for a saved key, by where the key is for: what was picked now, or last time here.
  const [pickedModels, setPickedModels] = useState<{ owner: string | null; at: Record<string, string> }>({
    owner,
    at: {},
  });
  const pickedNow = pickedModels.owner === owner ? pickedModels.at : {};
  const savedAt = savedKey ? apiRoot(savedKey.url) : "";
  const savedModel = savedKey
    ? (pickedNow[savedAt] ?? savedChoices(owner).models[savedAt] ?? chosenAt(savedKey.url))
    : "";
  const connected =
    using.from === "house"
      ? true
      : using.from === "saved"
        ? !!savedModel.trim()
        : !!url && !!model.trim() && typedWhole;
  // Whose model the setup card shows and changes: the session key's from the moment one is asked
  // for, though the saved key answers until that one is whole. A model named for the one is never
  // written over the other's.
  const cardIsTyped = own || !savedKey;
  return {
    provider,
    /** The model that will be asked: the one picked for whichever key answers, or Brainstorm AI's. */
    model: using.from === "house" ? using.model : using.from === "saved" ? savedModel : model,
    /** Whether Brainstorm AI is offered here, being asked about, or not. */
    house: house.status,
    /** Whether the person named Brainstorm AI as their model, over their saved keys (lib/houseChoice). */
    houseNamed,
    /** The model on the setup card, which is the session key's once one is asked for. */
    modelOnCard: cardIsTyped ? model : savedModel,
    key,
    /** Whose key answers: one saved in the person's AI model settings, or one typed for this session. */
    using,
    /** Whether a key for this session has been asked for, over the saved ones. */
    own,
    /** Asked for, or let go: let go, the key typed for this session goes with it. */
    setOwn: (next: boolean) => {
      setOwnState(next);
      if (!next) {
        setKeyState("");
        keepKey("");
        // A model on this computer, chosen once, is a model of their own on the next visit too
        // (`own` starts from it): let go, it is forgotten, so Brainstorm AI answers then as now.
        if (providerOf(provider).keyless) forgetKeylessModel();
      }
    },
    /**
     * Brainstorm AI, asked for by name, from now on on this device, over the saved keys too: a key
     * typed for this session is let go, as `setOwn(false)` lets it go.
     */
    pickHouse: () => {
      nameHouse(true);
      setOwnState(false);
      setKeyState("");
      keepKey("");
      if (providerOf(provider).keyless) forgetKeylessModel();
    },
    /**
     * Where the saved keys stand, the ones there are to pick from, the one that answers when no
     * key is typed, and the ask that unlocks them.
     */
    saved: {
      status: saved.status,
      keys: savedKeys,
      key: savedKey,
      unlock: saved.reveal,
      /** Found, and the signer hasn't opened them yet: the wait that can last (hooks/useAgentKeys). */
      opening: saved.status === "loading" && !!saved.opening,
      /** What the signer said, where it couldn't read them. */
      ...(saved.status === "failed" && { error: saved.error }),
    } as {
      status: SavedKeys["status"];
      keys: AgentKey[];
      key: AgentKey | null;
      unlock: () => void;
      opening: boolean;
      error?: string;
    },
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
      setAddressState("");
      setKeyState("");
      keepKey("");
    },
    /** Names the model on the setup card: for the session's key where that card is up, else the saved key's. */
    setModel: (next: string) => {
      if (cardIsTyped) setModel(next);
      else setPickedModels({ owner, at: { ...pickedNow, [savedAt]: next } });
    },
    /** Back from Brainstorm AI to the saved key: naming it is let go, here and wherever it is read. */
    backToSaved: () => nameHouse(false),
    /** Another of the person's saved keys, from now on in this browser: Brainstorm AI, if named, is let go. */
    pickSaved: (next: AgentKey) => {
      nameHouse(false);
      setPickedKey({ owner, key: next });
      keepSavedChoices(owner, { ...savedChoices(owner), key: markOf(next) });
    },
    setKey: (next: string) => {
      // A key typed is a key for this session asked for.
      if (next.trim()) setOwnState(true);
      setKeyState(next);
      keepKey(next.trim(), provider, address);
    },
    /** What services/addModel needs to reach the model, remembered (less the key) for next time. */
    connection: (): ModelKey => {
      if (using.from === "house") return { url: houseRoot(), key: "", model: using.model };
      if (using.from === "saved") {
        const kept = savedChoices(owner);
        keepSavedChoices(owner, { ...kept, models: { ...kept.models, [savedAt]: savedModel.trim() } });
        return { url: savedAt, key: using.key.key, model: savedModel.trim() };
      }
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
  const url = reachedAt(provider, address);
  const { open, speaks, keyless } = providerOf(provider);
  // Typed by hand, the address is some other host's name at each letter: it is asked once it settles, as a key is.
  const typed = providerOf(provider).url === null;
  return useModelsAt({ provider, url, key, open, speaks, keyless, settles: typed || !!key.trim() });
}

/**
 * The models a saved key can be asked for, read where the key is for. Asked at once: a saved key
 * is whole, with no letters still to come. Nothing is asked while no saved key is in use.
 */
export function useSavedKeyModels(saved: AgentKey | null): ProviderModels {
  const url = saved ? apiRoot(saved.url) : "";
  const preset = saved ? presetForUrl(saved.url) : undefined;
  return useModelsAt({
    provider: `saved:${url}`,
    url,
    key: saved?.key ?? "",
    // A list anyone may read is read whatever the key; one saved with no key is a runner that takes none.
    open: preset?.id === "openrouter" || preset?.id === "routstr" || (!!saved && !saved.key),
    ...(preset?.id === "routstr" && { speaks: "routstr" as const }),
    keyless: !!saved && !saved.key,
    settles: false,
    has: !!saved,
  });
}

/** `settles`: whether what is asked with is still being typed, and so is left to stop before it is asked. */
function useModelsAt({
  provider,
  url,
  key,
  open,
  speaks,
  keyless = false,
  settles,
  has = true,
}: {
  provider: string;
  url: string;
  key: string;
  open: boolean;
  speaks?: "routstr";
  /** It takes no key: its list is asked for with none. */
  keyless?: boolean;
  settles: boolean;
  /** Whether there is anywhere to ask at all: with nowhere, a key is what's missing. */
  has?: boolean;
}): ProviderModels {
  const given = key.trim();
  const asks = !!url && (open || !!given);
  const [answer, setAnswer] = useState<{ provider: string; url: string; key: string; list: ModelList } | null>(null);
  const [listed, setListed] = useState<{ provider: string; url: string; models: ListedModel[] } | null>(null);
  useEffect(() => {
    if (!asks) return;
    // An answer for a key since changed is let go.
    let current = true;
    const timer = setTimeout(
      () => {
        void listModels({ url, key: given, ...(speaks && { as: speaks }), ...(keyless && { keyless: true }) })
          .catch((): ModelList => ({ status: "unreachable" }))
          .then((list) => {
            if (!current) return;
            setAnswer({ provider, url, key: given, list });
            if (list.status === "ready") setListed({ provider, url, models: list.models });
          });
      },
      settles ? SETTLED_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [asks, provider, url, given, speaks, keyless, settles]);
  if (!has) return { status: "needs-key", models: [], key: "unchecked" };
  if (!url) return { status: "needs-address", models: [], key: "unchecked" };
  if (!asks) return { status: "needs-key", models: [], key: "unchecked" };
  const now = answer?.provider === provider && answer.url === url && answer.key === given ? answer.list : null;
  return {
    status: now?.status ?? "loading",
    models: listed?.provider === provider && listed.url === url ? listed.models : [],
    key: now?.status === "ready" ? now.key : "unchecked",
  };
}
