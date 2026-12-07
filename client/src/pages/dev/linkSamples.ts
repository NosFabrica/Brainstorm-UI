/**
 * Made-up submissions to the community URLs list, for /dev/links: one for
 * each way a page on the open web arrives (a wire story with everything, a
 * paywalled daily, another language, a PDF, a video, a bare address). The
 * headlines and publications are invented, shaped like the real thing, so no
 * publisher's words sit in the repo; the pictures are stock placeholders.
 * Unsigned and never published: they exist only on that page.
 */
/** The community URLs list these are submitted to: sample data, as an item's `z` tag carries it. */
const URLS_LIST = "39998:2efaa715bbb46dd5be6b7da8d7700266d11674b913b8178addb5c2e63d987331:urls";

export interface LinkSample {
  /** What this one is there to show. */
  shows: string;
  event: { id: string; pubkey: string; kind: number; created_at: number; content: string; tags: string[][] };
  /**
   * The network tagged it News, naming these areas as geohashes (none: News
   * and no place). Made up like the rest: the gallery hands the page this
   * answer in place of asking a relay about an item that doesn't exist.
   */
  news?: string[];
}

const NOW = Math.floor(Date.now() / 1000);
const HOUR = 3600;
const iso = (secondsAgo: number) => new Date((NOW - secondsAgo) * 1000).toISOString();
const picture = (seed: string) => `https://picsum.photos/seed/${seed}/1200/630`;

function sample(
  n: number,
  shows: string,
  submittedAgo: number,
  fields: [string, string][],
  news?: string[],
): LinkSample {
  const url = fields.find((f) => f[0] === "url")?.[1] ?? "";
  return {
    shows,
    news,
    event: {
      id: n.toString(16).padStart(64, "0"),
      pubkey: String(n % 3 || 3).repeat(64),
      kind: 39999,
      created_at: NOW - submittedAgo,
      content: "",
      tags: [
        ["d", `dev-link-sample-${n}`],
        ["z", URLS_LIST],
        ...fields,
        ...(url
          ? [
              ["i", url],
              ["k", "web"],
            ]
          : []),
      ],
    },
  };
}

export const LINK_SAMPLES: LinkSample[] = [
  sample(
    1,
    "A wire story with everything: picture, publication, byline, both dates. News, in two areas",
    HOUR,
    [
      ["url", "https://www.example-wire.com/world/harbour-bridge-reopens"],
      ["title", "Harbour bridge reopens after two-year repair, a month ahead of schedule"],
      [
        "description",
        "Traffic returned to the crossing at dawn. Engineers replaced every cable on the 90-year-old span while ferries carried commuters across the bay.",
      ],
      ["site-name", "Example Wire"],
      ["image", picture("bridge")],
      ["published-at", iso(3 * HOUR)],
      ["updated-at", iso(HOUR)],
      ["author", "Staff reporter"],
      ["format", "html"],
      ["paywall", "no"],
      ["language", "en"],
      ["archive-url", "https://web.archive.org/web/2026/https://www.example-wire.com/world/harbour-bridge-reopens"],
    ],
    ["dr5", "dr4"],
  ),
  sample(
    2,
    "A public broadcaster: a large picture, free to read, no byline. News across many areas, some far from any city",
    20 * HOUR,
    [
      ["url", "https://www.example-broadcast.org/news/science/glacier-survey"],
      ["title", "Survey finds the valley's glacier grew for the first time in forty years"],
      ["description", "Two cold winters and a cloudy summer added three metres of ice, researchers say."],
      ["site-name", "Example Broadcast News"],
      ["image", picture("glacier")],
      ["published-at", iso(26 * HOUR)],
      ["language", "en"],
    ],
    // The areas of a real tagging read from the relay on 2026-12-03.
    ["9yz", "dr4", "dr5", "dqg", "dqf", "dqc", "dqd", "dq6", "dq1"],
  ),
  sample(3, "A financial daily behind a paywall: subscribers only", 2 * HOUR, [
    ["url", "https://www.example-ledger.com/markets/central-bank-holds-rates"],
    ["title", "Central bank holds rates as shipping costs ease"],
    ["description", "Policymakers voted seven to two to wait for another quarter of data."],
    ["site-name", "The Example Ledger"],
    ["image", picture("ledger")],
    ["published-at", iso(5 * HOUR)],
    ["author", "Markets desk"],
    ["paywall", "yes"],
    ["language", "en"],
  ]),
  sample(
    4,
    "A metro daily with a metered paywall, published last month. News, with no area named",
    30 * 24 * HOUR,
    [
      ["url", "https://www.example-courier.com/city/night-buses-return"],
      ["title", "Night buses return to twelve routes"],
      ["description", "The service that ended three years ago starts again on Friday, every twenty minutes until 4am."],
      ["site-name", "Example Courier"],
      ["image", picture("nightbus")],
      ["published-at", iso(31 * 24 * HOUR)],
      ["author", "City desk"],
      ["paywall", "partial"],
      ["language", "en"],
    ],
    [],
  ),
  sample(
    5,
    "Another language than the reader's. News in one area",
    6 * HOUR,
    [
      ["url", "https://www.exemple-quotidien.fr/monde/le-pont-rouvre"],
      ["title", "Le pont du port rouvre après deux ans de travaux"],
      ["description", "La circulation a repris à l'aube, un mois avant la date prévue."],
      ["site-name", "Le Quotidien Exemple"],
      ["image", picture("pont")],
      ["published-at", iso(8 * HOUR)],
      ["language", "fr"],
    ],
    ["u09"],
  ),
  sample(6, "A PDF: no picture, no date, a different kind of click", 3 * 24 * HOUR, [
    ["url", "https://www.example.org/papers/peer-review-of-open-protocols.pdf"],
    ["title", "Peer review of open protocols: a field study"],
    ["description", "Forty maintainers on how changes to a shared protocol get proposed, argued over and adopted."],
    ["author", "Working group on open protocols"],
    ["format", "pdf"],
    ["language", "en"],
  ]),
  sample(7, "A video", 12 * HOUR, [
    ["url", "https://video.example.com/watch/keynote-webs-of-trust"],
    ["title", "Keynote: what webs of trust can and can't tell you"],
    ["description", "A forty-minute talk from this year's conference, with questions."],
    ["site-name", "Example Video"],
    ["image", picture("keynote")],
    ["published-at", iso(4 * 24 * HOUR)],
    ["format", "mp4"],
    ["language", "en"],
  ]),
  sample(8, "The least a submission can be: an address and a title", 5 * 24 * HOUR, [
    ["url", "https://blog.example.net/notes/why-i-run-my-own-relay"],
    ["title", "Why I run my own relay"],
  ]),
  sample(9, "A very long headline and summary, and a picture that won't load", 90 * 60, [
    ["url", "https://www.example-gazette.com/local/council-votes"],
    [
      "title",
      "Council votes nine to four, after a six-hour session that ran past midnight, to move the weekly market from the square it has occupied since 1887 to the old tram depot",
    ],
    [
      "description",
      "Stallholders packed the public gallery. Supporters said the depot has a roof, power and room for twice as many stalls; opponents said a market nobody walks past is a market nobody visits. The move takes effect in the spring, with free pitches for the first three months and a shuttle from the square on market days.",
    ],
    ["site-name", "Example Gazette"],
    ["image", "https://www.example-gazette.com/img/not-there.jpg"],
    ["published-at", iso(2 * HOUR)],
    ["author", "Local democracy reporter"],
    ["language", "en"],
  ]),
];
