// @vitest-environment jsdom
/** The Notifications page, the bell's count and the device's own notifications, over real events in the store. */
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NostrEvent } from "nostr-tools";
import { getPublicKey } from "nostr-tools";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NoticesHost from "@/components/notices/NoticesHost";
import { NoticesButton } from "@/components/notices/NoticesButton";
import { NoticesSettingsCard } from "@/components/settings/NoticesSettingsCard";
import { __resetAsks } from "@/lib/askOnce";
import { eventStore } from "@/lib/eventStore";
import { __resetNotices, readNoticePrefs, setNoticePrefs } from "@/lib/noticePrefs";
import { renderWithProviders } from "@/test/utils";
import { signed } from "@/test/signedEvent";
import NotificationsPage from "./NotificationsPage";

const key = (n: number) => new Uint8Array(32).fill(n);
const [ME, ANA, RUI, SPAM, MUTED] = [1, 2, 3, 4, 5].map((n) => getPublicKey(key(n)));
const NOW = Math.floor(Date.now() / 1000);

const h = vi.hoisted(() => ({
  me: "",
  scores: {} as Record<string, number | null | undefined>,
  fetch: vi.fn<(me: string, window?: { since?: number; until?: number }) => Promise<unknown[]>>(),
  shown: [] as { title: string; options: Record<string, unknown> }[],
}));
vi.mock("@/services/saves", async (original) => ({
  ...(await original<typeof import("@/services/saves")>()),
  lookAtSaves: async () => {},
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: h.me, npub: "", displayName: "Reader" }),
}));
vi.mock("@/hooks/useMyFollows", () => ({ useMyFollows: () => ({ follows: FOLLOWS, ready: true, signedIn: true }) }));
vi.mock("@/hooks/useReaderScores", () => ({ useReaderScores: () => (pk: string) => h.scores[pk] }));
vi.mock("@/hooks/useDirectMessages", () => ({ useMutedPeople: () => (pk: string) => pk === MUTED }));
vi.mock("@/hooks/useLiveProfile", () => ({ useLiveProfiles: () => NAMES, useLiveProfile: () => null }));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/services/notices", async (actual) => ({
  ...(await actual<typeof import("@/services/notices")>()),
  fetchNotices: h.fetch,
}));
vi.mock("@/services/nostr", async (actual) => ({
  ...(await actual<typeof import("@/services/nostr")>()),
  fetchEventsByAuthors: async () => [],
}));
vi.mock("@/lib/serviceWorker", async (actual) => ({
  ...(await actual<typeof import("@/lib/serviceWorker")>()),
  showAppNotification: async (title: string, options: Record<string, unknown>) => {
    h.shown.push({ title, options });
    return true;
  },
}));
const FOLLOWS = new Set([ANA, MUTED]);
const NAMES = new Map([
  [ANA, { name: "Ana" }],
  [RUI, { name: "Rui" }],
  [SPAM, { name: "Deals" }],
]);

const mine = signed({ kind: 1, content: "Trams at night?", created_at: NOW - 9000 }, key(1));
const says = (by: number, content: string, ago: number, tags: string[][] = [["e", mine.id, "", "root"]]) =>
  signed({ kind: 1, content, created_at: NOW - ago, tags: [...tags, ["p", ME]] }, key(by));
const reposts = (by: number, ago: number) =>
  signed(
    {
      kind: 6,
      content: JSON.stringify(mine),
      created_at: NOW - ago,
      tags: [
        ["e", mine.id],
        ["p", ME],
      ],
    },
    key(by),
  );
const arrive = (...events: NostrEvent[]) => act(() => events.forEach((e) => void eventStore.add(e)));
const rows = () => screen.findAllByTestId("notice");

beforeEach(() => {
  h.me = ME;
  h.scores = { [RUI]: 0.8, [SPAM]: null };
  h.fetch.mockReset().mockResolvedValue([]);
  h.shown = [];
  localStorage.clear();
  window.history.replaceState(null, "", "/notifications"); // the open tab is in the address
  __resetNotices();
  __resetAsks();
  eventStore.add(mine);
});
afterEach(() => {
  for (const e of eventStore.getByFilters([{ kinds: [1, 6] }])) eventStore.remove(e);
  vi.unstubAllGlobals();
});

describe("the Notifications page", () => {
  it("lists what people said to them, newest first, with the post it is about and a way to answer", async () => {
    arrive(says(2, "They should run all night.", 60), says(3, "Only on Fridays.", 30));
    renderWithProviders(<NotificationsPage />);
    const [first, second] = await rows();
    expect(first).toHaveTextContent("Rui replied to you");
    expect(first).toHaveTextContent("Only on Fridays.");
    expect(within(first).getByTestId("notice-about")).toHaveTextContent("Trams at night?");
    expect(second).toHaveTextContent("Ana replied to you");
    expect(within(first).getByRole("button", { name: "Reply to Rui" })).toBeInTheDocument();
  });

  it("opens the conversation at what was said", async () => {
    arrive(says(2, "They should run all night.", 60));
    renderWithProviders(<NotificationsPage />);
    const [row] = await rows();
    fireEvent.click(within(row).getByText("They should run all night."));
    expect(window.location.pathname).toMatch(/^\/e\/nevent1/);
  });

  it("puts reposts of one post in one row", async () => {
    arrive(reposts(2, 60), reposts(3, 30));
    renderWithProviders(<NotificationsPage />);
    expect(await rows()).toHaveLength(1);
    expect(screen.getByTestId("notice")).toHaveTextContent("Rui and Ana reposted your post");
  });

  it("keeps people they don't know apart, and never shows someone muted", async () => {
    arrive(says(4, "Cheap watches", 60), says(5, "You again", 30));
    renderWithProviders(<NotificationsPage />);
    expect(await screen.findByText("Nothing yet")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Others 1" }));
    expect(await rows()).toHaveLength(1);
    expect(screen.getByTestId("notice")).toHaveTextContent("Cheap watches");
  });

  it("goes back further, and says when there is no more", async () => {
    arrive(says(2, "They should run all night.", 60));
    renderWithProviders(<NotificationsPage />);
    await rows();
    await userEvent.click(screen.getByTestId("notices-more"));
    expect(h.fetch).toHaveBeenLastCalledWith(ME, { until: NOW - 61 });
    expect(await screen.findByText("That's everything.")).toBeInTheDocument();
  });
});

describe("the bell", () => {
  const bell = () => screen.getByTestId("nav-notifications");
  const app = () =>
    renderWithProviders(
      <>
        <NoticesButton />
        <NoticesHost />
      </>,
    );

  it("starts at nothing on a new device, and counts what comes after", async () => {
    arrive(says(2, "Old news", 60));
    app();
    await waitFor(() => expect(readNoticePrefs(ME).seenAt).toBeGreaterThanOrEqual(NOW));
    expect(bell()).toHaveAccessibleName("Notifications");
    arrive(says(2, "New", -5), says(4, "Cheap watches", -5));
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notifications, 1 new"));
  });

  it("clears once they look, and marks what was new while they are there", async () => {
    setNoticePrefs(ME, { seenAt: NOW - 45 });
    arrive(says(2, "Before", 60), says(3, "After", 30));
    renderWithProviders(
      <>
        <NoticesButton />
        <NoticesHost />
        <NotificationsPage />
      </>,
    );
    const [after, before] = await rows();
    expect(after).toHaveAttribute("data-new");
    expect(before).not.toHaveAttribute("data-new");
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notifications"));
  });

  it("still counts one written before they looked that only arrives after", async () => {
    setNoticePrefs(ME, { seenAt: NOW - 90 });
    arrive(says(2, "Before", 60));
    const page = renderWithProviders(<NotificationsPage />);
    await rows();
    page.unmount();
    app();
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notifications"));
    arrive(says(3, "Late to arrive", 20));
    await waitFor(() => expect(bell()).toHaveAccessibleName("Notifications, 1 new"));
  });
});

describe("on the device", () => {
  const allowed = (permission: NotificationPermission, ask = vi.fn(async () => permission)) => {
    vi.stubGlobal(
      "Notification",
      Object.assign(function () {}, { permission, requestPermission: ask }),
    );
    return ask;
  };
  const away = () => vi.spyOn(document, "hasFocus").mockReturnValue(false);

  it("shows a reply while nobody is looking, without a sound, and leaves a repost to the bell", async () => {
    allowed("granted");
    away();
    setNoticePrefs(ME, { seenAt: NOW - 10, device: true });
    renderWithProviders(<NoticesHost />);
    arrive(says(2, "They should run all night.", 0), reposts(3, 0), says(4, "Cheap watches", 0));
    await waitFor(() => expect(h.shown).toHaveLength(1));
    expect(h.shown[0].title).toBe("Ana replied to you");
    expect(h.shown[0].options).toMatchObject({ body: "They should run all night.", silent: true });
  });

  it("shows nothing until they switch it on", async () => {
    allowed("granted");
    away();
    setNoticePrefs(ME, { seenAt: NOW - 10 });
    renderWithProviders(
      <>
        <NoticesButton />
        <NoticesHost />
      </>,
    );
    arrive(says(2, "They should run all night.", 0));
    await waitFor(() => expect(screen.getByTestId("notices-badge")).toHaveTextContent("1"));
    expect(h.shown).toEqual([]);
  });

  it("asks the browser only when the switch is turned on, and stays off when refused", async () => {
    const ask = allowed(
      "default",
      vi.fn(async () => "denied" as NotificationPermission),
    );
    renderWithProviders(<NoticesSettingsCard />);
    const toggle = screen.getByRole("switch");
    expect(toggle).not.toBeChecked();
    expect(ask).not.toHaveBeenCalled();
    await userEvent.click(toggle);
    expect(ask).toHaveBeenCalledOnce();
    await waitFor(() => expect(toggle).toBeDisabled());
    expect(toggle).not.toBeChecked();
    expect(readNoticePrefs(ME).device).toBe(false);
  });
});
