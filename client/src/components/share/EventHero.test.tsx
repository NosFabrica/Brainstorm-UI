// @vitest-environment jsdom
/**
 * The calendar event page as a proper post (Benjamin: "events should have
 * URLs clickable, images and metadata descriptions render when needed —
 * make it look like a top-notch post"). The action sits with the facts, not
 * under a long description; links in the description are real links with
 * favicons; the first link earns a metadata card when the proxy knows it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { stubVisibleIntersectionObserver } from "@/test/visibleIntersectionObserver";

vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
const unfurlMock = vi.fn<
  (url: string) => Promise<{
    title: string | null;
    description: string | null;
    image: string | null;
    siteName: string | null;
  } | null>
>(() => Promise.resolve(null));
vi.mock("@/services/unfurl", () => ({ fetchUnfurl: (url: string) => unfurlMock(url) }));
const profileMapMock = vi.fn<
  (pks: string[]) => Promise<Map<string, { name?: string; display_name?: string; picture?: string }>>
>(() => Promise.resolve(new Map()));
vi.mock("@/services/nostr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/nostr")>()),
  fetchProfileMap: (pks: string[]) => profileMapMock(pks),
}));
const rsvpsMock = vi.fn<(addresses: string[]) => Promise<Map<string, { going: number; faces: string[] }>>>(() =>
  Promise.resolve(new Map()),
);
vi.mock("@/services/search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/search")>()),
  fetchEventRsvps: (addresses: string[]) => rsvpsMock(addresses),
  fetchFromSearch: (filters: unknown[]) => calendarsMock(filters),
}));
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => 0.7 }));
// Who is in the reader's web of trust: the keys in `trustedKeys`.
const trustedKeys = vi.hoisted(() => new Set<string>());
vi.mock("@/hooks/useWotItems", () => ({
  useWotItems: <T extends { pubkey: string }>(items: T[]) => ({
    trusted: items.filter((i) => trustedKeys.has(i.pubkey)),
    outside: items.filter((i) => !trustedKeys.has(i.pubkey)),
    pending: false,
    source: "house",
    observer: "house",
  }),
}));
const calendarsMock = vi.hoisted(() => vi.fn(async (_filters: unknown[]) => [] as unknown[]));

const openLightboxMock = vi.fn();
vi.mock("@/components/share/Lightbox", () => ({ useLightbox: () => openLightboxMock }));
import { askAnswer } from "@/lib/askOnce";
import { rsvpAskKey } from "@/hooks/useEventRsvps";
import { icsRecordOf } from "@/lib/eventCalendar";
import { EventHero } from "./EventHero";

const NOW = Math.floor(Date.now() / 1000);
const v4v = {
  id: "1".repeat(64),
  kind: 31923,
  pubkey: "c".repeat(64),
  created_at: NOW - 86_400,
  content:
    "V4V Chicago is a two-day gathering.\n\nBuy tickets: https://pay.zaprite.com/pl_UNaHgthGQD\n\nhttps://app.cluborange.org/hhxyE09d",
  sig: "",
  tags: [
    ["d", "v4v"],
    ["title", "V4V Chicago 2026"],
    ["start", String(NOW + 10 * 86_400)],
    ["location", "Fork & Coin, 3938 N Central Ave, Chicago, IL"],
    ["image", "https://cdn.example/v4v.jpg"],
  ],
};

beforeEach(() => {
  stubVisibleIntersectionObserver();
  vi.clearAllMocks();
  unfurlMock.mockImplementation(() => Promise.resolve(null));
  profileMapMock.mockResolvedValue(new Map());
  rsvpsMock.mockResolvedValue(new Map());
  calendarsMock.mockResolvedValue([]);
  trustedKeys.clear();
});

describe("EventHero", () => {
  it("puts the action with the facts, above the description", () => {
    render(<EventHero event={v4v} />);
    const rsvp = screen.getByTestId("event-rsvp");
    const description = screen.getByTestId("event-hero-description");
    expect(rsvp.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("event-hero-image").getAttribute("src")).toBe("https://cdn.example/v4v.jpg");
    expect(screen.getByTestId("event-hero-date")).toBeInTheDocument();
  });

  it("renders the description's URLs as real links, new tab, with the domain", () => {
    render(<EventHero event={v4v} />);
    const description = screen.getByTestId("event-hero-description");
    const links = within(description).getAllByRole("link");
    const hrefs = links.map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(
      expect.arrayContaining(["https://pay.zaprite.com/pl_UNaHgthGQD", "https://app.cluborange.org/hhxyE09d"]),
    );
    for (const a of links) expect(a.getAttribute("target")).toBe("_blank");
    expect(description).toHaveTextContent("pay.zaprite.com");
  });

  it("the first link earns a metadata card when the proxy knows it", async () => {
    unfurlMock.mockImplementation((url) =>
      Promise.resolve(
        url.includes("zaprite")
          ? {
              title: "V4V Chicago tickets",
              description: "Two-day pass",
              image: "https://cdn.example/tickets.jpg",
              siteName: "Zaprite",
            }
          : null,
      ),
    );
    render(<EventHero event={v4v} />);
    const card = await screen.findByTestId("link-card");
    expect(card).toHaveTextContent("V4V Chicago tickets");
    expect(unfurlMock).toHaveBeenCalledWith("https://pay.zaprite.com/pl_UNaHgthGQD");
  });

  it("counts its own guests, whatever a page of results counted for it among many", async () => {
    const own = { ...v4v, tags: v4v.tags.map((t) => (t[0] === "d" ? ["d", "counted"] : t)) };
    const addr = `31923:${v4v.pubkey}:counted`;
    const people = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).repeat(64));
    await askAnswer(rsvpAskKey(addr), { minMs: 60_000 }, async () => new Map([[addr, { going: 1, faces: people(1) }]]));
    let answer = (_: Map<string, { going: number; faces: string[] }>) => {};
    rsvpsMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    render(<EventHero event={own} />);
    // Theirs until its own is here.
    expect(await screen.findByTestId("event-hero-guests")).toHaveTextContent("1 going");
    answer(new Map([[addr, { going: 3, faces: people(3) }]]));
    await waitFor(() => expect(screen.getByTestId("event-hero-guests")).toHaveTextContent("3 going"));
  });

  it("a past event offers the recording, not an RSVP", () => {
    const past = {
      ...v4v,
      tags: [
        ...v4v.tags.filter((t) => t[0] !== "start"),
        ["start", String(NOW - 5 * 86_400)],
        ["recording", "https://youtu.be/abc12345678"],
      ],
    };
    render(<EventHero event={past} />);
    expect(screen.queryByTestId("event-rsvp")).toBeNull();
    expect(screen.getByTestId("event-watch-recording").getAttribute("href")).toBe("https://youtu.be/abc12345678");
  });

  // Luma's page: the cover beside the facts, the host named, the date tile
  // with start, end and zone, who is going, and a calendar file of the
  // reader's own — no vendor between them and their calendar.
  it("lays out like Luma: host named, start to end with the zone, guests as faces, and Add to calendar hands over an .ics", async () => {
    profileMapMock.mockImplementation(
      async (pks) =>
        new Map(
          pks.map((pk) => [
            pk,
            pk === v4v.pubkey ? { name: "v4v", display_name: "V4V Chicago" } : { name: `guest-${pk.slice(0, 2)}` },
          ]),
        ),
    );
    const addr = `31923:${v4v.pubkey}:v4v`;
    rsvpsMock.mockResolvedValue(
      new Map([[addr, { going: 3, faces: ["1".repeat(64), "2".repeat(64), "3".repeat(64)] }]]),
    );
    const timed = {
      ...v4v,
      tags: [...v4v.tags, ["end", String(NOW + 10 * 86_400 + 2 * 3600)], ["start_tzid", "America/Chicago"]],
    };
    const createObjectURL = vi.fn(() => "blob:ics");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const clicks: string[] = [];
    const origClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      clicks.push(this.getAttribute("download") ?? "");
    };
    try {
      render(<EventHero event={timed} />);
      const host = await screen.findByTestId("event-hero-host");
      await waitFor(() => expect(host).toHaveTextContent("V4V Chicago"));
      const when = screen.getByTestId("event-hero-when");
      expect(when).toHaveTextContent(/\d{1,2}:\d{2}/); // a start time
      expect(when).toHaveTextContent(/–|to/); // and an end
      expect(when).toHaveTextContent("Chicago");
      // Never its zone beside the reader's own time: the time there, or nothing but the place.
      if (new Date().getTimezoneOffset() !== 300 && new Date().getTimezoneOffset() !== 360)
        expect(when).toHaveTextContent(/\d{1,2}:\d{2}.[AP]M in Chicago/);
      const guests = await screen.findByTestId("event-hero-guests");
      expect(guests).toHaveTextContent("3 going");
      expect(guests.querySelectorAll('[data-testid^="event-hero-guest-"]')).toHaveLength(3);
      expect(rsvpsMock).toHaveBeenCalledWith([addr]);
      // The file lives behind the caret for everyone, whatever the device leads with.
      fireEvent.click(screen.getByTestId("event-hero-calendar-more"));
      fireEvent.click(screen.getByTestId("event-hero-cal-ics"));
      expect(createObjectURL).toHaveBeenCalled();
      expect(clicks[0]).toMatch(/\.ics$/);
      expect(clicks[0]).toMatch(/v4v/i);
    } finally {
      HTMLAnchorElement.prototype.click = origClick;
    }
  });
});

// Benjamin asked what else would make the page cleaner. Three things: the
// whole poster shows — Raystown's wide flyer was cropped to a square and lost
// its own title — letter-boxed over a blur of itself; a tap opens it large;
// and the place is plain text, purple only under the pointer, so purple is
// left for the one thing to do and green for the one thing to know.
describe("EventHero — the poster whole, tappable, and one accent colour", () => {
  it("shows the whole poster over a blur of itself and opens it in the lightbox", async () => {
    render(<EventHero event={v4v} />);
    await screen.findByTestId("event-hero-host");
    const poster = screen.getByTestId("event-hero-image");
    expect(poster.className).toMatch(/object-contain/);
    expect(screen.getByTestId("event-hero-image-blur").getAttribute("src")).toBe("https://cdn.example/v4v.jpg");
    fireEvent.click(screen.getByTestId("event-hero-poster"));
    expect(openLightboxMock).toHaveBeenCalledWith(
      [{ url: "https://cdn.example/v4v.jpg", kind: "image" }],
      0,
      expect.objectContaining({ postHref: expect.stringMatching(/^\/e\//) }),
    );
  });

  it("the place is slate, not a second accent", async () => {
    render(<EventHero event={v4v} />);
    await screen.findByTestId("event-hero-host");
    // The fixture's own place, linked to a map.
    const place = document.querySelector('a[href*="google.com/maps"]') as HTMLElement;
    expect(place).not.toBeNull();
    // Purple only under the pointer — never at rest.
    expect(place.className).not.toMatch(/(^|\s)text-brand-link/);
    expect(place.className).toMatch(/text-slate/);
    expect(place.className).toMatch(/hover:text-brand-link/);
  });
});

// Benjamin: on desktop and mobile the copy, icons and buttons need laying out
// cleaner — less empty white space, no ragged stacked buttons. The status and
// the countdown share one line; the two actions share one row, equal halves
// on a phone and side by side on desktop.
describe("EventHero — a tight layout", () => {
  it("puts the two actions in one row, equal on a phone, and the timing beside the status", async () => {
    render(<EventHero event={{ ...v4v, tags: [...v4v.tags, ["location", "The Meteor, Austin"]] }} />);
    await screen.findByTestId("event-hero-host");
    const actions = screen.getByTestId("event-hero-actions");
    expect(actions.className).toMatch(/grid-cols-2/);
    expect(actions.className).toMatch(/sm:flex/);
    const calendar = screen.getByTestId("event-hero-add-to-calendar");
    expect(calendar.className).toMatch(/w-full/);
    expect(screen.getByTestId("event-hero-calendar").className).toMatch(/flex-1/);
    const rsvp = actions.querySelector("button") as HTMLElement;
    expect(rsvp.className).toMatch(/w-full/);
    // One line for the state of the event: the chip and the countdown together.
    const status = screen.getByTestId("event-hero-status");
    expect(status).toHaveTextContent(/Upcoming event/);
    expect(within(status).getByTestId("event-hero-timing")).toBeInTheDocument();
  });
});

// Benjamin, for the team: "add to calendar" should work with what the device
// prefers rather than force one system. No browser reveals the calendar app,
// but the operating system is a strong proxy — so one tap does the likely
// thing, and a caret offers Apple, Google, Outlook and the file to everyone.
describe("EventHero — Add to calendar follows the device", () => {
  const timed = () => ({
    ...v4v,
    tags: [...v4v.tags, ["end", String(NOW + 10 * 86_400 + 2 * 3600)], ["location", "600 Brazos St, Austin, TX"]],
  });
  const ua = (value: string) => Object.defineProperty(window.navigator, "userAgent", { value, configurable: true });
  const uaBefore = window.navigator.userAgent;
  afterEach(() => {
    ua(uaBefore);
    vi.restoreAllMocks();
  });

  it("on an iPhone the button hands the event to Apple Calendar as a file", async () => {
    ua("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Safari/604");
    const clicks: string[] = [];
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      clicks.push(this.getAttribute("download") ?? "");
    };
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:ics"), revokeObjectURL: vi.fn() });
    try {
      render(<EventHero event={timed()} />);
      await screen.findByTestId("event-hero-host");
      const primary = screen.getByTestId("event-hero-calendar");
      expect(primary).toHaveTextContent("Add to Apple Calendar");
      fireEvent.click(primary);
      expect(clicks[0]).toMatch(/\.ics$/);
    } finally {
      HTMLAnchorElement.prototype.click = orig;
    }
  });

  it("on Android the button is a Google Calendar link; on Windows, Outlook; the caret lists all four", async () => {
    ua("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36");
    const { unmount } = render(<EventHero event={timed()} />);
    await screen.findByTestId("event-hero-host");
    const google = screen.getByTestId("event-hero-calendar");
    expect(google).toHaveTextContent("Add to Google Calendar");
    expect(google.getAttribute("href")).toContain("calendar.google.com");
    // The fixture's own place rides along.
    expect(new URL(google.getAttribute("href")!).searchParams.get("location")).toMatch(/Fork & Coin/);
    expect(new URL(google.getAttribute("href")!).searchParams.get("dates")).toMatch(/^\d{8}T\d{6}Z\/\d{8}T\d{6}Z$/);
    expect(google.getAttribute("target")).toBe("_blank");
    fireEvent.click(screen.getByTestId("event-hero-calendar-more"));
    const menu = screen.getByTestId("event-hero-calendar-menu");
    expect(within(menu).getByTestId("event-hero-cal-apple")).toHaveTextContent("Apple Calendar");
    expect(within(menu).getByTestId("event-hero-cal-google").getAttribute("href")).toContain("calendar.google.com");
    expect(within(menu).getByTestId("event-hero-cal-outlook").getAttribute("href")).toContain("outlook.live.com");
    expect(within(menu).getByTestId("event-hero-cal-ics")).toHaveTextContent(/\.ics/);
    unmount();

    ua("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120");
    render(<EventHero event={timed()} />);
    await screen.findByTestId("event-hero-host");
    const outlook = screen.getByTestId("event-hero-calendar");
    expect(outlook).toHaveTextContent("Add to Outlook");
    expect(outlook.getAttribute("href")).toContain("outlook.live.com");
  });
});

// NIP-52 lets a `p` tag name the host (Flockstr writes "host", Formstr "organizer"). Event
// Index signs each event with its calendar's key and adds a "host" `p` for every calendar
// that lists it, so a co-hosted event names each calendar, and each links to its page.
describe("EventHero — the hosts the event names", () => {
  const CO = "d".repeat(64);
  const ORG = "e".repeat(64);
  const names = new Map([
    [v4v.pubkey, { display_name: "AI Builders" }],
    [CO, { display_name: "Venice Tech" }],
    [ORG, { name: "fiatjaf" }],
  ]);
  beforeEach(() => {
    profileMapMock.mockImplementation(
      async (pks) => new Map(pks.flatMap((pk) => (names.has(pk) ? [[pk, names.get(pk)!]] : []))),
    );
  });

  it("names every host calendar of a co-hosted event, each a link to its profile", async () => {
    const cohosted = {
      ...v4v,
      tags: [
        ...v4v.tags,
        ["p", v4v.pubkey, "wss://relay.eventindex.space", "host"],
        ["p", CO, "wss://relay.eventindex.space", "host"],
      ],
    };
    render(<EventHero event={cohosted} />);
    const host = await screen.findByTestId("event-hero-host");
    await waitFor(() => expect(host).toHaveTextContent("By AI Builders and Venice Tech"));
    const hrefs = within(host)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([`/p/${nip19.npubEncode(v4v.pubkey)}`, `/p/${nip19.npubEncode(CO)}`]);
  });

  it("an organizer the event names is its host, in place of whoever signed it", async () => {
    render(<EventHero event={{ ...v4v, tags: [...v4v.tags, ["p", ORG, "", "organizer"]] }} />);
    const host = await screen.findByTestId("event-hero-host");
    await waitFor(() => expect(host).toHaveTextContent("By fiatjaf"));
    expect(host).not.toHaveTextContent("AI Builders");
    // One host: the whole line is the link.
    expect(host.getAttribute("href")).toBe(`/p/${nip19.npubEncode(ORG)}`);
  });

  it("with no host named, the signer is the host", async () => {
    render(<EventHero event={v4v} />);
    const host = await screen.findByTestId("event-hero-host");
    await waitFor(() => expect(host).toHaveTextContent("By AI Builders"));
  });
});

describe("EventHero — issue #243 (NIP-52)", () => {
  const at = (tags: string[][], extra: Partial<typeof v4v> = {}) => ({
    ...v4v,
    ...extra,
    tags: [["d", "meetup"], ["title", "Python Users Group"], ["start", String(NOW + 3 * 86_400)], ...tags],
  });

  it("maps the `g` geohash on OpenStreetMap, only once asked; without one, the place's words", () => {
    render(
      <EventHero
        event={at([
          ["location", "Downtown library"],
          ["g", "9mudwj"],
        ])}
      />,
    );
    expect(screen.getByText("Downtown library").closest("a")?.getAttribute("href")).toContain("openstreetmap.org");
    expect(screen.queryByTestId("event-hero-map")).toBeNull();
    fireEvent.click(screen.getByTestId("event-hero-map-show"));
    expect(screen.getByTestId("event-hero-map").getAttribute("src")).toContain("openstreetmap.org/export/embed.html");
  });

  it("without a picture draws its poster from its date and title, not the stock one", () => {
    render(<EventHero event={at([])} />);
    expect(screen.getByTestId("event-hero-drawn-poster")).toHaveTextContent("Python Users Group");
    expect(screen.queryByTestId("event-hero-image")).toBeNull();
  });

  it("adds to the calendar from the event's own .ics record when an `r` links one", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<EventHero event={at([["r", "https://api.eventindex.space/api/1.0/events/abc.ics"]])} />);
    fireEvent.click(screen.getByTestId("event-hero-calendar-more"));
    fireEvent.click(screen.getByTestId("event-hero-cal-ics"));
    expect(open).toHaveBeenCalledWith("https://api.eventindex.space/api/1.0/events/abc.ics", "_blank", "noopener");
    open.mockRestore();
  });

  it("opens an .ics record only from Event Index's API: any other host's file is built on the device instead", () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    render(<EventHero event={at([["r", "https://elsewhere.example/events/abc.ics"]])} />);
    fireEvent.click(screen.getByTestId("event-hero-calendar-more"));
    fireEvent.click(screen.getByTestId("event-hero-cal-ics"));
    expect(open).not.toHaveBeenCalled();
    open.mockRestore();
    expect(icsRecordOf({ tags: [["r", "https://api.eventindex.space.evil.example/x.ics"]] })).toBeNull();
    expect(icsRecordOf({ tags: [["r", "http://api.eventindex.space/x.ics"]] })).toBeNull();
    expect(icsRecordOf({ tags: [["r", "https://API.EventIndex.space/api/1.0/events/abc.ics"]] })).toBe(
      "https://api.eventindex.space/api/1.0/events/abc.ics",
    );
  });

  it("a title that says Cancelled: is cancelled — the title without it, no RSVP; so is Event Index's status tag", () => {
    render(
      <EventHero
        event={{
          ...v4v,
          tags: [
            ["d", "x"],
            ["title", "Cancelled: Hack night"],
            ["start", String(NOW + 86_400)],
          ],
        }}
      />,
    );
    expect(screen.getByTestId("event-hero-cancelled")).toBeInTheDocument();
    expect(screen.getByTestId("event-hero-title")).toHaveTextContent(/^Hack night$/);
    expect(screen.queryByTestId("event-rsvp")).toBeNull();
    cleanupAndRender(
      <EventHero
        event={{
          ...v4v,
          tags: [
            ["d", "y"],
            ["title", "Hack night"],
            ["start", String(NOW + 86_400)],
            ["status", "cancelled"],
          ],
        }}
      />,
    );
    // Event Index's `status: cancelled` (NIP-52 has none): cancelled too, the title as it is.
    expect(screen.getByTestId("event-hero-cancelled")).toBeInTheDocument();
    expect(screen.getByTestId("event-hero-title")).toHaveTextContent(/^Hack night$/);
    expect(screen.queryByTestId("event-rsvp")).toBeNull();
  });

  it("says how many going the reader trusts, their faces first", async () => {
    const [a, b, c] = ["a1", "b2", "c3"].map((x) => x.repeat(32));
    trustedKeys.add(c);
    const ev = at([]);
    rsvpsMock.mockResolvedValue(
      new Map([[`31923:${ev.pubkey}:meetup`, { going: 3, faces: [a, b, c], people: [a, b, c] }]]),
    );
    render(<EventHero event={ev} />);
    expect(await screen.findByTestId("event-hero-guests-trusted")).toHaveTextContent("1 you trust");
    const faces = within(screen.getByTestId("event-hero-guests")).getAllByTestId(/^event-hero-guest-/);
    expect(faces[0].getAttribute("data-testid")).toBe(`event-hero-guest-${c}`);
  });

  it("names the calendars whose own `a` lists it, asked by #a", async () => {
    const ev = at([]);
    const address = `31923:${ev.pubkey}:meetup`;
    calendarsMock.mockResolvedValue([
      {
        id: "e".repeat(64),
        kind: 31924,
        pubkey: "f".repeat(64),
        created_at: NOW,
        content: "",
        sig: "",
        tags: [
          ["d", "pythonsd"],
          ["title", "San Diego Python"],
          ["a", address],
        ],
      },
    ]);
    render(<EventHero event={ev} />);
    expect(await screen.findByTestId("event-hero-calendars")).toHaveTextContent("On San Diego Python");
    expect(calendarsMock).toHaveBeenCalledWith([{ kinds: [31924], "#a": [address] }]);
  });
});

function cleanupAndRender(ui: React.ReactElement) {
  cleanup();
  return render(ui);
}
