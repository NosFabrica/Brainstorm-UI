/**
 * The signed-in reader's AI usage: the tokens the metered SoundAI gateway has
 * charged them in their Policy's rolling window (brainstorm_server ADR
 * ai-gateway/0001, `GET /user/aiUsage`).
 */

import { authenticatedFetch, getBrainstormApi } from "./core";

/** `GET /user/aiUsage`'s `data`, as the server sends it. */
export interface AiUsageView {
  used_tokens: number;
  /** Null: no limit on this Policy. 0: no AI on it. */
  limit_tokens: number | null;
  window_seconds: number;
  /** Set only at or over a limit above 0: when enough usage has aged out. */
  resets_at: string | null;
  /** The Policy's name. */
  policy: string | null;
  /** What `used_tokens` went on, adding up to it. Not sent before brainstorm_server#228. */
  by_use?: { use: string; tokens: number }[];
}

/** One line of `GET /user/aiUsage/activity`: the calls of one paper, or of one chat (brainstorm_server#228). */
export interface AiActivityView {
  /** `paper`, `chat`, `words`, `photo` or `other`. */
  use: string;
  scheduled: boolean;
  started_at: string;
  tokens: number;
  calls: number;
}

export const aiUsageApi = {
  /**
   * Null when this server has no AI gateway: it answers 404 while
   * `AI_GATEWAY_ENABLED` is off. A server from before the gateway has no such
   * route, and there `/user/aiUsage` is the public `/user/{pubkey}` lookup,
   * which answers 200 with an empty profile: a `data` with no `used_tokens`
   * is that, and also no gateway. Any other failure throws, so "couldn't
   * read it" never reads as "no AI here".
   */
  async getAiUsage(timeoutMs: number = 15000): Promise<AiUsageView | null> {
    const response = await authenticatedFetch(`${getBrainstormApi()}/user/aiUsage`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Failed to fetch AI usage (${response.status})`);
    }
    const json = await response.json();
    const data = json?.data;
    // Not a usage summary at all: the profile an older server answers with.
    if (!data || typeof data !== "object" || !("used_tokens" in data)) return null;
    return data as AiUsageView;
  },

  /**
   * A page of what the tokens were spent on, newest first, and the number of the next older page.
   * Null where the server keeps no such list: a 404, or an answer that isn't one.
   */
  async getAiActivity(
    page: number = 1,
    timeoutMs: number = 15000,
  ): Promise<{ lines: AiActivityView[]; older: number | null } | null> {
    const response = await authenticatedFetch(`${getBrainstormApi()}/user/aiUsage/activity?page=${page}&size=50`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`Failed to fetch AI activity (${response.status})`);
    }
    const json = await response.json();
    const data = json?.data;
    if (!Array.isArray(data?.items)) return null;
    return { lines: data.items as AiActivityView[], older: Number(data.pages) > page ? page + 1 : null };
  },
};
