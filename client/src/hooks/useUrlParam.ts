import { useCallback } from "react";
import { useLocation, useSearch } from "wouter";

/**
 * A tab or a view named in the address: `?<name>=<value>`, or nothing at all for `fallback`.
 *
 * Choosing another is a step in history, so Back returns to the one before, and a reload or a
 * shared link opens on it. The address is the only copy: never mirror it into `useState`.
 */
export function useUrlParam<T extends string>(name: string, values: readonly T[], fallback: T): [T, (next: T) => void] {
  const search = useSearch();
  const [path, navigate] = useLocation();
  const named = new URLSearchParams(search).get(name) as T | null;
  const value = named !== null && values.includes(named) ? named : fallback;
  const choose = useCallback(
    (next: T) => {
      if (next === value) return;
      const params = new URLSearchParams(search);
      if (next === fallback) params.delete(name);
      else params.set(name, next);
      const query = params.toString();
      navigate(query ? `${path}?${query}` : path);
    },
    [value, search, fallback, name, navigate, path],
  );
  return [value, choose];
}
