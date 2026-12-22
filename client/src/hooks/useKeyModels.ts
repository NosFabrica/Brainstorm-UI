import { useEffect, useMemo, useState } from "react";
import type { AgentKey } from "@/lib/agentKeys";
import { rankModels, type ModelLimits } from "@/lib/frontPage/writer";
import { HOUSE_MAX_TOKENS } from "@/lib/houseModel";
import { textModels, type RoutstrModel } from "@/lib/routstr";
import { fetchModelList } from "@/services/frontPage";
import { markRoutstr } from "@/services/routstr";

export type Models =
  | { status: "loading" }
  /**
   * `routstr`: a Routstr node's entries, with their prices in sats; null for any other endpoint.
   * `limits`: each model's output limit and context window, where the endpoint says them.
   */
  | { status: "listed"; ids: string[]; routstr: Map<string, RoutstrModel> | null; limits: Map<string, ModelLimits> }
  | { status: "unlisted" };

/**
 * The models a key can print with. Brainstorm AI's one model is known already, from the check
 * that offered it (hooks/useHouseModel): it isn't asked for again, so a second ask failing can't
 * leave a reader who has no model field with no model.
 */
export function useKeyModels(key: AgentKey | null, houseModel: string | null = null): Models {
  const listed = useListedModels(houseModel ? null : key);
  const house = useMemo<Models | null>(
    () =>
      houseModel
        ? {
            status: "listed",
            ids: [houseModel],
            routstr: null,
            limits: new Map([[houseModel, { maxOutputTokens: HOUSE_MAX_TOKENS }]]),
          }
        : null,
    [houseModel],
  );
  return house ?? listed;
}

function useListedModels(key: AgentKey | null): Models {
  const [models, setModels] = useState<Models>({ status: "loading" });
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setModels({ status: "loading" });
    fetchModelList(key, controller.signal)
      .then(({ ids, routstr, limits }) => {
        // A key changed mid-flight: this list is the old key's.
        if (controller.signal.aborted) return;
        if (routstr) markRoutstr(key.url);
        // A Routstr node lists embeddings beside writers: only the ones that write text.
        const writes = routstr ? new Set(textModels(routstr).map((m) => m.id)) : null;
        const ranked = rankModels(writes ? ids.filter((id) => writes.has(id)) : ids);
        const prices = routstr ? new Map(routstr.map((m) => [m.id, m])) : null;
        setModels(
          ranked.length
            ? { status: "listed", ids: ranked, routstr: prices, limits: limits ?? new Map() }
            : { status: "unlisted" },
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setModels({ status: "unlisted" });
      });
    return () => controller.abort();
  }, [key?.url, key?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return models;
}
