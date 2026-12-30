// @vitest-environment jsdom
/**
 * A team's own page (ADR 0007, tier three), read through its governing definition: who they are,
 * the way into the reader's paper, and, for a league whose scores the app has, what they have
 * played and what is next.
 */
import { Suspense } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import { observerList } from "@/config/dictionary";
import { parseCoordinate } from "@/lib/dlistFields";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";
import { isReady, useResolvedItemView } from "@/hooks/useItemView";
import { SEASON } from "@/test/openLigaDb";

type Item = { id: string; pubkey: string; kind: number; created_at: number; content: string; tags: string[][] };
const lists = vi.hoisted(() => ({ held: [] as unknown[], asked: [] as string[] }));
vi.mock("@/hooks/useConceptItems", () => ({
  useListItems: (headers: string[]) => {
    lists.asked.push(...headers);
    return { data: headers.length > 0 ? { items: lists.held, truncated: false } : undefined, isPending: false };
  },
}));
vi.mock("@/components/dictionary/DListItemNeighbours", () => ({
  DListItemNeighbours: ({ more = true }: { more?: boolean }) => <div data-testid="neighbours" data-more={more} />,
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => null }));
vi.mock("@/hooks/useLinkTemplates", () => ({ useLinkTemplates: () => ({ data: new Map() }) }));
vi.mock("@/hooks/useDictionaryConcepts", () => ({
  useDictionaryConcepts: () => ({ shown: [], rendered: [], known: true }),
}));
// Its own tests are beside it: here, what it was handed.
vi.mock("./AddToObserver", () => ({ AddToObserver: ({ team }: { team: string }) => <p data-testid="add">{team}</p> }));

import { tierThreeFor } from "./itemViews";

const TEAMS = observerList("teams")!;
const CURATOR = parseCoordinate(TEAMS)!.pubkey;
const STRANGER = "5".repeat(64);
const HEADER: HeaderEvent = {
  id: "1".repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [
    ["d", "sports-teams"],
    ["names", "Sports Team", "Sports Teams"],
    ["required", "name"],
    ...[
      "description",
      "sport",
      "league",
      "country",
      "city",
      "venue",
      "common-name",
      "known-as",
      "image",
      "website",
    ].map((f) => ["optional", f]),
  ],
};
let n = 0;
const item = (d: string, fields: Record<string, string>, pubkey = CURATOR): Item => ({
  id: (++n).toString(16).padStart(64, "0"),
  pubkey,
  kind: 39999,
  created_at: 2,
  content: "",
  tags: [["d", d], ["z", TEAMS], ...Object.entries(fields)],
});
const LIGA = `39999:${CURATOR}:primeira-liga-football-portugal`;
const benfica = item("benfica", {
  name: "S.L. Benfica",
  description: "Portuguese <i>sports club</i> based in Lisbon",
  sport: "Football",
  country: "Portugal",
  city: "Lisbon",
  venue: "Estádio da Luz",
  "common-name": "Benfica",
  "known-as": "SLB, Águias",
  league: LIGA,
  website: "https://www.slbenfica.pt/",
});
const porto = item("porto", { name: "FC Porto", league: LIGA });
const liverpool = item("liverpool-fc-football-england", {
  name: "Liverpool F.C.",
  sport: "Football",
  country: "England",
  venue: "Anfield",
  league: `39999:${CURATOR}:premier-league-football-england`,
});

function Page({ event, definition = HEADER }: { event: Item; definition?: HeaderEvent }) {
  const view = useResolvedItemView(
    event,
    resolveConcept({ community: definition, communityCoordinate: TEAMS, house: null }),
  );
  if (!isReady(view)) return <p>not ready</p>;
  const View = tierThreeFor(event, view);
  return View ? (
    <Suspense fallback="opening">
      <View event={event} view={view} />
    </Suspense>
  ) : (
    <p>tier two</p>
  );
}
const title = (name: string) => screen.findByRole("heading", { level: 1, name }, { timeout: 10_000 });
const words = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim();
/** The `d` a link to an item's page carries. */
const opens = (link: HTMLElement) => nip19.decode(link.getAttribute("href")!.replace("/e/", "")).data;

const fetched = vi.fn();
beforeEach(() => {
  lists.held = [benfica, porto];
  lists.asked = [];
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T03:10:00Z") });
  fetched.mockReset();
  fetched.mockImplementation(
    async () => new Response(JSON.stringify(SEASON), { headers: { "X-Asked-At": "Wed, 30 Dec 2026 03:09:00 GMT" } }),
  );
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a team's page", () => {
  it("is the team and the others in its league, and asks for no scores the app doesn't have", async () => {
    renderWithProviders(<Page event={benfica} />);
    await title("S.L. Benfica");
    expect(screen.getByText("Football · Portugal")).toBeInTheDocument();
    expect(screen.getByText("Portuguese sports club based in Lisbon")).toBeInTheDocument();
    expect(screen.getByText("Estádio da Luz")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See what people say" })).toHaveAttribute("href", "/?q=Benfica");
    expect(screen.getByRole("link", { name: /slbenfica\.pt/ })).toHaveAttribute("href", "https://www.slbenfica.pt/");
    const others = within(screen.getByRole("region", { name: "More from this league" })).getAllByRole("link");
    expect(others.map((l) => l.getAttribute("title"))).toEqual(["FC Porto"]);
    // Its league's teams stand in for the list's other things.
    expect(screen.getByTestId("neighbours")).toHaveAttribute("data-more", "false");
    expect(fetched).not.toHaveBeenCalled();
    expect(screen.queryByText(/OpenLigaDB/)).toBeNull();
  }, 15_000);

  it("puts letters where a picture doesn't load", async () => {
    lists.held = [benfica, item("porto", { name: "FC Porto", league: LIGA, image: "https://pictures.example/p.png" })];
    renderWithProviders(<Page event={benfica} />);
    const tile = await screen.findByRole("link", { name: /FC Porto/ });
    // No resizer is set up here, so its first address is the picture's own: there is no second to try.
    fireEvent.error(tile.querySelector("img")!);
    expect(tile.querySelector("img")).toBeNull();
    expect(tile).toHaveTextContent(/^PO/);
  });

  it("offers it to the Observer by the name people write", async () => {
    const { unmount } = renderWithProviders(<Page event={benfica} />);
    expect(await screen.findByTestId("add")).toHaveTextContent("Benfica");
    unmount();
    renderWithProviders(<Page event={item("arsenal", { name: "Arsenal F.C." })} />);
    expect((await screen.findByTestId("add")).textContent).toBe("Arsenal");
  });

  it("one somebody else filed under the list is shown, with no scores, and not offered to a paper", async () => {
    renderWithProviders(<Page event={{ ...liverpool, pubkey: STRANGER }} />);
    await title("Liverpool F.C.");
    expect(screen.queryByTestId("add")).toBeNull();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("a definition that names no name leaves the item to the tier-two page", () => {
    const bare = {
      ...HEADER,
      tags: [
        ["d", "sports-teams"],
        ["required", "title"],
      ],
    };
    renderWithProviders(<Page event={benfica} definition={bare} />);
    expect(screen.getByText("tier two")).toBeInTheDocument();
  });
});

describe("a team whose league the app has the scores of", () => {
  it("shows its last five, its last match and its next, and where it stands", async () => {
    renderWithProviders(<Page event={liverpool} />);
    await title("Liverpool F.C.");
    expect(await screen.findByText(/5th of 20/)).toBeInTheDocument();
    const form = within(screen.getByRole("list", { name: "Last five in the league, oldest first" }));
    expect(form.getAllByRole("listitem").map((li) => words(li).replace(/,.*/, ""))).toEqual([
      "WWon",
      "LLost",
      "DDrew",
      "WWon",
      "DDrew",
    ]);
    const last = screen.getByTestId("team-last");
    expect(words(last)).toMatch(/^Full time.*Hull City1–1Half time 0–1LIVLiverpool/);
    expect(opens(within(last).getByRole("link", { name: "Hull City" }))).toMatchObject({
      identifier: "hull-city-afc-football-england",
      pubkey: CURATOR,
    });
    expect(words(screen.getByTestId("team-next"))).toMatch(/^Next in the league.*Aston Villa.*Today.*Liverpool/);
  });

  it("lists its other results and what is coming, the boards' two left out", async () => {
    renderWithProviders(<Page event={liverpool} />);
    const results = await screen.findByRole("region", { name: "Results" });
    expect(within(results).getAllByRole("listitem")).toHaveLength(5);
    expect(results).not.toHaveTextContent("Hull City");
    expect(screen.getByRole("region", { name: "Coming up" })).not.toHaveTextContent("Aston Villa");
  });

  it("opens the table at the team, and the whole of it when asked", async () => {
    renderWithProviders(<Page event={liverpool} />);
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(6);
    expect(within(table).getByRole("row", { current: true })).toHaveTextContent("Liverpool");
    fireEvent.click(screen.getByRole("button", { name: "Show the whole table" }));
    expect(within(table).getAllByRole("row")).toHaveLength(21);
  });

  it("says whose the scores are, how old, and what isn't in them", async () => {
    renderWithProviders(<Page event={liverpool} />);
    const source = await screen.findByRole("link", { name: "OpenLigaDB" });
    expect(source).toHaveAttribute("href", "https://www.openligadb.de/");
    expect(screen.getByRole("link", { name: "ODbL" })).toHaveAttribute("rel", "noopener noreferrer");
    expect(source.closest("p")).toHaveTextContent(/^Checked .*Cup matches/);
  });

  it("a match that has started says it has no result yet, in the place of what is next", async () => {
    vi.setSystemTime(new Date("2026-12-30T21:00:00Z"));
    renderWithProviders(<Page event={liverpool} />);
    expect(words(await screen.findByTestId("team-next"))).toMatch(/^No result yet.*Aston Villa/);
    expect(screen.getByRole("region", { name: "Coming up" })).toHaveTextContent("Coventry City");
  });

  it("stands without them while they load, and when they don't come", async () => {
    fetched.mockRejectedValue(new TypeError("offline"));
    renderWithProviders(<Page event={liverpool} />);
    await title("Liverpool F.C.");
    expect(screen.getByTestId("add")).toHaveTextContent("Liverpool");
    await waitFor(() => expect(screen.getByText("The scores didn't load.")).toBeInTheDocument());
    expect(screen.getByText("Anfield")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    fetched.mockImplementation(async () => new Response(JSON.stringify(SEASON)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("shows no scores, and no failure, while the new season has no matches yet", async () => {
    vi.setSystemTime(new Date("2027-07-03T12:00:00Z"));
    fetched.mockImplementation(async () => new Response("[]"));
    renderWithProviders(<Page event={liverpool} />);
    await title("Liverpool F.C.");
    await waitFor(() => expect(screen.queryByText("Loading the scores")).toBeNull());
    expect(fetched).toHaveBeenCalled();
    expect(screen.queryByText("The scores didn't load.")).toBeNull();
    expect(screen.queryByText(/Scores from/)).toBeNull();
    expect(screen.getByText("Anfield")).toBeInTheDocument();
  });

  it("before the season's first match has only what is coming", async () => {
    vi.setSystemTime(new Date("2026-08-01T12:00:00Z"));
    const fresh = SEASON.map((m) => ({ ...m, matchIsFinished: false, matchResults: [] }));
    fetched.mockImplementation(async () => new Response(JSON.stringify(fresh)));
    renderWithProviders(<Page event={liverpool} />);
    await screen.findByTestId("team-next");
    expect(screen.queryByTestId("team-last")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("region", { name: "Results" })).toBeNull();
  });
});
