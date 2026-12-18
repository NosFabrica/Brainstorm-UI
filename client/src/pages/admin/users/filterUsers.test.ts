import { describe, expect, it } from "vitest";
import type { AdminUserListItem } from "../types";
import { clientOptions, filterUsers, matchesKpiFilter, pageOfUsers } from "./filterUsers";
import { isNameSearch } from "./useUsersDirectory";

const pk = (i: number) => String(i).padStart(64, "0");
const user = (i: number, over: Partial<AdminUserListItem> = {}): AdminUserListItem => ({
  pubkey: pk(i),
  ta_pubkey: null,
  times_calculated: 1,
  last_triggered: "",
  last_updated: "",
  latest_status: "success",
  latest_ta_status: "success",
  latest_algorithm: null,
  scheduling_id: null,
  scheduling_name: "",
  signup_client: null,
  last_client: null,
  ...over,
});

describe("isNameSearch", () => {
  it("tells a name from a pubkey, a piece of one, or an npub", () => {
    expect(isNameSearch("alice")).toBe(true);
    expect(isNameSearch("  ")).toBe(false);
    expect(isNameSearch("npub1xyz")).toBe(false);
    expect(isNameSearch("deadbeef")).toBe(false);
    expect(isNameSearch("deadbee")).toBe(true);
  });
});

describe("matchesKpiFilter", () => {
  it("reads each header card off the latest run", () => {
    const scored = user(1);
    const failedRun = user(2, { latest_status: "failed", latest_ta_status: null });
    const failedPublish = user(3, { latest_ta_status: "error" });
    const waiting = user(4, { latest_status: "waiting", latest_ta_status: null });
    const all = [scored, failedRun, failedPublish, waiting];
    const pick = (f: Parameters<typeof matchesKpiFilter>[1]) =>
      all.filter((u) => matchesKpiFilter(u, f)).map((u) => parseInt(u.pubkey, 10));
    expect(pick("scored")).toEqual([1, 3]);
    expect(pick("sp_adopters")).toEqual([1]);
    expect(pick("queue")).toEqual([4]);
    expect(pick("failed")).toEqual([2, 3]);
  });
});

describe("filterUsers", () => {
  const pageUsers = [user(1), user(2)];
  const allUsers = [...pageUsers, user(3), user(4, { latest_status: "failed" })];
  const profiles = new Map([
    [pk(3), { name: "Carol" }],
    [pk(4), { name: "Dave" }],
  ]);

  it("is the backend's page for no search, or a pubkey search", () => {
    expect(filterUsers({ search: "", kpiFilter: null, allUsers, pageUsers, profiles })).toBe(pageUsers);
    expect(filterUsers({ search: "deadbeef", kpiFilter: null, allUsers, pageUsers, profiles })).toBe(pageUsers);
  });

  it("matches a name against every user, not only the page", () => {
    const rows = filterUsers({ search: " carol ", kpiFilter: null, allUsers, pageUsers, profiles });
    expect(rows.map((u) => u.pubkey)).toEqual([pk(3)]);
  });

  it("narrows every user by a header card's filter", () => {
    const rows = filterUsers({ search: "", kpiFilter: "failed", allUsers, pageUsers, profiles });
    expect(rows.map((u) => u.pubkey)).toEqual([pk(4)]);
  });

  describe("by client", () => {
    const viaPartner = user(5, { signup_client: "nostria.app", last_client: "Amethyst" });
    const viaUs = user(6, { signup_client: "Brainstorm", last_client: "Brainstorm" });
    const clientUsers = [...allUsers, viaPartner, viaUs];
    const byClient = (clients: { signup?: string | null; last?: string | null }) =>
      filterUsers({ search: "", kpiFilter: null, clients, allUsers: clientUsers, pageUsers, profiles }).map((u) =>
        parseInt(u.pubkey, 10),
      );

    it("narrows every user by signup client, last client, or both", () => {
      expect(byClient({ signup: "nostria.app" })).toEqual([5]);
      expect(byClient({ last: "Brainstorm" })).toEqual([6]);
      expect(byClient({ signup: "nostria.app", last: "Brainstorm" })).toEqual([]);
    });

    it("matches users with none recorded by null, not by a name", () => {
      expect(byClient({ signup: null })).toEqual([1, 2, 3, 4]);
      expect(byClient({ signup: "unknown" })).toEqual([]);
    });

    it("offers each client seen once, none recorded last", () => {
      expect(clientOptions(clientUsers)).toEqual(["Amethyst", "Brainstorm", "nostria.app", null]);
    });
  });
});

describe("pageOfUsers", () => {
  const list = Array.from({ length: 60 }, (_, i) => user(i));

  it("pages a list the tab filtered itself, and counts it", () => {
    const page = pageOfUsers({
      list,
      clientFiltered: true,
      page: 2,
      pageSize: 25,
      backendTotal: 999,
      backendPages: 40,
    });
    expect(page.rows.map((u) => u.pubkey)).toEqual(list.slice(50).map((u) => u.pubkey));
    expect(page.total).toBe(60);
    expect(page.totalPages).toBe(3);
  });

  it("hands the backend's page through with the backend's totals", () => {
    const page = pageOfUsers({
      list: list.slice(0, 25),
      clientFiltered: false,
      page: 2,
      pageSize: 25,
      backendTotal: 999,
      backendPages: 40,
    });
    expect(page.rows).toHaveLength(25);
    expect(page).toMatchObject({ total: 999, totalPages: 40 });
  });

  it("is one page when nothing matches", () => {
    expect(
      pageOfUsers({ list: [], clientFiltered: true, page: 0, pageSize: 25, backendTotal: 0, backendPages: 0 }),
    ).toEqual({ rows: [], total: 0, totalPages: 1 });
  });
});
