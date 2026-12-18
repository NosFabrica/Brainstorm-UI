import { useQuery } from "@tanstack/react-query";
import { readHouseModel, type HouseModel } from "@/lib/houseModel";

/**
 * Whether Brainstorm AI is offered to the reader signed in as `pubkey`, and its model
 * (lib/houseModel). Off while signed out, and when the server can't be asked: a reader is then
 * where they were before it, with a key of their own to bring.
 */
export function useHouseModel(pubkey: string | null): HouseModel {
  const query = useQuery({
    queryKey: ["house-model", pubkey],
    queryFn: () => readHouseModel(),
    enabled: !!pubkey,
    // From the server's settings: it changes with a deploy, not while a page is open.
    staleTime: 10 * 60_000,
    retry: false,
  });
  if (!pubkey) return { status: "off" };
  if (query.isPending) return { status: "checking" };
  return query.data ?? { status: "off" };
}
