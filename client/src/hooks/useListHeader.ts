/**
 * A list's header by its coordinate, read from the Dictionary's relays into
 * the EventStore (ADR 0005): for a page that names a list without being that
 * list's own page. Null while it's read, and when no relay has it.
 */
import { useMemo } from "react";
import { dictionaryRelays } from "@/config/dictionary";
import { useStoreEvents } from "@/hooks/useStoreEvents";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { parseCoordinate } from "@/lib/dlistFields";
import { readListEvents } from "@/services/listReads";

export function useListHeader(coordinate: string | null): HeaderEvent | null {
  const at = coordinate ? parseCoordinate(coordinate) : null;
  const filters = useMemo(
    () => (at ? [{ kinds: [at.kind], authors: [at.pubkey], "#d": [at.d] }] : null),
    // `coordinate` is `at`, as a value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [coordinate],
  );
  const read = useStoreEvents(
    filters ? `list-header:${coordinate}` : null,
    filters,
    () => readListEvents(filters ?? [], 8000, dictionaryRelays()),
    { minMs: 60_000 },
  );
  return useMemo(
    () => ([...read.events].sort((a, b) => b.created_at - a.created_at)[0] as HeaderEvent | undefined) ?? null,
    [read.events],
  );
}
