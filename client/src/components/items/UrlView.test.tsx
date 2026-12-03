// @vitest-environment jsdom
/**
 * A link on its own page, the tier-three way (ADR 0007): it reads as the
 * announcement of the page it names: the picture, the publication, the
 * headline, who wrote it and when, what it says, and one button to go and
 * read it. All of it from the item, through the definition as it is on the
 * relay; nothing is asked of the site.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";
import { useResolvedItemView, isReady } from "@/hooks/useItemView";
import { bareLink, bridgeStory, urlItem, urlsHeader, URLS_COMMUNITY } from "@/test/urlListFixtures";

const { COMMUNITY } = vi.hoisted(() => ({
  COMMUNITY: "39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:urls",
}));

const viewer = vi.hoisted(() => ({ isAdmin: false, pubkey: null as string | null }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => (viewer.pubkey ? { isAdmin: viewer.isAdmin, pubkey: viewer.pubkey } : null),
}));
vi.mock("@/hooks/useLinkTemplates", () => ({ useLinkTemplates: () => ({ data: new Map() }) }));
vi.mock("@/hooks/useDictionaryConcepts", () => ({
  useDictionaryConcepts: () => ({ shown: [COMMUNITY], rendered: [COMMUNITY], known: true }),
}));
vi.mock("@/components/dictionary/DListItemNeighbours", () => ({
  DListItemNeighbours: () => <div data-testid="neighbours-slot" />,
}));
vi.mock("@/hooks/useItemEngagement", () => ({
  useItemEngagement: () => ({ endorsers: [], claimants: [], pending: false }),
  useEndorseItem: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/useWotItems", () => ({
  useWotItems: (items: { pubkey: string }[]) => ({
    trusted: items,
    outside: [],
    pending: false,
    source: "house",
    observer: "house",
  }),
}));
vi.mock("@/hooks/useMyFollows", () => ({ useMyFollows: () => ({ follows: new Set(), ready: true, signedIn: false }) }));
vi.mock("@/hooks/useAuthorScores", () => ({ useAuthorScores: () => () => null }));
const people = vi.hoisted(() => ({ known: new Map<string, { pubkey: string; npub: string; name?: string }>() }));
vi.mock("@/hooks/useProfileMap", () => ({ useProfileMap: () => people.known }));

// What the network tagged the item: the page reads it as the item's own page does (hooks/useTags).
const tagged = vi.hoisted(() => ({ tags: [] as Record<string, unknown>[] }));
vi.mock("@/hooks/useTags", () => ({ useEventTags: () => ({ data: { tags: tagged.tags } }) }));
vi.mock("@/components/items/AreasMap", () => ({
  AreasMap: ({ cells }: { cells: string[] }) => <div data-testid="areas-map" data-cells={cells.join(",")} />,
}));
/** The News tag as config/dictionary names it, carried by the network or not. */
const news = (more: Record<string, unknown> = {}) => ({
  key: "news",
  authorPubkey: "2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331",
  slug: "news",
  name: "News",
  applications: 2,
  disputes: 0,
  asserters: [],
  counted: true,
  ...more,
});

import { UrlView } from "./UrlView";

function Page({ event, header = urlsHeader }: { event: typeof bridgeStory; header?: HeaderEvent }) {
  const resolved = resolveConcept({ community: header, communityCoordinate: URLS_COMMUNITY });
  const view = useResolvedItemView(event, resolved);
  if (!isReady(view)) return <p>not ready</p>;
  return <UrlView event={event} view={view} />;
}

beforeEach(() => {
  viewer.isAdmin = false;
  viewer.pubkey = null;
  people.known = new Map();
  tagged.tags = [];
});

describe("UrlView", () => {
  it("leads with the picture, the publication and the headline, then what the page says", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    const story = screen.getByTestId("url-story");
    expect(within(story).getByTestId("url-image")).toHaveAttribute(
      "src",
      expect.stringContaining("harbour-bridge.jpg"),
    );
    expect(within(story).getByTestId("url-site")).toHaveTextContent("Example Times");
    expect(within(story).getByRole("heading", { level: 1 })).toHaveTextContent(
      "Harbour bridge reopens after two-year repair",
    );
    expect(within(story).getByTestId("url-summary")).toHaveTextContent("Traffic returned to the crossing at dawn");
  });

  it("says who wrote it and when it was published, and when it was last changed", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    const byline = screen.getByTestId("url-byline");
    expect(byline).toHaveTextContent("By Staff reporter");
    expect(within(byline).getByTestId("url-published")).toHaveAttribute("datetime", "2026-12-03T14:05:00.000Z");
    expect(within(byline).getByTestId("url-updated")).toHaveAttribute("datetime", "2026-12-03T16:30:00.000Z");
    expect(within(byline).getByTestId("url-updated")).toHaveTextContent(/^Updated /);
  });

  it("says who shared it and when, right under the story: who brought it is the first thing to weigh", () => {
    const sharer = bridgeStory.pubkey;
    people.known = new Map([[sharer, { pubkey: sharer, npub: "npub1sharer", name: "Ada" }]]);
    renderWithProviders(<Page event={bridgeStory} />);
    const shared = screen.getByTestId("url-shared-by");
    expect(shared).toHaveTextContent(/^Shared by Ada/);
    expect(within(shared).getByRole("link", { name: "Ada" })).toHaveAttribute("href", "/p/npub1sharer");
    expect(within(shared).getByTestId("url-shared-at")).toHaveAttribute(
      "datetime",
      new Date(bridgeStory.created_at * 1000).toISOString(),
    );
  });

  it("names a sharer it has no profile for by their npub, shortened", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.getByTestId("url-shared-by")).toHaveTextContent(/^Shared by npub1[a-z0-9]{7}\.\.\./);
  });

  it("wears News and says where it affects, by city, with the areas on a map", () => {
    tagged.tags = [news({ areas: ["dr5", "dr4"] })];
    renderWithProviders(<Page event={bridgeStory} />);
    const story = screen.getByTestId("url-story");
    expect(within(story).getByTestId("url-news")).toHaveTextContent("News");
    expect(within(story).getByTestId("url-areas")).toHaveTextContent("Near New York and Philadelphia");
    expect(within(screen.getByTestId("url-where")).getByTestId("areas-map")).toHaveAttribute("data-cells", "dr5,dr4");
  });

  it("is News with no place when the tagging names none: no line of where, no map", () => {
    tagged.tags = [news()];
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.getByTestId("url-news")).toHaveTextContent("News");
    expect(screen.queryByTestId("url-areas")).toBeNull();
    expect(screen.queryByTestId("url-where")).toBeNull();
  });

  it("shows the areas on the map even when no city it knows is near them", () => {
    tagged.tags = [news({ areas: ["000"] })];
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.queryByTestId("url-areas")).toBeNull();
    expect(screen.getByTestId("areas-map")).toHaveAttribute("data-cells", "000");
  });

  it("wears nothing for a link the network hasn't tagged News: another tag, or one it doesn't carry", () => {
    tagged.tags = [news({ counted: false, areas: ["dr5"] }), news({ key: "other", slug: "bitcoin", areas: ["dr5"] })];
    renderWithProviders(<Page event={bridgeStory} />);
    for (const absent of ["url-news", "url-areas", "url-where"]) expect(screen.queryByTestId(absent)).toBeNull();
  });

  it("shows the real host beside a publication's name: the name is the sharer's word, the host is where the button goes", () => {
    const { unmount } = renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.getByTestId("url-site")).toHaveTextContent("Example Times");
    expect(screen.getByTestId("url-host")).toHaveTextContent("example-times.com");
    unmount();
    // A page named only by its host says it once.
    renderWithProviders(<Page event={bareLink} />);
    expect(screen.getByTestId("url-site")).toHaveTextContent("example.org");
    expect(screen.queryByTestId("url-host")).toBeNull();
  });

  it("still draws the story when the submission's own date is one no calendar holds", () => {
    renderWithProviders(<Page event={{ ...bridgeStory, created_at: 1e16 }} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Harbour bridge reopens");
    expect(screen.getByTestId("url-shared-by")).toHaveTextContent(/^Shared by/);
    expect(screen.queryByTestId("url-shared-at")).toBeNull();
  });

  it("has one thing to do: go and read it, on the site, in a new window", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    const read = within(screen.getByTestId("url-actions")).getByRole("link", { name: "Read on Example Times" });
    expect(read).toHaveAttribute("href", "https://www.example-times.com/world/harbour-bridge-reopens");
    expect(read).toHaveAttribute("target", "_blank");
    expect(read.getAttribute("rel")).toContain("noopener");
    expect(read.getAttribute("rel")).toContain("nofollow");
  });

  it("doesn't offer the same address twice: the list's own link is the read button", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    const there = within(screen.getByTestId("url-actions"))
      .getAllByRole("link")
      .filter((a) => a.getAttribute("href") === "https://www.example-times.com/world/harbour-bridge-reopens");
    expect(there).toHaveLength(1);
  });

  it("offers the archived copy beside it when the item names one", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    expect(within(screen.getByTestId("url-actions")).getByRole("link", { name: "Archived copy" })).toHaveAttribute(
      "href",
      expect.stringContaining("web.archive.org"),
    );
  });

  it("warns of a paywall before the click, in a reader's words", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.getByTestId("url-paywall")).toHaveTextContent("Limited free access");
  });

  it("draws a page that gives only an address and a title without a gap where the rest would be", () => {
    renderWithProviders(<Page event={bareLink} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("A plain page");
    expect(screen.getByTestId("url-site")).toHaveTextContent("example.org");
    expect(screen.getByRole("link", { name: "Read on example.org" })).toHaveAttribute(
      "href",
      "https://www.example.org/notes/plain",
    );
    for (const absent of ["url-image", "url-byline", "url-summary", "url-paywall"])
      expect(screen.queryByTestId(absent)).toBeNull();
    expect(screen.queryByRole("link", { name: "Archived copy" })).toBeNull();
  });

  it("says what language it's in only when that isn't the reader's", () => {
    const { unmount } = renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.queryByTestId("url-language")).toBeNull();
    unmount();
    const lisbon = urlItem("ponte-reabre", [
      ["url", "https://www.example.pt/mundo/ponte-reabre"],
      ["title", "Ponte reabre após dois anos de obras"],
      ["language", "pt-BR"],
    ]);
    renderWithProviders(<Page event={lisbon} />);
    expect(screen.getByTestId("url-language")).toHaveTextContent(/^In .*Portuguese/);
  });

  it("says when it isn't a web page: a PDF or a video is a different kind of click", () => {
    const report = urlItem("annual-report", [
      ["url", "https://www.example.org/files/annual-report.pdf"],
      ["title", "Annual report"],
      ["format", "pdf"],
    ]);
    const { unmount } = renderWithProviders(<Page event={report} />);
    expect(screen.getByTestId("url-format")).toHaveTextContent("PDF");
    unmount();
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.queryByTestId("url-format")).toBeNull();
  });

  it("shows who you trust that stands behind it, and the rest of the list", () => {
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.getByTestId("url-verdict")).toBeInTheDocument();
    expect(screen.getByTestId("neighbours-slot")).toBeInTheDocument();
  });

  it("keeps the concept's name and the field fold for admins: readers see the story", () => {
    const { unmount } = renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.queryByTestId("url-concept")).toBeNull();
    unmount();
    viewer.pubkey = "9".repeat(64);
    viewer.isAdmin = true;
    renderWithProviders(<Page event={bridgeStory} />);
    expect(screen.getByTestId("url-concept")).toHaveTextContent("URL");
  });
});
