/**
 * The lists the assistant can add to, and what each knows of its own things:
 * how to read what's written for one (`tidy`), and what it can find out before
 * a thing is listed (`verify`, which may suggest values), and a few things
 * someone might say to add to it (`starters`). A list not here has no adding
 * by asking. Which lists are on is decided here, in code: no prompt
 * switches one on.
 */
import { BYLINE_FIELD, HANDLE_FIELD, githubHandleOf } from "@/components/items/githubAccount";
import { conceptOfView, conceptViewOf, type ConceptViewKey } from "@/config/dictionary";
import type { AddDeps } from "@/lib/addAgent";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { coordinateOf } from "@/lib/dlistFields";
import type { DictionaryItem } from "@/services/dictionary";
import { fetchGitHubAccount, githubAccountExists } from "@/services/github";

export type ReadyList = Required<Pick<AddDeps<DictionaryItem>, "verify" | "tidy">> & {
  /** Things to say, offered while nothing has been said: each shows one thing the list can take. */
  starters: readonly string[];
  /** Who `verify` asks, by name, for saying so while it does. */
  asks: string;
};

const READY: Partial<Record<ConceptViewKey, ReadyList>> = {
  "github-account": {
    asks: "GitHub",
    starters: ["Add octocat, GitHub's mascot", "Add hubot and monalisa", "Add https://github.com/dependabot"],
    tidy: (values) =>
      values[HANDLE_FIELD] ? { ...values, [HANDLE_FIELD]: githubHandleOf(values[HANDLE_FIELD]) } : values,
    verify: async (values) => {
      const handle = values[HANDLE_FIELD]?.trim() ?? "";
      // GitHub not answering is not GitHub saying no: the item's page will show what it finds.
      if ((await githubAccountExists(handle)) === false)
        return { ok: false, why: `GitHub has no account named ${handle}.` };
      // Accounts on the list are described by the name GitHub has for them, where it has one.
      const name = (await fetchGitHubAccount(handle))?.name?.trim();
      return name ? { ok: true, suggests: { [BYLINE_FIELD]: name } } : { ok: true };
    },
  },
};

/** What the assistant knows of this list, or null: it can't add to it. */
export function readyFor(header: HeaderEvent): ReadyList | null {
  const view = conceptViewOf(coordinateOf(header));
  return (view && READY[view]) || null;
}

/** The list the assistant adds to away from any list's own page: the first one that's on. */
export const DEFAULT_LIST: string | null =
  (Object.keys(READY) as ConceptViewKey[]).map(conceptOfView).find(Boolean) ?? null;
