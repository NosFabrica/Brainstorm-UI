/**
 * The models a provider offers, asked of the provider itself from the
 * reader's browser (as services/assistant/model asks it for an answer), so the list
 * a person picks from is never ours to keep up. Asking also says whether the
 * provider takes the person's key, before the first thing is said to a model.
 *
 * The key goes only to the provider it is for, only over https or to this
 * computer (lib/agentKeys `isSecureAgentUrl`), and only where the provider needs it: a
 * list anyone may read is read without it. Nothing here stores the key.
 */
import { isSecureAgentUrl } from "@/lib/agentKeys";

export interface ListedModel {
  /** As the provider names it, and as it is asked for: "claude-opus-5-5". */
  id: string;
  /** As the provider shows it to people, where it says; else the id. */
  name: string;
}

export type ModelList =
  /** `key`: whether the provider took the key, or wasn't asked about one (none given, or it couldn't be asked). */
  | { status: "ready"; models: ListedModel[]; key: "accepted" | "unchecked" }
  /** This provider lists its models only for a key, and none was given. */
  | { status: "needs-key" }
  /** The provider refused the key. */
  | { status: "refused" }
  /** The provider couldn't be asked, or answered with an error: not the same as having no models. */
  | { status: "unreachable" };

type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const rows = (body: unknown): Record<string, unknown>[] => {
  const data = (body as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
};
/**
 * A key that isn't one is answered 401. A 403 is a key that may not do this one thing (read the
 * list), which says nothing of whether it may talk to a model: not called refused.
 */
const refuses = (status: number) => status === 401;

async function ask(
  fetcher: Fetcher,
  url: string,
  headers: Record<string, string>,
): Promise<{ status: number; body: unknown } | null> {
  try {
    const response = await fetcher(url, { method: "GET", headers });
    return { status: response.status, body: response.ok ? await response.json().catch(() => null) : null };
  } catch {
    return null;
  }
}

/**
 * OpenRouter's list is anyone's to read, so it is read without the key, and says which models can
 * call a tool: the assistant drafts by calling one, so a model that can't isn't offered. Whether a
 * key is taken is a question of its own there.
 */
async function openRouter(root: string, key: string, fetcher: Fetcher): Promise<ModelList> {
  const [list, keyed] = await Promise.all([
    ask(fetcher, `${root}/models`, {}),
    key ? ask(fetcher, `${root}/key`, { Authorization: `Bearer ${key}` }) : null,
  ]);
  if (keyed && refuses(keyed.status)) return { status: "refused" };
  if (!list || list.status !== 200) return { status: "unreachable" };
  const models = rows(list.body).flatMap((row): ListedModel[] => {
    const id = str(row.id);
    const can = Array.isArray(row.supported_parameters) ? (row.supported_parameters as unknown[]) : [];
    return id && can.includes("tools") ? [{ id, name: str(row.name) ?? id }] : [];
  });
  return { status: "ready", models, key: keyed?.status === 200 ? "accepted" : "unchecked" };
}

/**
 * A provider that lists its models for a key: the list is what that key can use. Being given one
 * is the key being taken only where the provider is known to list for a key alone (`proves`): at
 * an address of the person's own, the list may be anyone's to read, and says nothing of the key.
 */
async function keyed(
  url: string,
  headers: Record<string, string>,
  fetcher: Fetcher,
  read: (rows: Record<string, unknown>[]) => ListedModel[],
  proves: boolean,
): Promise<ModelList> {
  const list = await ask(fetcher, url, headers);
  if (list && refuses(list.status)) return { status: "refused" };
  if (!list || list.status !== 200) return { status: "unreachable" };
  return { status: "ready", models: read(rows(list.body)), key: proves ? "accepted" : "unchecked" };
}

/** Anthropic's own names for its models, asked the way it asks a web page to (services/assistant/model). */
const anthropic = (root: string, key: string, fetcher: Fetcher) =>
  keyed(
    `${root}/models?limit=100`,
    { "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
    fetcher,
    (found) =>
      found.flatMap((row): ListedModel[] => {
        const id = str(row.id);
        return id ? [{ id, name: str(row.display_name) ?? id }] : [];
      }),
    true,
  );

/**
 * What an OpenAI-style list holds besides models to talk to: it names every model the key can
 * reach, whatever it is for, and says of none what it does. Left out by what their names say they
 * are for; a model this doesn't know of stays in, and a name typed by hand always works.
 */
const NOT_FOR_TALKING =
  /embed|whisper|tts|dall-e|image|audio|realtime|moderation|transcri|speech|sora|video|babbage|davinci|instruct/i;

/** A Cashu token: money, which whoever is handed it can take. Never sent anywhere only to be asked about. */
const isCashu = (key: string) => /^cashu[AB]/i.test(key);

/** The OpenAI way, which most providers answer in: newest first. */
const openAiNames = (found: Record<string, unknown>[]) =>
  found
    .flatMap((row) => {
      const id = str(row.id);
      return id && !NOT_FOR_TALKING.test(id)
        ? [{ id, name: id, made: typeof row.created === "number" ? row.created : 0 }]
        : [];
    })
    .sort((a, b) => b.made - a.made)
    .map(({ id, name }): ListedModel => ({ id, name }));

/** `own`: OpenAI's own address, which lists for a key alone. */
async function openAiStyle(root: string, key: string, fetcher: Fetcher, own: boolean): Promise<ModelList> {
  if (!isCashu(key)) return keyed(`${root}/models`, { Authorization: `Bearer ${key}` }, fetcher, openAiNames, own);
  // A token is asked about by nobody: the list is read as anyone may, and where it is kept for a
  // key there is none to show. A model's name written by hand works all the same.
  const list = await ask(fetcher, `${root}/models`, {});
  return { status: "ready", models: list?.status === 200 ? openAiNames(rows(list.body)) : [], key: "unchecked" };
}

/**
 * A Routstr node's list is anyone's to read, so it is read without the key, and names each model
 * as that node does, newest first. It doesn't say which can call a tool: none is left out for it.
 *
 * Whether the node knows the key is asked where it answers for a key's balance. Only of a key the
 * node made (`sk-…`): a Cashu token is money, and a node takes all of one the first time it sees
 * it, so a token is never sent to be asked about. It goes when the person says something.
 */
async function routstrNode(root: string, key: string, fetcher: Fetcher): Promise<ModelList> {
  const [list, held] = await Promise.all([
    ask(fetcher, `${root}/models`, {}),
    key.startsWith("sk-") ? ask(fetcher, `${root}/balance/info`, { Authorization: `Bearer ${key}` }) : null,
  ]);
  if (held && refuses(held.status)) return { status: "refused" };
  if (!list || list.status !== 200) return { status: "unreachable" };
  const models = rows(list.body)
    .flatMap((row) => {
      const id = str(row.id);
      return id && row.enabled !== false && !NOT_FOR_TALKING.test(id)
        ? [{ id, name: str(row.name) ?? id, made: typeof row.created === "number" ? row.created : 0 }]
        : [];
    })
    .sort((a, b) => b.made - a.made)
    .map(({ id, name }): ListedModel => ({ id, name }));
  return { status: "ready", models, key: held?.status === 200 ? "accepted" : "unchecked" };
}

/**
 * `as`: how a provider that can be at any address answers, where it isn't the OpenAI way.
 * `keyless`: it takes no key (a runner on the person's computer), and is asked with none.
 */
export async function listModels(
  { url, key, as, keyless }: { url: string; key: string; as?: "routstr"; keyless?: boolean },
  fetcher: Fetcher = (u, init) => fetch(u, init),
): Promise<ModelList> {
  let host: URL;
  try {
    host = new URL(url);
  } catch {
    return { status: "unreachable" };
  }
  const root = url.replace(/\/+$/, "");
  const given = key.trim();
  // A key in cleartext is a key given away (lib/agentKeys).
  if (!isSecureAgentUrl(url, given)) return { status: "unreachable" };
  if (host.host === "openrouter.ai") return openRouter(root, given, fetcher);
  if (as === "routstr") return routstrNode(root, given, fetcher);
  if (!given && keyless) return keyed(`${root}/models`, {}, fetcher, openAiNames, false);
  if (!given) return { status: "needs-key" };
  return host.host === "api.anthropic.com"
    ? anthropic(root, given, fetcher)
    : openAiStyle(root, given, fetcher, host.host === "api.openai.com");
}
