/**
 * Who answered the posts on a page of cards. A page draws many at once, so the ones asked about
 * within a moment go in one ask of the relays, and each is given its own answers. The same events its
 * own page lists (services/threadReplies), so a card's number is what opening it shows.
 */
import type { Filter } from "applesauce-core/helpers/filter";
import type { NostrEvent } from "nostr-tools";
import { requestAll } from "@/lib/relayRequest";
import { CONTENT_RELAYS, SEARCH_RELAY } from "@/lib/relays";
import { fetchFromSearchRelayByFilters } from "@/services/nostr";
import { NIP22_KINDS } from "@/services/threadReplies";

/** Posts in one ask, at most: more go in another. */
export const ASKED_AT_ONCE = 25;
const GATHER_MS = 50;
// The search relay is asked its own way, beside them.
const RELAYS = CONTENT_RELAYS.filter((r) => r !== SEARCH_RELAY);
const TIMEOUT_MS = 7000;
/** Answers to one ask, at most. */
const LIMIT = 500;

interface Waiting {
  id: string;
  /** `kind:pubkey:d`, for what is commented on by address: an article. */
  address?: string;
  resolve: (answers: NostrEvent[]) => void;
}
let waiting: Waiting[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;

/** Whether an event answers a post, or something under it: by the names services/threadReplies asks for. */
const answers = ({ id, address }: Waiting) => {
  const names: Record<string, string | undefined> = { e: id, E: id, a: address, A: address };
  return (event: NostrEvent) => event.id !== id && event.tags.some((t) => !!t[1] && names[t[0]] === t[1]);
};

async function ask(asked: Waiting[]): Promise<void> {
  const ids = [...new Set(asked.map((a) => a.id))];
  const addresses = [...new Set(asked.flatMap((a) => a.address ?? []))];
  const filters: Filter[] = [
    { "#e": ids, kinds: [1, ...NIP22_KINDS], limit: LIMIT },
    { "#E": ids, kinds: NIP22_KINDS, limit: LIMIT },
  ];
  if (addresses.length)
    filters.push(
      { "#A": addresses, kinds: NIP22_KINDS, limit: LIMIT },
      { "#a": addresses, kinds: NIP22_KINDS, limit: LIMIT },
    );
  const none = () => [] as NostrEvent[];
  const [some, more] = await Promise.all([
    requestAll(RELAYS, filters, TIMEOUT_MS).catch(none),
    fetchFromSearchRelayByFilters(filters as Record<string, unknown>[], TIMEOUT_MS).catch(none),
  ]);
  const all = [...new Map([...some, ...more].map((e) => [e.id, e])).values()];
  for (const one of asked) one.resolve(all.filter(answers(one)));
}

function flush(): void {
  timer = undefined;
  const all = waiting;
  waiting = [];
  for (let i = 0; i < all.length; i += ASKED_AT_ONCE) void ask(all.slice(i, i + ASKED_AT_ONCE));
}

/** What answers a post, asked for along with the others on the page. Never rejects. */
export function askAnswersTo(id: string, address?: string): Promise<NostrEvent[]> {
  return new Promise((resolve) => {
    waiting.push({ id, address, resolve });
    timer ??= setTimeout(flush, GATHER_MS);
  });
}
