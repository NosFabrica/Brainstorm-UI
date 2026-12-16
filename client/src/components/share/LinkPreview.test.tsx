// @vitest-environment jsdom
/**
 * Favicons without a third-party service: a site's own /favicon.ico first,
 * then the places sites actually keep them, then the apex domain when the
 * link said www — and only after all of that, the globe.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { stubVisibleIntersectionObserver } from "@/test/visibleIntersectionObserver";
import { __resetConnectionSpeed } from "@/lib/connection";
import { __resetFavicons, Favicon, LinkChip, LinkPreviewCard } from "./LinkPreview";

// Fountain's page, answered or not — the card is the player, not a fetch test.
const fountainItemMock = vi.fn<
  (url: string) => { loading: boolean; item: import("@/lib/fountain").FountainItem | null }
>(() => ({ loading: false, item: null }));
vi.mock("@/lib/fountain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/fountain")>()),
  useFountainItem: (url: string) => fountainItemMock(url),
}));

// Wavlake's catalogue, answered: the card is the inline player, not a fetch test.
vi.mock("@/lib/wavlake", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/wavlake")>();
  return {
    ...real,
    useWavlakeTrack: (id: string | undefined) =>
      id
        ? {
            loading: false,
            error: false,
            track: {
              id,
              title: "Need You Whole",
              artist: "Handled",
              audioUrl: "https://audio.nostr.build/x.mp3",
              duration: 201,
            },
          }
        : { loading: false, error: false, track: null },
  };
});

function img() {
  return document.querySelector("img[data-testid='favicon']") as HTMLImageElement | null;
}

describe("Favicon", () => {
  beforeEach(() => __resetFavicons());

  it("tries the host, then its apex, before settling on the globe", () => {
    render(<Favicon host="www.relayop.xyz" className="h-3 w-3" />);
    expect(img()?.getAttribute("src")).toBe("https://www.relayop.xyz/favicon.ico");
    fireEvent.error(img()!);
    expect(img()?.getAttribute("src")).toBe("https://relayop.xyz/favicon.ico");
    fireEvent.error(img()!);
    expect(img()).toBeNull();
    expect(screen.getByTestId("favicon-globe")).toBeInTheDocument();
  });

  it("does not repeat the apex when the host already is one", () => {
    render(<Favicon host="example.org" className="h-3 w-3" />);
    fireEvent.error(img()!);
    expect(img()).toBeNull();
  });

  it("a host whose icon failed once is not asked again this session", () => {
    const { unmount } = render(<Favicon host="nostrmag.com" className="h-3 w-3" />);
    fireEvent.error(img()!);
    unmount();
    render(<Favicon host="nostrmag.com" className="h-3 w-3" />);
    expect(img()).toBeNull();
    expect(screen.getByTestId("favicon-globe")).toBeInTheDocument();
  });

  it("a host whose icon loaded reuses it without walking again", () => {
    const { unmount } = render(<Favicon host="www.example.com" className="h-3 w-3" />);
    fireEvent.error(img()!);
    fireEvent.load(img()!);
    unmount();
    render(<Favicon host="www.example.com" className="h-3 w-3" />);
    expect(img()?.getAttribute("src")).toBe("https://example.com/favicon.ico");
  });
});

describe("LinkPreviewCard — a YouTube link plays where it is", () => {
  it("shows a click-to-play player instead of a card that bounces to YouTube", () => {
    render(<LinkPreviewCard url="https://youtu.be/dQw4w9WgXcQ" />);

    // The facade: poster + play, nothing fetched from YouTube yet.
    const card = screen.getByTestId("link-card-youtube");
    expect(card.querySelector("iframe")).toBeNull();
    expect(screen.getByRole("button", { name: /play youtube video/i })).toBeInTheDocument();
    expect(card.querySelector("img")?.getAttribute("src")).toContain("dQw4w9WgXcQ");

    fireEvent.click(screen.getByRole("button", { name: /play youtube video/i }));

    // Play swaps in the player, on the cookieless host, already running.
    const frame = card.querySelector("iframe");
    expect(frame?.getAttribute("src")).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(frame?.getAttribute("src")).toContain("autoplay=1");
    // The source is still one click away for whoever wants the site itself.
    const source = screen.getByTestId("link-card-youtube-source");
    expect(source.getAttribute("href")).toBe("https://youtu.be/dQw4w9WgXcQ");
    expect(source.getAttribute("target")).toBe("_blank");
    expect(source).toHaveTextContent(/YouTube · youtu\.be/);
  });
});

describe("LinkPreviewCard — audio links play where they are", () => {
  it("a Wavlake track link is the inline player, not a card that leaves", () => {
    render(<LinkPreviewCard url="https://wavlake.com/track/3b6d1e58-2f9d-4a7e-9c1b-0d2a6f7e8a90" />);
    const card = screen.getByTestId("wavlake-track");
    expect(card).toHaveTextContent("Need You Whole");
    expect(card).toHaveTextContent("Handled");
    expect(screen.getByTestId("track-play")).toHaveAttribute("aria-label", "Play");
    expect(screen.queryByTestId("link-card")).toBeNull();
  });

  it("a Fountain episode is a rich card — artwork, show, title, description — that plays where it is", () => {
    fountainItemMock.mockReturnValue({
      loading: false,
      item: {
        kind: "episode",
        id: "T0iRUdk8nBSfUEPLLcJ3",
        show: "Radio Detox",
        title: "Right Said Fred",
        description:
          "The conversation between Host Heather Larson and Right Said Fred covers the journey of independent artists.",
        image: "https://hosting-media.riverside.com/logos/b64d.jpeg",
        audio: "https://api.riverside.com/media/0abf.mp3",
        url: "https://fountain.fm/episode/T0iRUdk8nBSfUEPLLcJ3",
      },
    });
    render(<LinkPreviewCard url="https://fountain.fm/episode/T0iRUdk8nBSfUEPLLcJ3" />);

    const card = screen.getByTestId("fountain-card");
    expect(card).toHaveTextContent("Radio Detox");
    expect(card).toHaveTextContent("Right Said Fred");
    expect(card).toHaveTextContent(/journey of independent artists/);
    expect(card).toHaveTextContent(/Fountain/);
    expect(card.querySelector("img")?.getAttribute("src")).toBe("https://hosting-media.riverside.com/logos/b64d.jpeg");
    // The page stays one click away; the audio plays here.
    expect(screen.getByTestId("fountain-open").getAttribute("href")).toBe(
      "https://fountain.fm/episode/T0iRUdk8nBSfUEPLLcJ3",
    );
    const play = screen.getByTestId("fountain-play");
    expect(play).toHaveAttribute("aria-label", "Play");
    // jsdom has no media pipeline; the shared player only needs play() to answer.
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    fireEvent.click(play);
    // The shared player took it: the card is now the active one, seek bar and all.
    expect(screen.getByTestId("fountain-seek")).toBeInTheDocument();
  });

  it("a long description folds to a few lines and opens fully on More", () => {
    const long =
      "Paul Keating and DirectorHodl come on the show to talk about Hummingbird, the documentary they just released. " +
      "The film started life as a small video idea for Bitcoin Jungle and grew over a couple of years into a feature-length meditation on indigenous prophecy, the fiat system, and the strange gravitational pull of one small town in Costa Rica. " +
      "The philosophical spine of the film is the prophecy of the Eagle and the Condor, unpacked in some depth.";
    fountainItemMock.mockReturnValue({
      loading: false,
      item: {
        kind: "episode",
        id: "x",
        show: "Plebchain Radio",
        title: "160 – Of Eagles and Condors",
        description: long,
        image: null,
        audio: "https://cdn/x.mp3",
        url: "https://fountain.fm/episode/x",
      },
    });
    render(<LinkPreviewCard url="https://fountain.fm/episode/x" />);

    const desc = screen.getByTestId("fountain-description");
    expect(desc.className).toMatch(/line-clamp/);
    const more = screen.getByTestId("fountain-more");
    expect(more).toHaveTextContent(/More/);

    fireEvent.click(more);
    expect(screen.getByTestId("fountain-description").className).not.toMatch(/line-clamp/);
    expect(screen.getByTestId("fountain-description")).toHaveTextContent(/Eagle and the Condor/);
    expect(screen.getByTestId("fountain-more")).toHaveTextContent(/Less/);
  });

  it("a short description has nothing to unfold, so no More", () => {
    fountainItemMock.mockReturnValue({
      loading: false,
      item: {
        kind: "episode",
        id: "y",
        show: "Show",
        title: "Short one",
        description: "A quick chat.",
        image: null,
        audio: "https://cdn/y.mp3",
        url: "https://fountain.fm/episode/y",
      },
    });
    render(<LinkPreviewCard url="https://fountain.fm/episode/y" />);
    expect(screen.queryByTestId("fountain-more")).toBeNull();
  });

  it("a Fountain link whose page cannot be read is still a Listen card that leaves", () => {
    fountainItemMock.mockReturnValue({ loading: false, item: null });
    render(<LinkPreviewCard url="https://fountain.fm/episode/T0iRUdk8nBSfUEPLLcJ3" />);
    const card = screen.getByTestId("link-card-fountain");
    expect(card).toHaveTextContent(/Listen on Fountain/);
    expect(card.getAttribute("href")).toBe("https://fountain.fm/episode/T0iRUdk8nBSfUEPLLcJ3");
    expect(card.getAttribute("target")).toBe("_blank");
  });
});

// The plain-link card appears only when the page has something to show — a
// description, an image, or a title that isn't just the site's name. Otherwise
// the inline chip stands alone: no empty boxes.
const unfurlMock = vi.hoisted(() => vi.fn());
vi.mock("@/services/unfurl", () => ({ fetchUnfurl: unfurlMock }));

describe("the plain-link card", () => {
  beforeEach(() => {
    stubVisibleIntersectionObserver();
  });

  // A preview is a second fetch for something the chip already names.
  it("asks for nothing on a slow connection", async () => {
    Object.defineProperty(window.navigator, "connection", { value: { effectiveType: "3g" }, configurable: true });
    __resetConnectionSpeed();
    unfurlMock.mockResolvedValue({ title: "Liverpool F.C.", description: "club", image: null, siteName: "Wikipedia" });
    render(<LinkPreviewCard url="https://en.wikipedia.org/wiki/Liverpool_F.C." />);
    await new Promise((r) => setTimeout(r, 30));
    expect(unfurlMock).not.toHaveBeenCalled();
    expect(screen.queryByTestId("link-card")).toBeNull();
    Object.defineProperty(window.navigator, "connection", { value: undefined, configurable: true });
    __resetConnectionSpeed();
  });
  it("shows the page's own words when the proxy answers", async () => {
    unfurlMock.mockResolvedValue({
      title: "Liverpool F.C.",
      description: "Professional football club",
      image: "https://img/lfc.jpg",
      siteName: "Wikipedia",
    });
    render(<LinkPreviewCard url="https://en.wikipedia.org/wiki/Liverpool_F.C." />);
    expect(await screen.findByText("Liverpool F.C.")).toBeInTheDocument();
    expect(screen.getByText("Professional football club")).toBeInTheDocument();
  });

  it("draws no box when the page has nothing to say — the chip already names the link", async () => {
    unfurlMock.mockResolvedValue(null);
    render(<LinkPreviewCard url="https://eucup.com/news/final" />);
    await screen.findByTestId("link-card-pending");
    expect(screen.queryByTestId("link-card")).toBeNull();
  });

  it("draws no box when the only title is the site's own name", async () => {
    // nostrmag.com's article pages are a JS app: the HTML says only "NostrMag".
    unfurlMock.mockResolvedValue({
      kind: "page",
      title: "NostrMag",
      description: null,
      image: null,
      siteName: "nostrmag.com",
    });
    render(<LinkPreviewCard url="https://nostrmag.com/article/w37bitcoin02" />);
    await screen.findByTestId("link-card-pending");
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByTestId("link-card")).toBeNull();
  });

  it("drops the card's picture when the note already shows its own", async () => {
    unfurlMock.mockResolvedValue({
      kind: "page",
      title: "Story",
      description: "Words",
      image: "https://img.test/og.jpg",
      siteName: null,
    });
    render(<LinkPreviewCard url="https://news.test/story" showImage={false} />);
    const card = await screen.findByTestId("link-card");
    expect(card).toHaveTextContent("Story");
    expect(screen.queryByTestId("link-card-image")).toBeNull();
  });

  it("drops the words the note already says, keeping only the new lede", async () => {
    unfurlMock.mockResolvedValue({
      kind: "page",
      title: "Todos que apoiei venceram na América Latina, diz Trump",
      description: "Presidente dos EUA afirmou estar nove em nove",
      image: null,
      siteName: "O Antagonista",
    });
    render(
      <LinkPreviewCard
        url="https://oantagonista.com.br/x"
        context="“Todos que apoiei venceram” na América Latina, diz Trump"
      />,
    );
    const card = await screen.findByTestId("link-card");
    expect(card).toHaveTextContent("nove em nove");
    expect(card).not.toHaveTextContent("diz Trump");
  });

  it("draws nothing when the note already says it all and shows its own picture — the chip names the link", async () => {
    unfurlMock.mockResolvedValue({
      kind: "page",
      title: "Story headline here | Outlet",
      description: "Story headline here",
      image: "https://img.test/og.jpg",
      siteName: "Outlet",
    });
    render(<LinkPreviewCard url="https://news.test/story" showImage={false} context="Story headline here" />);
    await screen.findByTestId("link-card-echoed");
    expect(screen.queryByTestId("link-card")).toBeNull();
  });

  it("is only the picture and its source when the note already says it all", async () => {
    unfurlMock.mockResolvedValue({
      kind: "page",
      title: "Story headline here",
      description: null,
      image: "https://img.test/og.jpg",
      siteName: "Outlet",
    });
    render(<LinkPreviewCard url="https://news.test/story" context="Story headline here" />);
    const card = await screen.findByTestId("link-card-media");
    expect(card.querySelector("img")).toHaveAttribute("src", "https://img.test/og.jpg");
    expect(card).not.toHaveTextContent("Story headline here");
  });

  it("plays an extensionless video link inline", async () => {
    unfurlMock.mockResolvedValue({ kind: "video", title: null, description: null, image: null, siteName: null });
    render(<LinkPreviewCard url="https://cdn.test/v/abc" />);
    const box = await screen.findByTestId("link-video");
    expect(box.querySelector("video")).toHaveAttribute("src", expect.stringContaining("https://cdn.test/v/abc"));
    expect(screen.queryByTestId("link-card")).toBeNull();
  });

  it("gives GitHub links the ordinary card, which holds no bespoke fallback to jump to", async () => {
    unfurlMock.mockResolvedValue({
      kind: "page",
      title: "GitHub - nostr-protocol/nips",
      description: "Nostr Implementation Possibilities",
      image: "https://opengraph.githubassets.com/x/nostr-protocol/nips",
      siteName: "GitHub",
    });
    render(<LinkPreviewCard url="https://github.com/nostr-protocol/nips" />);
    expect(await screen.findByTestId("link-card")).toHaveTextContent("nostr-protocol/nips");
    expect(screen.queryByTestId("link-card-github")).toBeNull();
  });

  it("shows an extensionless image link as the picture, not a card", async () => {
    unfurlMock.mockResolvedValue({
      kind: "image",
      title: null,
      description: null,
      image: "https://m.stacker.news/19886",
      siteName: null,
    });
    render(<LinkPreviewCard url="https://m.stacker.news/19886" />);
    const box = await screen.findByTestId("link-image");
    expect(box.querySelector("img")).toHaveAttribute("src", "https://m.stacker.news/19886");
    expect(box.querySelector("img")).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(screen.queryByTestId("link-card")).toBeNull();
  });

  it("does not tell the image host which page the reader came from", async () => {
    unfurlMock.mockResolvedValue({ title: "t", description: null, image: "https://img.test/a.jpg", siteName: null });
    render(<LinkPreviewCard url="https://x.test/a" />);
    const image = await screen.findByTestId("link-card-image");
    // Whoever posted the link chose this host; it learns the reader's IP
    // either way, but not what they were reading.
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
  });
});

describe("LinkChip", () => {
  it("renders a script url as no link at all", () => {
    render(<LinkChip url="javascript:alert(1)//https://example.com" />);
    expect(screen.getByTestId("link-chip").getAttribute("href")).toBeNull();
  });
});
