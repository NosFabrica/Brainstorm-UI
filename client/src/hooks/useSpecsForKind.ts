/**
 * The specs that define a kind, for a page that has to say what an event is.
 * Not react-query, so a hero renders anywhere (the heroes' tests mount them bare).
 */
import type { NostrEvent } from "nostr-tools";
import { useAskedAnswer } from "@/hooks/useAskedAnswer";
import { fetchSpecsForKind } from "@/services/search";

const NONE: NostrEvent[] = [];

export function useSpecsForKind(kind: number | null): NostrEvent[] {
  const specs = useAskedAnswer(kind === null ? null : `specs-for-kind:${kind}`, () => fetchSpecsForKind(kind!), {
    // Specs hardly change; every page of an unusual kind asks for its own.
    minMs: 30 * 60_000,
  });
  return specs ?? NONE;
}
