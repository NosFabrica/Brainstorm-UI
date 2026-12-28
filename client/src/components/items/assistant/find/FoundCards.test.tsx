// @vitest-environment jsdom
/** What a person can do with what was found: each card's one button, and where the rest is. */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FindRead, FoundThing } from "@/lib/assistant/find/find";

const h = vi.hoisted(() => ({ playing: "" }));
const copied = vi.hoisted(() => vi.fn(async (_text: string) => true));
vi.mock("@/lib/clipboard", async (original) => ({
  ...(await original<typeof import("@/lib/clipboard")>()),
  copyToClipboard: copied,
}));
const player = vi.hoisted(() => ({ toggleTrack: vi.fn(), setPlaylist: vi.fn() }));
vi.mock("@/lib/audioPlayer", async (original) => ({
  ...(await original<typeof import("@/lib/audioPlayer")>()),
  ...player,
  useTrackPlayer: (id: string) => ({ isActive: h.playing === id, isPlaying: h.playing === id, isLoading: false }),
}));
vi.mock("@/services/saves", async (original) => ({
  ...(await original<typeof import("@/services/saves")>()),
  lookAtSaves: async () => {},
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => ({ pubkey: "b".repeat(64) }) }));
const rsvps = vi.hoisted(() => ({
  fetchMyRsvp: vi.fn(async (): Promise<unknown> => null),
  publishRsvp: vi.fn(),
  withdrawRsvp: vi.fn(async (): Promise<unknown> => ({ success: true })),
  rememberMyRsvp: vi.fn(),
}));
vi.mock("@/services/rsvp", () => rsvps);
vi.mock("@/components/share/LiveVideoPlayer", () => ({
  LiveVideoPlayer: ({ src }: { src: string }) => <div data-testid="player">{src}</div>,
}));

import { publicOrigin } from "@/lib/publicOrigin";
import { eventPath } from "@/lib/shareId";
import { keepFound } from "./entries";
import { FoundCards } from "./FoundCards";

const thing = (over: Partial<FoundThing>): FoundThing => ({
  id: "1",
  title: "Swamp",
  by: "Abel Marlow",
  href: "/e/one",
  act: { do: "read" },
  at: 1,
  ...over,
});
const read = (things: FoundThing[], over: Partial<FindRead> = {}): FindRead => ({
  ask: { what: "listen", words: "abel", fresh: false },
  things,
  feeds: [],
  more: false,
  href: "/?q=abel&t=music",
  ...over,
});
const onOpen = vi.fn();
const show = (r: FindRead) => render(<FoundCards read={r} onOpen={onOpen} />);
const user = userEvent.setup();

beforeEach(() => {
  vi.clearAllMocks();
  h.playing = "";
});

describe("the cards of what was found", () => {
  it("plays a song from its card, with the rest of them after it, and pauses it there", async () => {
    const songs = [
      thing({ act: { do: "play", src: "https://a.test/1.mp3" } }),
      thing({ id: "2", title: "Hollow", act: { do: "play", src: "https://a.test/2.mp3" } }),
    ];
    const { rerender } = show(read(songs));
    await user.click(screen.getByRole("button", { name: "Play Swamp" }));
    expect(player.setPlaylist.mock.calls[0][0].map((t: { id: string }) => t.id)).toEqual(["1", "2"]);
    expect(player.toggleTrack).toHaveBeenCalledWith(
      "1",
      "https://a.test/1.mp3",
      expect.objectContaining({ title: "Swamp", artist: "Abel Marlow" }),
    );
    expect(onOpen).not.toHaveBeenCalled();
    h.playing = "1";
    rerender(<FoundCards read={read(songs)} onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Pause Swamp" })).toBeInTheDocument();
  });

  it("copies the public link to a thing from its …", async () => {
    const event = {
      id: "e".repeat(64),
      pubkey: "a".repeat(64),
      kind: 30023,
      content: "",
      tags: [],
      created_at: 1,
      sig: "s",
    };
    show(read([thing({ title: "Trams", event })]));
    await user.click(screen.getByRole("button", { name: "More actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Copy link" }));
    expect(await screen.findByRole("menuitem", { name: "Copied" })).toBeInTheDocument();
    expect(copied.mock.calls[0][0]).toBe(publicOrigin() + eventPath(event));
  });

  it("can save what has a page of its own, and offers no menu where that is all there is", () => {
    const event = { id: "e".repeat(64), pubkey: "a".repeat(64), kind: 39999, content: "", created_at: 1 };
    const keep = {
      ...event,
      sig: "s",
      tags: [
        ["d", "x"],
        ["z", `39998:${"c".repeat(64)}:places`],
        ["name", "Tram Stop"],
      ],
    };
    show(read([thing({ title: "Tram Stop", act: { do: "see" }, keep }), thing({ id: "2", title: "Swamp" })]));
    expect(screen.getByRole("button", { name: "Save Tram Stop" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Save Swamp" })).toBeNull();
  });

  it("says of saved things what each is, and leads to all of them", () => {
    const ask = { what: "read" as const, words: "", fresh: false, saved: true as const };
    show(
      read(
        [
          thing({ title: "Honey", what: "shop", act: { do: "buy" } }),
          thing({ id: "2", title: "Swamp Fair", what: "events", act: { do: "go" } }),
        ],
        { ask, more: true, href: "/saved" },
      ),
    );
    expect(screen.getByRole("link", { name: "View and buy Honey" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See all in Saved" })).toHaveAttribute("href", "/saved");
  });

  it("starts no video until Watch is pressed, and puts it away again", async () => {
    show(read([thing({ title: "Late show", act: { do: "watch", src: "https://s.test/a.m3u8" } })]));
    expect(screen.queryByTestId("player")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Watch Late show" }));
    expect(await screen.findByTestId("player")).toHaveTextContent("https://s.test/a.m3u8");
    await user.click(screen.getByRole("button", { name: "Close Late show" }));
    expect(screen.queryByTestId("player")).toBeNull();
  });

  it("opens an article in Brainstorm, and the seller's page and an app's in a tab of their own", () => {
    show(
      read([
        thing({ title: "Trams" }),
        thing({ id: "2", title: "Honey", act: { do: "buy", to: "https://bees.test/honey" } }),
        thing({ id: "3", title: "Jam", href: "/e/jam", act: { do: "buy" } }),
        thing({ id: "4", title: "Amber", act: { do: "get", to: "https://zapstore.dev/apps/x" } }),
      ]),
    );
    expect(screen.getByRole("link", { name: "Read Trams" })).toHaveAttribute("href", "/e/one");
    const honey = screen.getByRole("link", { name: "View and buy Honey" });
    expect(honey).toHaveAttribute("href", "https://bees.test/honey");
    expect(honey).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "View and buy Jam" })).toHaveAttribute("href", "/e/jam");
    expect(screen.getByRole("link", { name: "Get the app Amber" })).toHaveAttribute(
      "href",
      "https://zapstore.dev/apps/x",
    );
  });

  it("says whose they are where nothing is spelled as asked, and asks where it could be two", () => {
    const { rerender } = show(read([thing({})], { near: ["Abel Marlow"] }));
    expect(screen.getByText("Showing Abel Marlow")).toBeInTheDocument();
    rerender(<FoundCards read={read([thing({})], { near: ["Abel Marlow", "Abel Marsh"] })} onOpen={() => {}} />);
    expect(screen.getByText("Did you mean Abel Marlow or Abel Marsh?")).toBeInTheDocument();
  });

  it("has automated accounts on one line, opened on demand, and a way to all of them", async () => {
    show(read([thing({})], { feeds: [thing({ id: "9", title: "Wire", href: "/e/wire" })] }));
    expect(screen.queryByText("Wire")).toBeNull();
    await user.click(screen.getByRole("button", { name: "1 more from automated accounts" }));
    expect(screen.getByRole("link", { name: /Wire/ })).toHaveAttribute("href", "/e/wire");
    expect(screen.getByRole("link", { name: "See all in Music" })).toHaveAttribute("href", "/?q=abel&t=music");
  });

  it("steps aside for a page of Brainstorm", async () => {
    show(read([thing({ title: "Trams" })]));
    await user.click(within(screen.getByTestId("assistant-found")).getByRole("link", { name: "Read Trams" }));
    expect(onOpen).toHaveBeenCalled();
  });
});

it("is kept with the conversation, less what only a page needs", () => {
  const event = { id: "e", pubkey: "p", kind: 30023, created_at: 1, tags: [], content: "x", sig: "s" };
  const found = (content: string) => ({
    kind: "found",
    read: read([thing({ text: "words", event: { ...event, content } })]),
  });
  const [old, long] = keepFound([found("x"), found("x".repeat(9000))]);
  const [last] = keepFound([found("x")]);
  expect(old.read.things[0]).toEqual(thing({}));
  expect(long.read.things[0]).not.toHaveProperty("event");
  expect(last.read.things[0].event).toEqual(event);
});

it("opens code, a NIP and a list, and shows a fundraiser's details and a review to read", () => {
  const labels = (["repos", "issues", "prs", "nips", "lists", "fundraisers", "reviews"] as const).map((what) => {
    const { unmount } = show(
      read([thing({ title: "It", act: { do: "see" } })], { ask: { what, words: "", fresh: false } }),
    );
    const label = screen.getByRole("link", { name: /^(Open|Read|See details|View) It$/ }).textContent;
    unmount();
    return label;
  });
  expect(labels).toEqual(["Open", "Open", "Open", "Open", "Open", "See details", "Read"]);
});

it("opens an event, a person or a place on its page here, and says where the rest are", () => {
  const see = { do: "see" } as const;
  const { rerender } = show(
    read([thing({ title: "Tram Night", href: "/e/night", act: see })], {
      ask: { what: "events", words: "", fresh: false },
    }),
  );
  expect(screen.getByRole("link", { name: "See details Tram Night" })).toHaveAttribute("href", "/e/night");
  expect(screen.getByRole("link", { name: "See all in Events" })).toBeInTheDocument();
  const person = thing({ title: "Ana Costa", href: "/p/ana", act: see });
  rerender(
    <FoundCards read={read([person], { ask: { what: "people", words: "ana", fresh: false } })} onOpen={onOpen} />,
  );
  expect(screen.getByRole("link", { name: "View Ana Costa" })).toHaveAttribute("href", "/p/ana");
  rerender(<FoundCards read={read([person], { ask: { what: "places", words: "x", fresh: false } })} onOpen={onOpen} />);
  expect(screen.getByRole("link", { name: "See all in Places" })).toBeInTheDocument();
});

describe("saying they're going", () => {
  const soon = Math.floor(Date.now() / 1000) + 3 * 86_400;
  const night = {
    id: "e".repeat(64),
    pubkey: "a".repeat(64),
    kind: 31923,
    content: "",
    tags: [
      ["d", "night"],
      ["title", "Tram Night"],
      ["start", String(soon)],
    ],
    created_at: 1,
    sig: "s",
  };
  const card = (over: Partial<FoundThing> = {}) =>
    show(
      read([thing({ title: "Tram Night", act: { do: "go" }, at: soon, event: night, ...over })], {
        ask: { what: "events", words: "", fresh: false },
      }),
    );
  const said = (status: string) => ({ id: "r1", d: "d1", status, at: 5 });
  const button = (name: string) => screen.findByRole("button", { name: `${name}: Tram Night` });

  beforeEach(() => {
    rsvps.fetchMyRsvp.mockResolvedValue(null);
    rsvps.publishRsvp.mockImplementation(async (_event: unknown, status: string) => ({
      success: true,
      mine: said(status),
    }));
  });

  it("is one press, public and said to be, then theirs to put in a calendar or take back", async () => {
    card();
    expect(screen.getByText(/public, under your name/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add to calendar/ })).toBeNull();
    await user.click(await button("I'm going"));
    expect(rsvps.publishRsvp).toHaveBeenCalledWith(night, "accepted", null);
    expect(await button("Going")).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Add to calendar: Tram Night" }));
    const google = await screen.findByRole("menuitem", { name: "Google Calendar" });
    expect(google.getAttribute("href")).toContain("calendar.google.com");
    await user.keyboard("{Escape}");
    await user.click(await button("Going"));
    expect(rsvps.withdrawRsvp).toHaveBeenCalledWith(said("accepted"), night.pubkey);
    expect(await button("I'm going")).toHaveAttribute("aria-pressed", "false");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("can be maybe, and changed to going in its place", async () => {
    card();
    await user.click(await button("Maybe"));
    expect(await button("Maybe")).toHaveAttribute("aria-pressed", "true");
    await user.click(await button("I'm going"));
    expect(rsvps.publishRsvp).toHaveBeenLastCalledWith(night, "accepted", said("tentative"));
    expect(await button("Maybe")).toHaveAttribute("aria-pressed", "false");
  });

  it("shows what they answered before", async () => {
    rsvps.fetchMyRsvp.mockResolvedValue(said("tentative"));
    card();
    await vi.waitFor(async () => expect(await button("Maybe")).toHaveAttribute("aria-pressed", "true"));
  });

  it("says so when it didn't go out", async () => {
    rsvps.publishRsvp.mockResolvedValue({ success: false, error: "All relays failed" });
    card();
    await user.click(await button("I'm going"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/wasn't sent/);
    expect(await button("I'm going")).toHaveAttribute("aria-pressed", "false");
  });

  it("is on the event's page alone where it is their own, has begun, or its event wasn't kept", () => {
    for (const over of [
      { event: { ...night, pubkey: "b".repeat(64) } },
      { at: soon - 9 * 86_400 },
      { event: undefined },
    ]) {
      const { unmount } = card(over);
      expect(screen.getByRole("link", { name: "See details Tram Night" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /going/ })).toBeNull();
      expect(screen.queryByText(/under your name/)).toBeNull();
      unmount();
    }
  });
});
