// @vitest-environment jsdom
/** Events and polls on the Create page: begun from More, filled in, looked over and published, or gone on with later. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, describe, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { AssistantContext, type Assistant } from "@/hooks/useAssistant";
import type { OnScreen } from "@/lib/assistant/screen/screen";
import type { Making } from "@/lib/making";
import { keepPostDraft, postDrafts } from "@/lib/postDrafts";

const h = vi.hoisted(() => ({
  made: vi.fn(),
  flags: { photos: false, chatThreads: true, articles: true, chatEvents: true, chatPolls: true },
  recent: {} as Record<number, object[]>,
}));
const me = "a".repeat(64);
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: "a".repeat(64), displayName: "Reader" }),
}));
vi.mock("@/services/draftSync", () => ({
  useDraftSync: () => ({ state: "synced", long: [] }),
  syncDrafts: vi.fn(),
  sendOnLeaving: vi.fn(),
  beforeMeeting: () => () => {},
  asksOutside: () => false,
}));
vi.mock("@/config/featureFlags", async (real) => ({ ...(await real<object>()), FEATURES: h.flags }));
vi.mock("@/hooks/useRecentByKinds", () => ({
  useRecentByKinds: (_: string, [kind]: number[]) => ({ events: h.recent[kind] ?? [], loading: false, settled: true }),
}));
vi.mock("@/services/notes", () => ({
  publishArticle: vi.fn(),
  publishNote: vi.fn(),
  publishThread: vi.fn(),
  publishMade: h.made,
}));
vi.mock("@/components/messages/usePeopleSearch", () => ({
  usePeopleSearch: () => ({ people: [] }),
  personLabel: () => "",
}));
vi.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
vi.mock("@/components/write/StoryEditor", () => ({
  default: ({ story }: { story: string }) => <textarea aria-label="Your story" value={story} readOnly />,
}));
vi.mock("@/lib/making", async (real) => ({
  ...(await real<typeof import("@/lib/making")>()),
  myZone: () => "Europe/Lisbon",
}));

import CreatePage from "./CreatePage";

const YEAR = new Date().getFullYear() + 1;
let at: ReturnType<typeof memoryLocation>;
const onScreen = vi.fn<(on: OnScreen | null) => void>();
const open = (path: string) => {
  at = memoryLocation({ path, record: true });
  return render(
    <AssistantContext.Provider value={{ open: vi.fn(), setOnScreen: onScreen } as unknown as Assistant}>
      <Router hook={at.hook}>
        <CreatePage />
      </Router>
    </AssistantContext.Provider>,
  );
};
const here = () => at.history![at.history!.length - 1];
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const value = (label: string) => screen.getByLabelText<HTMLInputElement>(label).value;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
/** There is one in the bar and one at the head of the page, for a wide window and a narrow one. */
const more = () => screen.getAllByTestId("create-more")[0];
const make = (what: "Event" | "Poll") => {
  fireEvent.pointerDown(more(), { button: 0, ctrlKey: false });
  fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${what}`) }));
};
const night: Making = {
  what: "event",
  date: `${YEAR}-06-12`,
  time: "19:00",
  zone: "Europe/Lisbon",
  place: "Café Tejo",
};
const lines: Making = { what: "poll", options: ["The 28", "The 15"] };
const kept = (text: string, makes: Making, extra = {}) =>
  keepPostDraft(me, { id: "one", text, people: [], makes, ...extra });

beforeEach(() => {
  localStorage.clear();
  h.made.mockReset();
  onScreen.mockReset();
  h.flags.chatEvents = h.flags.chatPolls = true;
  h.recent = {};
});
afterEach(cleanup);

describe("More", () => {
  it("has what is switched on, and isn't there for nothing", () => {
    h.flags.chatPolls = false;
    const page = open("/create");
    fireEvent.pointerDown(more(), { button: 0, ctrlKey: false });
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
    page.unmount();
    h.flags.chatEvents = false;
    open("/create");
    expect(screen.queryByTestId("create-more")).toBeNull();
  });
});

describe("an event", () => {
  it("takes the words of the post it was begun as, and is looked over before it goes out", async () => {
    h.made.mockResolvedValue({
      id: "e".repeat(64),
      pubkey: me,
      kind: 31923,
      tags: [["d", "x"]],
      content: "",
      created_at: 1,
    });
    open("/create");
    type("Your post", "Tram night\n\nBring a coat.");
    make("Event");
    expect(more().textContent).toContain("Event");
    expect([value("Title"), value("About it")]).toEqual(["Tram night", "Bring a coat."]);
    expect(screen.getByText("Pick a day.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Publish" })).toHaveProperty("disabled", true);
    type("Day", `${YEAR}-06-12`);
    expect(screen.getByText("Add a start time.")).toBeTruthy();
    type("Starts", "19:00");
    type("Place, or a link to join", "Café Tejo");
    // One draft: what it was a post for is done with.
    expect(postDrafts(me)).toHaveLength(1);
    const [{ id }] = postDrafts(me);
    expect(here()).toBe(`/create/${id}`);

    press("Publish");
    const look = within(screen.getByRole("dialog"));
    expect(look.getByText("Tram night")).toBeTruthy();
    expect(look.getByText(new RegExp(`Jun 12, ${YEAR}, 7:00 PM`))).toBeTruthy();
    expect(look.queryByLabelText("Topics")).toBeNull();
    expect(h.made).not.toHaveBeenCalled();
    fireEvent.click(look.getByRole("button", { name: "Publish now" }));
    await waitFor(() => expect(here()).toMatch(/^\/e\/naddr1/));
    expect(h.made).toHaveBeenCalledWith({ key: id, text: "Tram night", makes: { ...night, about: "Bring a coat." } });
    expect(postDrafts(me)).toEqual([]);
  });

  it("stays, and says why, where it isn't published", async () => {
    h.made.mockRejectedValue(new Error("No relay took the event."));
    kept("Tram night", night);
    open("/create/one");
    press("Publish");
    press("Publish now");
    expect((await screen.findByRole("alert")).textContent).toMatch(/wasn't published/);
    expect(postDrafts(me)).toHaveLength(1);
  });

  it("is a post again with its words, and stays in the drafts where it says more than those", async () => {
    kept("Tram night", night);
    open("/create/one");
    fireEvent.click(screen.getAllByRole("button", { name: "Post" })[0]);
    expect(value("Your post")).toBe("Tram night");
    expect(screen.getAllByText("Your event is still in your drafts, as it was.").length).toBeGreaterThan(0);
    type("Your post", "Tram night!");
    expect(postDrafts(me).map((d) => d.text)).toEqual(["Tram night!", "Tram night"]);
  });

  it("asks for nothing before anything is said in it, and keeps nothing", () => {
    open("/create");
    make("Event");
    expect(screen.queryByText("Give it a title.")).toBeNull();
    expect(postDrafts(me)).toEqual([]);
  });
});

describe("a poll", () => {
  it("is asked, answered, looked over and published", async () => {
    h.made.mockResolvedValue({ id: "b".repeat(64), pubkey: me, kind: 1068, tags: [], content: "", created_at: 1 });
    open("/create");
    make("Poll");
    type("Question", "Best line?");
    type("Answer 1", "The 28");
    expect(screen.getByText("Give it at least two answers.")).toBeTruthy();
    type("Answer 2", "The 15");
    press("Publish");
    const look = within(screen.getByRole("dialog"));
    expect(look.getByText("The 15")).toBeTruthy();
    expect(look.getByText(/who voted for what/)).toBeTruthy();
    fireEvent.click(look.getByRole("button", { name: "Publish now" }));
    await waitFor(() => expect(here()).toMatch(/^\/e\/nevent1/));
    expect(h.made).toHaveBeenCalledWith(expect.objectContaining({ text: "Best line?", makes: lines }));
  });
});

describe("in the lists", () => {
  it("each draft says what it is, and opens as it was left", () => {
    kept("Tram night", night);
    keepPostDraft(me, { id: "two", text: "", people: [], makes: lines });
    open("/create/drafts");
    const rows = screen.getAllByRole("listitem");
    expect(rows[0].textContent).toMatch(/^UntitledPoll · 2 answers/);
    expect(rows[1].textContent).toMatch(new RegExp(`^Tram nightEvent · .*Jun 12, ${YEAR}`));
    fireEvent.click(within(rows[1]).getByRole("link"));
    expect([value("Title"), value("Starts")]).toEqual(["Tram night", "19:00"]);
  });

  it("those published are among what they published", () => {
    const out = (id: string, kind: number, content: string, tags: string[][]) => ({
      id: id.repeat(64),
      pubkey: me,
      kind,
      content,
      tags,
      created_at: 1,
    });
    h.recent[31923] = [
      out("c", 31923, "Bring a coat.", [
        ["d", "c"],
        ["title", "Tram night"],
        ["start", "1"],
      ]),
      out("d", 1068, "Best line?", []),
    ];
    open("/create/published");
    const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual([expect.stringMatching(/^Tram nightEvent · /), expect.stringMatching(/^Best line\?Poll · /)]);
  });
});

describe("with Brainstorm beside it", () => {
  it("knows what is being made", () => {
    kept("Tram night", night);
    open("/create/one");
    expect(onScreen).toHaveBeenLastCalledWith({
      kind: "making",
      what: "event",
      id: "one",
      title: "Tram night",
      begun: true,
    });
  });

  it("shows what it suggests, which is used, taken back, or left", () => {
    kept("Tram night", night);
    open("/create/one");
    const suggested = { text: "Night on the 28", makes: { ...night, place: "Largo da Graça" } };
    act(() => void kept("Tram night", night, { suggested }));
    const offer = within(screen.getByRole("region", { name: "Brainstorm suggests" }));
    expect(offer.getByText("Largo da Graça")).toBeTruthy();
    expect(value("Title")).toBe("Tram night");
    press("Use this");
    expect([value("Title"), value("Place, or a link to join")]).toEqual(["Night on the 28", "Largo da Graça"]);
    expect(screen.queryByRole("region", { name: "Brainstorm suggests" })).toBeNull();
    press("Undo");
    expect(value("Title")).toBe("Tram night");
    press("Keep mine");
    expect(screen.queryByRole("region", { name: "Brainstorm suggests" })).toBeNull();
    expect(postDrafts(me)[0]).toMatchObject({ text: "Tram night", makes: night });
    expect(postDrafts(me)[0].suggested).toBeUndefined();
  });
});
