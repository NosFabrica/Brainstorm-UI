/**
 * What the assistant's model comparison is run on (harness.ts): lists as the house dictionary
 * would hold them, and things to add in a person's own words, with what a right draft carries.
 *
 * No list here looks anything up, so a draft is what the model made of what was said and nothing
 * else: the only thing that varies between runs is the model, and whether it had the definitions.
 * One list, Workshop benches, is the house's own: no model can know its fields without reading them.
 */
import type { AddList } from "@/lib/assistant";
import type { HeaderEvent } from "@/lib/conceptResolution";
import type { EvalCase } from "./harness";

const CURATOR = "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450";
const at = (d: string) => `39998:${CURATOR}:${d}`;
const header = (id: string, d: string, tags: string[][]): HeaderEvent => ({
  id: id.repeat(64),
  pubkey: CURATOR,
  kind: 39998,
  created_at: 1,
  tags: [["d", d], ...tags, ["b", at(d), "pointer"]],
});

export const GITHUB = at("github-accounts");
export const PLACES = at("food-and-drink-places");
export const BOOKS = at("books");
export const PODCASTS = at("podcasts");
export const URLS = at("urls");
export const OUTLETS = at("news-outlets");
export const FEEDS = at("news-feeds");
export const TEAMS = at("sports-teams");
export const LEAGUES = at("sports-leagues");
export const BENCHES = at("workshop-benches");

const HEADERS = [
  header("a", "github-accounts", [
    ["names", "GitHub account", "GitHub accounts"],
    ["required", "github-username", "The account's handle on GitHub, without the @"],
    ["optional", "description"],
  ]),
  header("b", "food-and-drink-places", [
    ["names", "Food and Drink Place", "Food and Drink Places"],
    ["description", "Cafés, restaurants, bars and other places to eat or drink."],
    ["required", "name"],
    ["required", "category", "What kind of place: cafe, restaurant, bar, bakery, pub"],
    ["recommended", "address", "Street and number"],
    ["recommended", "locality", "The town or city"],
    ["recommended", "cuisine"],
    ["optional", "country"],
    ["optional", "description"],
    ["optional", "website"],
    ["field-type", "website", "url"],
  ]),
  header("c", "books", [
    ["names", "Book", "Books"],
    ["required", "title"],
    ["recommended", "author"],
    ["recommended", "isbn"],
    ["optional", "year"],
    ["optional", "lang"],
    ["optional", "subject"],
  ]),
  header("e", "podcasts", [
    ["names", "Podcast", "Podcasts"],
    ["description", "Podcast shows, by their feed. One item per show."],
    ["required", "title", "Show title"],
    ["required", "feed-url", "Feed address"],
    ["field-type", "feed-url", "url"],
    ["recommended", "author", "Host or publisher"],
    ["optional", "category"],
  ]),
  header("f", "urls", [
    ["names", "URL", "URLs"],
    ["description", "Things on the open web (articles, documents, videos, feeds), submitted by people."],
    ["required", "url", "Original"],
    ["field-type", "url", "url"],
    ["required", "title", "The resource's own title, e.g. a page's headline"],
    ["recommended", "description"],
    ["optional", "author", "The byline"],
  ]),
  header("7", "news-outlets", [
    ["names", "News Outlet", "News Outlets"],
    ["description", "Newspapers, broadcasters, magazines, news agencies and news sites. One item per outlet."],
    ["required", "name", "Outlet name"],
    ["recommended", "description", "A one-line description"],
    ["recommended", "website", "Website"],
    ["field-type", "website", "url"],
    ["recommended", "country", "Country"],
    ["recommended", "language", "Language"],
    ["optional", "type", "Type of outlet"],
  ]),
  header("8", "news-feeds", [
    ["names", "News Feed", "News Feeds"],
    ["description", "Feeds that news outlets publish their latest stories on (RSS, Atom). One item per feed."],
    ["required", "title", "Feed title"],
    ["required", "feed-url", "Feed address"],
    ["field-type", "feed-url", "url"],
    ["recommended", "outlet", "Outlet"],
    ["field-type", "outlet", "address"],
    ["optional", "site-name", "Outlet name"],
    ["optional", "section", "Section"],
  ]),
  header("6", "sports-teams", [
    ["names", "Sports Team", "Sports Teams"],
    [
      "description",
      "Sports teams and clubs that play in a league or competition, in any sport and any country. One item per team.",
    ],
    ["required", "name", "Team name"],
    ["recommended", "description", "A one-line description"],
    ["recommended", "sport", "Sport"],
    ["recommended", "league", "League"],
    ["field-type", "league", "address"],
    ["recommended", "country", "Country"],
    ["optional", "city", "Home city"],
    ["optional", "venue", "Home venue"],
  ]),
  header("5", "sports-leagues", [
    ["names", "Sports League", "Sports Leagues"],
    [
      "description",
      "Leagues, cups and tournaments that sports teams compete in, in any sport and any country. One item per competition.",
    ],
    ["required", "name", "Competition name"],
    ["recommended", "description", "A one-line description"],
    ["recommended", "sport", "Sport"],
    ["recommended", "country", "Country or region"],
    ["optional", "format", "Format"],
  ]),
  header("d", "workshop-benches", [
    ["names", "Workshop bench", "Workshop benches"],
    ["description", "Benches in the shared workshop that members can book."],
    ["required", "bench-code", "The code painted on the bench, as K-17"],
    ["recommended", "floor", "Which floor it stands on"],
    ["recommended", "keeper", "The group that looks after it"],
    ["optional", "booking-note"],
  ]),
];

/** Where the drawer's adapters look each list's things up (components/items/assistant/lists/readyLists `asks`). */
const LOOKS_UP: Record<string, string> = {
  "github-accounts": "GitHub",
  "food-and-drink-places": "OpenStreetMap",
  books: "Open Library",
  podcasts: "the podcast directory",
  urls: "the page",
  "news-outlets": "Wikidata",
  "news-feeds": "News Outlets",
  "sports-teams": "Wikidata",
  "sports-leagues": "Wikidata",
};

/** Each list with nothing on it yet, and nothing asked of anyone: what is said is taken at its word. */
export const LISTS: AddList<{ id: string; tags: string[][] }>[] = HEADERS.map((opened) => {
  const looksUp = LOOKS_UP[opened.tags.find((t) => t[0] === "d")![1]];
  return { opened, items: async () => [], ...(looksUp && { looksUp }) };
});

export const CASES: EvalCase[] = [
  {
    id: "account",
    says: "add octocat on GitHub",
    wants: [{ list: GITHUB, values: { "github-username": "octocat" } }],
  },
  {
    id: "account-described",
    says: "add the GitHub account hubot, it's GitHub's chat bot",
    wants: [{ list: GITHUB, values: { "github-username": "hubot" } }],
  },
  {
    id: "place",
    says: "add Café de Flore, a café at 172 Boulevard Saint-Germain in Paris",
    wants: [{ list: PLACES, values: { name: "Café de Flore", category: "cafe", locality: "Paris" } }],
  },
  {
    id: "book",
    says: "add the book Dune by Frank Herbert",
    wants: [{ list: BOOKS, values: { title: "Dune", author: "Frank Herbert" } }],
  },
  {
    id: "bench",
    says: "add bench K-17, it's on floor 2 and the tool library keeps it",
    wants: [{ list: BENCHES, values: { "bench-code": "K-17", floor: "2", keeper: "tool library" } }],
  },
  {
    id: "bench-oblique",
    says: "the bike co-op look after workbench B-04 down in the basement, put it on the list",
    wants: [{ list: BENCHES, values: { "bench-code": "B-04", floor: "basement", keeper: "bike co-op" } }],
  },
  {
    id: "two-lists",
    says: "add monalisa on GitHub, and the book Neuromancer by William Gibson",
    wants: [
      { list: GITHUB, values: { "github-username": "monalisa" } },
      { list: BOOKS, values: { title: "Neuromancer", author: "William Gibson" } },
    ],
  },
  {
    id: "podcast",
    says: "add the podcast 99% Invisible",
    wants: [{ list: PODCASTS, values: { title: "99% Invisible" } }],
  },
  {
    id: "link",
    says: "add https://paper.example/night-trams to the links",
    wants: [{ list: URLS, values: { url: "https://paper.example/night-trams" } }],
  },
  {
    id: "link-to-an-account",
    says: "add https://github.com/octocat",
    wants: [{ list: GITHUB, values: { "github-username": "octocat" } }],
  },
  {
    id: "outlet",
    says: "add the Texas Tribune",
    wants: [{ list: OUTLETS, values: { name: "Texas Tribune" } }],
  },
  {
    id: "outlet-by-site",
    says: "add this news site: https://paper.example",
    wants: [{ list: OUTLETS, values: { website: "https://paper.example" } }],
  },
  {
    id: "feed",
    says: "add The Paper's world news feed, https://paper.example/world/rss",
    wants: [{ list: FEEDS, values: { "feed-url": "https://paper.example/world/rss", section: "World" } }],
  },
  {
    id: "team",
    says: "add the Portland Thorns",
    wants: [{ list: TEAMS, values: { name: "Portland Thorns" } }],
  },
  {
    id: "team-of-a-sport",
    says: "add the Rangers, the baseball ones",
    wants: [{ list: TEAMS, values: { name: "Rangers", sport: "baseball" } }],
  },
  {
    id: "team-and-its-league",
    says: "add the Portland Thorns and the NWSL",
    wants: [
      { list: TEAMS, values: { name: "Portland Thorns" } },
      { list: LEAGUES, values: { name: "NWSL" } },
    ],
  },
  {
    id: "no-list",
    says: "add my cat's birthday, the 3rd of March",
    wants: [],
  },
];
