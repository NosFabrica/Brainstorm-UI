/**
 * The searches on the person's dashboard, read for the chat (lib/assistant/search/kept `my_searches`):
 * each as its card reads it, all at once. Reading them here isn't looking at them there, so the
 * dashboard keeps its counts.
 */
import { nameOf, type NamedProfile } from "@/lib/displayName";
import type { KeptRead } from "@/lib/assistant/search/kept";
import { fetchProfileMap } from "@/services/nostr";
import { lookAtSearches, savedSearches, searchesLocked } from "@/services/savedSearches";
import { byFollows, readNewest } from "@/services/savedSearchNewest";
import type { SearchPov } from "@/services/search";
import { fetchContactList, getFollowedPubkeys } from "@/services/socialActions";

/** The newest of each whose authors are named. */
const NAMED = 3;

export async function readKept(me: string, pov: SearchPov): Promise<KeptRead> {
  await lookAtSearches(me);
  const all = savedSearches(me);
  const follows = all.some((s) => byFollows(s.query)) ? getFollowedPubkeys(await fetchContactList(me)) : undefined;
  const read = await Promise.all(
    all.map((s) => readNewest(me, s, { pov, follows: byFollows(s.query) ? follows : undefined }).catch(() => null)),
  );
  const authors = [...new Set(read.flatMap((r) => r?.events.slice(0, NAMED).map((e) => e.pubkey) ?? []))];
  const profiles: ReadonlyMap<string, NamedProfile> = authors.length
    ? await fetchProfileMap(authors, 4000, { warm: false }).catch(() => new Map())
    : new Map();
  return {
    locked: searchesLocked(me),
    searches: all.map(({ query, tab }, i) => ({
      query,
      tab,
      fresh: read[i]?.fresh.size ?? null,
      newest: (read[i]?.events.slice(0, NAMED) ?? []).map((event) => ({
        event,
        author: nameOf(event.pubkey, profiles),
      })),
    })),
  };
}
