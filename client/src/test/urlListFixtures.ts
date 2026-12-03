/**
 * The community URLs list, for tests: its header as it is on the relay
 * (read 2026-12-03), and items made up to fill it the way a submission does.
 * The header is copied whole so a view's tests read through the same
 * declarations and display hints production does.
 */
import type { HeaderEvent } from "@/lib/conceptResolution";

export const URLS_AUTHOR = "2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331";
export const URLS_COMMUNITY = `39998:${URLS_AUTHOR}:urls`;

export const urlsHeader: HeaderEvent = {
  id: "5f25ca20b11cbe4cfa666ba5b72c446a6e5244b1fcbd460fa5f4e53471ed72fb",
  pubkey: URLS_AUTHOR,
  kind: 39998,
  created_at: 1796327429,
  tags: [
    ["d", "urls"],
    ["names", "URL", "URLs"],
    [
      "description",
      'Things on the open web (articles, documents, videos, feeds), submitted by people. Each item is one person’s submission, and its fields are the resource’s own metadata as that person found it. The url is the canonical address, with tracking parameters and the fragment removed. Items also carry it as NIP-73 external content, ["i", <url>] and ["k", "web"], so relays can find every submission of one URL.',
    ],
    ["required", "url", "Original"],
    ["field-type", "url", "url"],
    ["required", "title", "The resource's own title, e.g. a page's headline"],
    ["recommended", "description", "The resource's own summary, e.g. its meta or og:description"],
    ["recommended", "site-name", "The publication or site, e.g. Reuters"],
    ["recommended", "i", "The url again, as NIP-73 external content, so relays can find every submission of one URL"],
    ["field-type", "i", "url"],
    ["optional", "image", "A preview image, e.g. og:image"],
    ["field-type", "image", "url"],
    ["optional", "published-at", "When it was published, ISO 8601"],
    ["optional", "updated-at", "When it was last updated, ISO 8601"],
    ["optional", "author", "The byline"],
    ["optional", "format", "What kind of file it is, e.g. html, pdf, mp4"],
    ["optional", "paywall", "yes, no or partial (metered, or a free preview)"],
    ["optional", "language", "The language it is written in, BCP 47, e.g. en or pt-BR"],
    [
      "optional",
      "archive-url",
      "A snapshot on an ordinary web archive, e.g. web.archive.org or archive.ph. For a Nostr web archive use nostr-archive",
    ],
    ["field-type", "archive-url", "url"],
    ["optional", "nostr-archive", "A Nostr web archive: the nevent of its kind 4554 receipt, whose file is on Blossom"],
    ["field-type", "nostr-archive", "event"],
    ["display", "title", "title"],
    ["display", "summary", "description"],
    ["display", "image", "image"],
    ["display", "link", "url"],
    ["display", "fact", "site-name", "Source"],
    ["display", "fact", "author", "By"],
    ["display", "fact", "published-at", "Published"],
    ["display", "fact", "updated-at", "Updated"],
    ["display", "fact", "i", "URL"],
    ["display", "fact", "format", "Format"],
    ["display", "fact", "language", "Language"],
    ["display", "fact", "paywall", "Paywall"],
    ["display", "fact", "archive-url", "Archived copy"],
    ["display", "fact", "nostr-archive", "Nostr archive"],
    ["b", "39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:urls", "pointer"],
  ],
};

/** A submission: an item of the list, signed by whoever sent it in. */
export function urlItem(d: string, fields: [string, string][]) {
  return {
    id: d.padEnd(64, "0").slice(0, 64),
    pubkey: "7".repeat(64),
    kind: 39999,
    created_at: 1_796_300_000,
    content: "",
    tags: [["d", d], ["z", URLS_COMMUNITY], ...fields],
  };
}

/** A news article with every field a newsroom's page gives. */
export const bridgeStory = urlItem("harbour-bridge-reopens-1a2b3c4d", [
  ["url", "https://www.example-times.com/world/harbour-bridge-reopens"],
  ["title", "Harbour bridge reopens after two-year repair"],
  ["description", "Traffic returned to the crossing at dawn, a month ahead of schedule and under budget."],
  ["site-name", "Example Times"],
  ["i", "https://www.example-times.com/world/harbour-bridge-reopens"],
  ["k", "web"],
  ["image", "https://www.example-times.com/img/harbour-bridge.jpg"],
  ["published-at", "2026-12-03T14:05:00Z"],
  ["updated-at", "2026-12-03T16:30:00Z"],
  ["author", "Staff reporter"],
  ["format", "html"],
  ["paywall", "partial"],
  ["language", "en"],
  ["archive-url", "https://web.archive.org/web/2026/https://www.example-times.com/world/harbour-bridge-reopens"],
]);

/** The least a submission can be: an address and a title. */
export const bareLink = urlItem("a-plain-page-5e6f7a8b", [
  ["url", "https://www.example.org/notes/plain"],
  ["title", "A plain page"],
]);
