import { useLocation, useSearch } from "wouter";
import { useGoUp } from "@/hooks/useGoBack";

/**
 * The open ticket, named in `?ticket=` so a thread survives refresh and can be linked. Opening
 * one is a step in history; closing it (`null`) returns to the list it was opened from.
 */
export function useTicketParam(): [string | null, (id: string | null) => void] {
  const search = useSearch();
  const [path, navigate] = useLocation();
  const goUp = useGoUp();
  const setId = (next: string | null) => {
    const params = new URLSearchParams(search);
    if (next) params.set("ticket", next);
    else params.delete("ticket");
    const query = params.toString();
    const to = query ? `${path}?${query}` : path;
    if (next) navigate(to);
    else goUp(to);
  };
  return [new URLSearchParams(search).get("ticket"), setId];
}
