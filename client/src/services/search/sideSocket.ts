/**
 * The side socket as a search's own (lib/searchRelay `leaseSideSearchRelay`). The relay works one
 * socket's requests as a queue, so the Top page asks for its people on the search's socket and for
 * everything else here (probed 2026-12-24, medians of 12 searches: the tags' answer 1,420ms → 546ms
 * and the content's 1,284ms → 905ms against one socket with the people first).
 *
 * It is a shortcut, never the only way: a side socket that hasn't connected or said anything within
 * SIDE_PATIENCE_MS, that refuses the ask, or that drops, hands the ask to the search's own socket.
 */
import { Observable } from "rxjs";
import { RelayClosedError, type Relay, type RelayReqMessage } from "applesauce-relay";
import { leaseSideSearchRelay, type SideLease } from "@/lib/searchRelay";

/** What a stream needs of the socket it asks on. */
export type SearchSocket = Pick<Relay, "connected" | "lastMessageAt"> & {
  req: (filters: Parameters<Relay["req"]>[0]) => Observable<RelayReqMessage>;
};

/** How long the side socket may stay silent before the search's own is asked instead. */
export const SIDE_PATIENCE_MS = 4000;

/** `main`, with its REQs sent on the side socket `leaseSide` names while that answers. */
export function besideSearch(
  main: SearchSocket,
  leaseSide: () => SideLease | null = () => leaseSideSearchRelay(),
): SearchSocket {
  let side: Relay | null = null;
  return {
    get connected() {
      return main.connected || !!side?.connected;
    },
    get lastMessageAt() {
      return Math.max(main.lastMessageAt, side?.lastMessageAt ?? 0);
    },
    req: (filters) =>
      new Observable<RelayReqMessage>((out) => {
        const lease = leaseSide();
        if (!lease) return main.req(filters).subscribe(out);
        const { relay, release } = lease;
        side = relay;
        const askedAt = Date.now();
        /** The relay has answered this ask: a refusal from here on is its answer. */
        let answered = false;
        let gone = false;
        let mainSub: { unsubscribe: () => void } | undefined;
        let sideSub: { unsubscribe: () => void } | undefined;
        const leave = () => {
          if (gone) return;
          gone = true;
          clearTimeout(patience);
          sideSub?.unsubscribe();
          side = null;
          release();
        };
        const askMain = () => {
          if (gone) return;
          leave();
          mainSub = main.req(filters).subscribe(out);
        };
        const patience = setTimeout(() => {
          if (!answered && !(relay.lastMessageAt >= askedAt)) askMain();
        }, SIDE_PATIENCE_MS);
        sideSub = relay.req(filters, { waitForAuth: false }).subscribe({
          next: (msg) => {
            if (gone) return;
            if (msg.type === "CLOSED" && !answered) return askMain();
            if (msg.type === "EVENT" || msg.type === "EOSE") answered = true;
            out.next(msg);
          },
          // A dropped socket is asked again on the search's own; what repeats is deduped there.
          error: (err: unknown) => {
            if (gone) return;
            if (answered && err instanceof RelayClosedError) out.error(err);
            else askMain();
          },
        });
        if (gone) sideSub.unsubscribe();
        return () => {
          leave();
          mainSub?.unsubscribe();
        };
      }),
  };
}
