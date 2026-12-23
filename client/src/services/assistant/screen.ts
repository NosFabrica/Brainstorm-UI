/**
 * Reads what is on the person's screen for the chat (lib/assistant/screen), in the browser: a post's
 * conversation as its page reads it, in one ask with it; a person's posts, a topic and a search as
 * the Search page finds them. Reads only.
 */
import { nip19, type NostrEvent } from "nostr-tools";
import type { ReadScreen, ScreenRead } from "@/lib/assistant/screen/screen";
import { SEARCH_TABS, type SearchTabName } from "@/lib/assistant/search/search";
import { askAnswer } from "@/lib/askOnce";
import { coordinateOf } from "@/lib/dlistFields";
import { nameOf } from "@/lib/displayName";
import { eventStore } from "@/lib/eventStore";
import { inTime } from "@/lib/inTime";
import { replyRefs } from "@/lib/noteRefs";
import { PROFILE_RELAYS } from "@/lib/relays";
import { runAssistantSearch } from "@/services/assistant/search";
import { loadEventForPage } from "@/services/eventPageLoad";
import { fetchProfileMap } from "@/services/nostr";
import { askBelow, askReplies, belowKey, heldBelow, REPLIES_WINDOW, repliesKey } from "@/services/threadReplies";
import { lookupTrustSignals } from "@/services/trustSignals";

/** Replies or results the model reads, at most. */
const READ_MOST = 40;
/** How long the replies further down are waited for. */
const BELOW_MS = 4_000;

type Lens = { me: string; pov: Parameters<typeof runAssistantSearch>[1]["pov"] };

/** Of more than can be read, those by the people most trusted; in the order they were written either way. */
async function worthReading(all: NostrEvent[]): Promise<NostrEvent[]> {
  const inOrder = (some: NostrEvent[]) => [...some].sort((a, b) => a.created_at - b.created_at);
  if (all.length <= READ_MOST) return inOrder(all);
  const authors = [...new Set(all.map((e) => e.pubkey))];
  const trust = new Map(
    await Promise.all(authors.map(async (pk) => [pk, (await lookupTrustSignals(pk)).influence ?? 0] as const)),
  );
  return inOrder(
    [...all].sort((a, b) => trust.get(b.pubkey)! - trust.get(a.pubkey)!).slice(0, READ_MOST), // prettier-ignore
  );
}

/** The replies to those replies, and to them in turn, as the page nests them. */
async function readBelow(pageId: string, direct: NostrEvent[]): Promise<NostrEvent[]> {
  const key = belowKey(pageId, direct);
  if (!key) return [];
  const asked = askAnswer(key, REPLIES_WINDOW, () => askBelow(pageId, direct, PROFILE_RELAYS));
  const held = () => heldBelow(pageId, direct);
  return ((await inTime(asked, held, BELOW_MS)) ?? held()) as NostrEvent[];
}

async function readConversation(post: NostrEvent): Promise<ScreenRead> {
  const coord = post.kind >= 30_000 && post.kind < 40_000 ? (coordinateOf(post) ?? undefined) : undefined;
  const { rootId, parentId } = replyRefs(post);
  const above = [...new Set([rootId, parentId])].filter((id): id is string => !!id && id !== post.id);
  const [replies, ...parents] = await Promise.all([
    askAnswer(repliesKey(post.id, coord), REPLIES_WINDOW, () => askReplies(post.id, coord, PROFILE_RELAYS)),
    ...above.map(async (id) => eventStore.getEvent(id) ?? (await loadEventForPage({ id }).catch(() => []))[0]),
  ]);
  if (!replies) throw new Error("the relays didn't answer");
  const direct = [...new Map((replies as NostrEvent[]).map((e) => [e.id, e])).values()].filter((e) => e.id !== post.id);
  const all = [...direct, ...(await readBelow(post.id, direct))];
  const found = await worthReading(all);
  const said = parents.filter((e): e is NostrEvent => !!e);
  const profiles = await fetchProfileMap([...new Set([...said, ...found].map((e) => e.pubkey))], 4000).catch(
    () => new Map(),
  );
  const named = (event: NostrEvent) => ({ event, author: nameOf(event.pubkey, profiles) });
  return { above: said.map(named), found: found.map(named), total: all.length };
}

export async function readScreen(on: Exclude<ReadScreen, { kind: "list" }>, { me, pov }: Lens): Promise<ScreenRead> {
  if (on.kind === "post") return readConversation(on.on.event);
  const [query, tab]: [string, SearchTabName] =
    on.kind === "person"
      ? [`from:${nip19.npubEncode(on.pubkey)} sort:recent`, "notes"]
      : on.kind === "topic"
        ? [`#${on.tag} sort:recent`, "notes"]
        : [on.query, on.tab in SEARCH_TABS ? (on.tab as SearchTabName) : "all"];
  const { found } = await runAssistantSearch({ query, tab, limit: READ_MOST }, { pov, userPubkey: me });
  return { found, total: found.length };
}
