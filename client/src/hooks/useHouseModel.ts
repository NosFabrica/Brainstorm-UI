import { useQuery } from "@tanstack/react-query";
import { readHouseModel, type HouseModel } from "@/lib/houseModel";

/** How soon a check that couldn't reach the server is asked again, while something shows it. */
const UNREACHABLE_AGAIN_MS = 30_000;

/**
 * Whether Brainstorm AI is offered to the reader signed in as `pubkey`, and its model
 * (lib/houseModel). Off while signed out. Where the server couldn't be asked it is `unreachable`,
 * asked again every half minute while something shows it, and `retry` asks at once: for a reader
 * with no key saved, it is the only model there is.
 */
export function useHouseModel(pubkey: string | null): HouseModel {
  const query = useQuery({
    queryKey: ["house-model", pubkey],
    queryFn: () => readHouseModel(),
    enabled: !!pubkey,
    // From the server's settings: it changes with a deploy, not while a page is open. An answer
    // that couldn't be had is no answer to keep.
    staleTime: (q) => (q.state.data?.status === "unreachable" ? 0 : 10 * 60_000),
    refetchInterval: (q) => (q.state.data?.status === "unreachable" ? UNREACHABLE_AGAIN_MS : false),
    retry: false,
  });
  if (!pubkey) return { status: "off" };
  if (query.isPending) return { status: "checking" };
  const data = query.data ?? { status: "unreachable" };
  return data.status === "unreachable" ? { status: "unreachable", retry: () => void query.refetch() } : data;
}
