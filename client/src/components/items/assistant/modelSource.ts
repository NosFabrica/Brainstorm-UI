/**
 * Where the assistant's model comes from: Brainstorm AI, or a key the person saved in their AI
 * model settings, and the model asked of it. The one place that knows, so the drawer doesn't.
 *
 * One of these is held for the whole assistant, not per conversation, whichever list is being
 * added to.
 *
 * Brainstorm AI (lib/houseModel) answers by default: the model Brainstorm runs, counted against
 * the reader's plan, so nothing has to be brought. A key the person saved answers in its place,
 * unless they named Brainstorm AI as their model (lib/houseChoice): then it answers over their
 * saved keys too (docs/adr/0014).
 *
 * The key is the one saved in their AI model settings (kind 12000, hooks/useAgentKeys), read here
 * and never written. The chat asks for no key of its own: a model of the person's own is added in
 * Settings, once, for every app that reads it. The model itself never sees the key
 * (services/assistant/model sends it to the provider).
 */
import { useEffect, useState } from "react";
import type { AgentKeysState } from "@/hooks/useAgentKeys";
import { FEATURES } from "@/config/featureFlags";
import { useHouseChoice } from "@/hooks/useHouseChoice";
import { accountKey } from "@/lib/accountStorage";
import { apiRoot, keyEnding, presetForUrl, type AgentKey } from "@/lib/agentKeys";
import { houseModelFor, houseRoot, type HouseModel, type ModelJob } from "@/lib/houseModel";
import type { ModelKey } from "@/services/assistant/model";
import { listModels, type ListedModel, type ModelList } from "@/services/modelCatalog";

/**
 * The person's saved AI model keys (kind 12000, hooks/useAgentKeys): saved once in Settings, by this
 * app or another, and read here. The chat never writes them.
 */
export type SavedKeys = AgentKeysState & { reveal: () => void };
const NONE_SAVED: SavedKeys = { status: "none", reveal: () => {} };

/**
 * The model chosen for a saved key's provider, where one is (lib/agentKeys `AGENT_PRESETS`): a
 * saved key is then all a person brings. Each is a name its provider listed on 2026-12-02; another
 * is picked from the provider's own list (`useSavedKeyModels`).
 */
const chosenAt = (url: string): string => presetForUrl(url)?.model ?? "";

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

function keepSavedChoices(owner: string | null, choices: SavedChoices) {
  if (!owner) return;
  try {
    localStorage.setItem(accountKey("brainstorm_assistant_model", owner), JSON.stringify(choices));
  } catch {
    // A browser that keeps nothing asks again next time.
  }
}

/** `owner` is whose assistant this is: one account's key and choices are not the next one's. */
export function useModelSource(
  owner: string | null,
  saved: SavedKeys = NONE_SAVED,
  house: HouseModel = { status: "off" },
) {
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
  // Brainstorm AI answers where nothing of the person's own is saved, or what is can't be read by
  // this account. A key that is there but locked, or whose signer didn't answer, is theirs to
  // unlock first (the setup card says how), never passed over for their plan.
  const nothingSaved =
    saved.status === "none" || saved.status === "unreadable" || (saved.status === "ready" && savedKeys.length === 0);
  // Named as their model (lib/houseChoice), it answers over their saved keys too, and whatever waits to be unlocked.
  const [houseNamed, nameHouse] = useHouseChoice(owner);
  const houseReady = house.status === "ready";
  // Asked to think longer: kept while the page is open and no longer, as it can use a plan up faster.
  const [thinkingFor, setThinkingFor] = useState<{ owner: string | null } | null>(null);
  const offersThinking = FEATURES.chatReasoning && house.status === "ready" && !!house.reasoning;
  const chatJob: ModelJob = offersThinking && thinkingFor?.owner === owner ? "reasoning" : "chat";
  const using: { from: "saved"; key: AgentKey } | { from: "house"; model: string } | { from: "none" } =
    houseReady && (houseNamed || (!savedKey && nothingSaved))
      ? { from: "house", model: houseModelFor(house, chatJob) }
      : savedKey
        ? { from: "saved", key: savedKey }
        : { from: "none" };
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
  const connected = using.from === "house" || (using.from === "saved" && !!savedModel.trim());
  return {
    /** The model the chat will ask: Brainstorm AI's, or the one picked for the saved key that answers. */
    model: using.from === "house" ? using.model : using.from === "saved" ? savedModel : "",
    /** Whether Brainstorm AI is offered here, being asked about, couldn't be asked just now, or not. */
    house: house.status,
    /** Asks again at once whether Brainstorm AI is offered, where the last ask couldn't reach the server. */
    retryHouse: house.status === "unreachable" ? house.retry : undefined,
    /** Whether the person named Brainstorm AI as their model, over their saved keys (lib/houseChoice). */
    houseNamed,
    /** What answers: Brainstorm AI, a key saved in the person's AI model settings, or nothing yet. */
    using,
    /**
     * Whether the chat was asked to think longer, and the way to ask, where Brainstorm AI answers and has a model
     * for it; null elsewhere. It changes the chat's model only, never the one that helps with words or photos.
     */
    thinking:
      using.from === "house" && offersThinking
        ? { on: chatJob === "reasoning", set: (on: boolean) => setThinkingFor(on ? { owner } : null) }
        : null,
    /** Brainstorm AI, asked for by name, from now on on this device, over the saved keys too. */
    pickHouse: () => nameHouse(true),
    /**
     * Where the saved keys stand, the ones there are to pick from, the one that answers, and the
     * ask that unlocks them.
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
    /** A model is in hand to ask: Brainstorm AI, or a saved key and a model for it. */
    connected,
    /** Names the model asked of the saved key that answers. */
    setModel: (next: string) => setPickedModels({ owner, at: { ...pickedNow, [savedAt]: next } }),
    /** Back from Brainstorm AI to the saved key: naming it is let go, here and wherever it is read. */
    backToSaved: () => nameHouse(false),
    /** Another of the person's saved keys, from now on in this browser: Brainstorm AI, if named, is let go. */
    pickSaved: (next: AgentKey) => {
      nameHouse(false);
      setPickedKey({ owner, key: next });
      keepSavedChoices(owner, { ...savedChoices(owner), key: markOf(next) });
    },
    /**
     * What services/assistant/model needs to reach the model, the saved key's model remembered for
     * next time. Brainstorm AI has a model for each job; a saved key's one does them all.
     */
    connection: (job: ModelJob = "chat"): ModelKey => {
      if (using.from === "house" && house.status === "ready") {
        const model = houseModelFor(house, job === "chat" ? chatJob : job);
        return { url: houseRoot(), key: "", model, ...(model !== house.model && { instead: house.model }) };
      }
      // Asked for only once `connected`: a turn is never started with nothing to think with.
      if (using.from !== "saved") throw new Error("No AI model is connected.");
      const kept = savedChoices(owner);
      keepSavedChoices(owner, { ...kept, models: { ...kept.models, [savedAt]: savedModel.trim() } });
      return { url: savedAt, key: using.key.key, model: savedModel.trim() };
    },
  };
}

export type ModelSource = ReturnType<typeof useModelSource>;

export interface ProviderModels {
  /**
   * `needs-key`: this provider lists its models only for a key. `refused`: it refused the key.
   * `unreachable`: it couldn't be asked, which is not the same as having no models.
   */
  status: "loading" | ModelList["status"];
  /** What there is to pick from: the last list the provider gave, which a refused key doesn't take away. */
  models: ListedModel[];
  /** Whether the provider took the key. */
  key: "accepted" | "unchecked";
}

/**
 * The models a saved key can be asked for, read where the key is for (services/modelCatalog), and
 * whether the provider took the key. Asked at once: a saved key is whole. Nothing is asked while
 * no saved key is in use.
 */
export function useSavedKeyModels(saved: AgentKey | null): ProviderModels {
  const url = saved ? apiRoot(saved.url) : "";
  const preset = saved ? presetForUrl(saved.url) : undefined;
  const key = saved?.key.trim() ?? "";
  // One saved with no key is a runner that takes none, on this computer: its list is asked for with none.
  const keyless = !!saved && !key;
  // A list anyone may read is read whatever the key.
  const open = preset?.id === "openrouter" || preset?.id === "routstr" || keyless;
  const speaks = preset?.id === "routstr" ? ("routstr" as const) : undefined;
  const asks = !!url && (open || !!key);
  const [answer, setAnswer] = useState<{ url: string; key: string; list: ModelList } | null>(null);
  const [listed, setListed] = useState<{ url: string; models: ListedModel[] } | null>(null);
  useEffect(() => {
    if (!asks) return;
    // An answer for a key since changed is let go.
    let current = true;
    void listModels({ url, key, ...(speaks && { as: speaks }), ...(keyless && { keyless: true }) })
      .catch((): ModelList => ({ status: "unreachable" }))
      .then((list) => {
        if (!current) return;
        setAnswer({ url, key, list });
        if (list.status === "ready") setListed({ url, models: list.models });
      });
    return () => {
      current = false;
    };
  }, [asks, url, key, speaks, keyless]);
  if (!asks) return { status: "needs-key", models: [], key: "unchecked" };
  const now = answer?.url === url && answer.key === key ? answer.list : null;
  return {
    status: now?.status ?? "loading",
    models: listed?.url === url ? listed.models : [],
    key: now?.status === "ready" ? now.key : "unchecked",
  };
}
