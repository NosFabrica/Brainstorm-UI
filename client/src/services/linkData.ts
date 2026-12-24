/**
 * The data behind a link someone is reaching for (lib/linkIntent), asked for
 * under the keys its page reads: a person's profile, or the first page of
 * their followers or of whom they follow. Everything else is its page's code
 * alone, and a conversation is never touched: nothing of the reader's messages
 * is asked for because a pointer passed.
 */
import { warmProfile } from "@/hooks/useLiveProfile";
import { queryClient } from "@/lib/queryClient";
import { decodeShareId } from "@/lib/shareId";
import { connectionListOptions, openingView } from "@/services/queries/connectionList";
import { prefetchSharePage } from "@/services/queries/sharePage";

const PERSON = /^\/p\/([^/]+)(?:\/(followers|following))?\/?$/;

export function warmLinkData(path: string): void {
  const [, id, list] = PERSON.exec(path) ?? [];
  const person = id ? decodeShareId(id) : null;
  if (!person) return;
  // A profile's own row, first for both: its name heads the list too.
  warmProfile(person.pubkey, person.relays);
  if (list) {
    void queryClient.prefetchInfiniteQuery(
      connectionListOptions(person.pubkey, list as "followers" | "following", openingView()),
    );
  } else prefetchSharePage(queryClient, person.pubkey);
}
