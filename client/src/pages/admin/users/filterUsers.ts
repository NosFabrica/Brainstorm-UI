import { matchUsersByName, type ProfileBits } from "@/components/admin/users/matchUsersByName";
import { isFailedStatus } from "../failures";
import { clientLabel, UNKNOWN_CLIENT } from "../format";
import type { AdminUserListItem, ClientFilter, KpiFilter } from "../types";
import { isNameSearch } from "./useUsersDirectory";

/** Whether a user's latest run fits a header card's filter. */
export function matchesKpiFilter(u: AdminUserListItem, kpiFilter: KpiFilter): boolean {
  if (kpiFilter === "scored") return u.latest_status?.toLowerCase() === "success";
  if (kpiFilter === "sp_adopters") return u.latest_ta_status?.toLowerCase() === "success";
  if (kpiFilter === "queue") return u.latest_status?.toLowerCase() !== "success" && !isFailedStatus(u.latest_status);
  if (kpiFilter === "failed") return isFailedStatus(u.latest_status) || isFailedStatus(u.latest_ta_status);
  return true;
}

/** Whether a user's signup and last client fit the client filter. */
export function matchesClientFilter(u: AdminUserListItem, { signup, last }: ClientFilter): boolean {
  if (signup && clientLabel(u.signup_client) !== signup) return false;
  if (last && clientLabel(u.last_client) !== last) return false;
  return true;
}

function hasClientFilter(clients: ClientFilter | undefined): boolean {
  return !!(clients?.signup || clients?.last);
}

/**
 * Whether the directory narrows every user (`allUsers`, loaded whole) and pages
 * the result itself, rather than showing the backend's page.
 */
export function filtersLocally({
  nameSearch,
  kpiFilter,
  clients,
}: {
  nameSearch: boolean;
  kpiFilter: KpiFilter | null;
  clients?: ClientFilter;
}): boolean {
  return nameSearch || !!kpiFilter || hasClientFilter(clients);
}

/** Every client the users signed up or last logged in from, unknown last. */
export function clientOptions(users: readonly AdminUserListItem[]): string[] {
  const seen = new Set(users.flatMap((u) => [clientLabel(u.signup_client), clientLabel(u.last_client)]));
  const known = [...seen].filter((c) => c !== UNKNOWN_CLIENT).sort((a, b) => a.localeCompare(b));
  return seen.has(UNKNOWN_CLIENT) ? [...known, UNKNOWN_CLIENT] : known;
}

/**
 * The directory's rows. A name search, a header card's or a client filter narrows every
 * user (`allUsers`, loaded whole), and the tab pages the result itself;
 * otherwise the rows are the backend's page (`pageUsers`), already searched by
 * pubkey.
 */
export function filterUsers({
  search,
  kpiFilter,
  clients,
  allUsers,
  pageUsers,
  profiles,
}: {
  search: string;
  kpiFilter: KpiFilter | null;
  clients?: ClientFilter;
  allUsers: AdminUserListItem[];
  pageUsers: AdminUserListItem[];
  profiles: ReadonlyMap<string, ProfileBits>;
}): AdminUserListItem[] {
  const trimmed = search.trim();
  const nameSearch = !!trimmed && isNameSearch(trimmed);
  let list = filtersLocally({ nameSearch, kpiFilter, clients }) ? allUsers : pageUsers;
  if (nameSearch) {
    const matched = new Set(matchUsersByName(list, profiles, trimmed).map((m) => m.pubkey));
    list = list.filter((u) => matched.has(u.pubkey));
  }
  if (kpiFilter) list = list.filter((u) => matchesKpiFilter(u, kpiFilter));
  if (clients && hasClientFilter(clients)) list = list.filter((u) => matchesClientFilter(u, clients));
  return list;
}

/**
 * The page on screen, and what the pager counts. The table, the phone cards,
 * the bulk bar and the pager all read this one answer: when the tab filters
 * itself (a name search or a header card's filter: `clientFiltered`), it pages
 * `list` here; otherwise `list` is already the backend's page and the totals
 * are the backend's.
 */
export function pageOfUsers({
  list,
  clientFiltered,
  page,
  pageSize,
  backendTotal,
  backendPages,
}: {
  list: AdminUserListItem[];
  clientFiltered: boolean;
  page: number;
  pageSize: number;
  backendTotal: number;
  backendPages: number;
}): { rows: AdminUserListItem[]; total: number; totalPages: number } {
  if (!clientFiltered) return { rows: list, total: backendTotal, totalPages: backendPages };
  return {
    rows: list.slice(page * pageSize, (page + 1) * pageSize),
    total: list.length,
    totalPages: Math.max(1, Math.ceil(list.length / pageSize)),
  };
}
