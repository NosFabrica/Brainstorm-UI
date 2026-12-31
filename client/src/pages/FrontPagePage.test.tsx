import { tabBarAside } from "@/lib/bottomChrome";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAPER_CSP } from "@/lib/frontPage/validate";
import { FRAME_CSP, PAPER_GROUND, type PaperFaces } from "@/lib/frontPage/skin";
import { nip19 } from "nostr-tools";
import { cleanup, act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithProviders } from "@/test/utils";
import { readTask } from "@/lib/scheduledTasks";
import { resetPrintJob } from "@/services/printJob";
import { chooseHouse } from "@/lib/houseChoice";
import FrontPagePage from "./FrontPagePage";

// observer-service's fallback writer, on or off for this deployment (VITE_FEATURE_OBSERVER_FALLBACK).
const flags = vi.hoisted(() => ({ observerFallback: false }));
vi.mock("@/config/featureFlags", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/featureFlags")>();
  const FEATURES = Object.defineProperty({ ...actual.FEATURES }, "observerFallback", {
    get: () => flags.observerFallback,
  });
  return { ...actual, FEATURES };
});

const state = vi.hoisted(() => ({
  keys: { status: "ready", keys: [{ key: "sk-or-v1-x", url: "https://openrouter.ai/api/v1" }] } as Record<
    string,
    unknown
  >,
  hasMywot: true,
  isSearchObserver: true,
  models: [] as string[],
  modelsFor: null as null | ((url: string) => Promise<string[]>),
  user: { pubkey: "a".repeat(64), npub: "npub1lira", displayName: "Lira" },
  print: vi.fn(),
  site: { event: null, index: { v: 1, title: "", editions: [] }, servers: [], relays: [] } as Record<string, unknown>,
  publish: vi.fn(),
  fetchBlob: vi.fn(),
  schedule: { status: "none" } as Record<string, unknown>,
  scoring: "calculating" as "idle" | "calculating" | "publishing" | "ready" | "failed",
  scoringLoading: false,
  /** What the reader's kind 10040 says of Brainstorm; undefined until the relays answered. */
  trustProvider: "brainstorm" as "brainstorm" | "none" | "other" | undefined,
  /** When the search relay was last asked whether it ranks through the reader. */
  observerCheckedAt: 1,
  siteLoad: null as null | (() => Promise<unknown>),
  /** Later answers of the same hook (the reader's full server list arriving), each once the one before is shown. */
  siteLater: [] as Promise<unknown>[],
  updateSchedule: vi.fn(),
  runnerSite: null as null | Record<string, unknown>,
  runnerSiteFor: vi.fn(),
  /** The runner this device remembers each reader's schedule naming (lib/eventCache). */
  rememberedRunner: {} as Record<string, string | null>,
  /** A Routstr node's priced list, when a test is about one; the page then shows sats per model. */
  routstrModels: null as null | Record<string, unknown>[],
  /** How many sats estimates the model picker worked out (lib/routstr's estimateSats). */
  estimates: 0,
  /** Whether this reader has been through, or left, the first-run questions (lib/frontPage/firstRunSeen). */
  firstRunSeen: true,
  markFirstRunSeen: vi.fn(),
  /** The reader's Brainstorm Assistant's key (`useHasMywot`). */
  assistant: "t",
  /** What the place search answers (services/observerPlace), and what it was asked. */
  searchPlaces: vi.fn(),
  /** Who `activeAccount()` names: the schedule's edits sign as them. None unless a test says. */
  signedIn: undefined as { pubkey: string } | undefined,
  /** The paper's fonts (lib/frontPage/skin): in already, unless a test holds them back. */
  fonts: '@font-face{font-family:"Test Serif"}' as string | undefined,
  fontsLoad: null as null | Promise<string>,
  /** Who the paper quotes (services/paperFaces): found already, nobody, unless a test says. */
  faces: { authors: {}, people: {} } as PaperFaces | undefined,
  facesLoad: null as null | Promise<PaperFaces>,
  /** The faces found by the time a paper stops waiting for them. */
  facesSoFar: undefined as PaperFaces | undefined,
  /** The chat, for whoever has it. */
  chat: null as null | { open: () => void },
  /** Whether Brainstorm AI prints here (hooks/useHouseModel): not offered, unless a test says. */
  /** What of the plan's AI is used (hooks/useAiUsage); nothing known, unless a test says. */
  usage: null as unknown,
  house: { status: "off" } as { status: "off" } | { status: "checking" } | { status: "ready"; model: string },
}));

vi.mock("@/lib/frontPage/skin", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  paperFontsNow: () => state.fonts,
  loadPaperFonts: () => state.fontsLoad ?? Promise.resolve(state.fonts ?? ""),
}));

vi.mock("@/services/paperFaces", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // A paper waits this long for its faces; the tests do not.
  PAPER_FACES_WAIT_MS: 40,
  paperFacesNow: () => state.faces,
  paperFacesSoFar: () => state.facesSoFar,
  loadPaperFaces: () => state.facesLoad ?? Promise.resolve(state.faces ?? { authors: {}, people: {} }),
}));

vi.mock("@/lib/eventCache", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  rememberedObserverRunner: (reader: string) => state.rememberedRunner[reader] ?? null,
  rememberObserverRunner: (reader: string, runner: string | null) => {
    state.rememberedRunner[reader] = runner;
  },
}));

vi.mock("@/components/AppHeader", () => ({
  // The header itself is another test's: here, only what the page asks of it.
  AppHeader: ({ cornerDock, page }: { cornerDock?: boolean; page?: React.ReactNode }) => (
    <header>
      {page}
      {cornerDock && <div data-testid="header-corner-dock" />}
    </header>
  ),
}));
vi.mock("@/hooks/useAssistant", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAssistant: () => state.chat,
}));
vi.mock("@/components/Footer", () => ({ Footer: () => null }));
vi.mock("@/accounts/login-flow", () => ({ logout: vi.fn() }));
vi.mock("@/lib/routstr", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/routstr")>();
  return {
    ...actual,
    estimateSats: (...args: Parameters<typeof actual.estimateSats>) => {
      state.estimates++;
      return actual.estimateSats(...args);
    },
  };
});
vi.mock("@/accounts/signing", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  activeAccount: () => state.signedIn,
}));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => state.user,
}));
vi.mock("@/hooks/useAgentKeys", () => ({ useAgentKeys: () => ({ reveal: vi.fn(), ...state.keys }) }));
vi.mock("@/hooks/useAiUsage", () => ({ useAiUsage: () => ({ usage: state.usage }) }));
vi.mock("@/hooks/useHouseModel", () => ({ useHouseModel: () => state.house }));
// The morning schedule card has its own tests (lib/scheduledTasks, services/observerSchedule).
vi.mock("@/hooks/useObserverSchedule", () => ({
  useObserverSchedule: () => ({ reveal: vi.fn(), refresh: vi.fn(), checkedAt: null, runners: [], ...state.schedule }),
}));
// A setting picked in the print view goes to the schedule; no relay is reached here.
vi.mock("@/services/observerSchedule", () => ({
  updateObserverSchedule: (...args: unknown[]) => state.updateSchedule(...args),
}));
vi.mock("@/hooks/useScoringStatus", () => ({
  useScoringStatus: () => ({ status: state.scoring, isLoading: state.scoringLoading }),
}));
vi.mock("@/hooks/useTrustProviderStatus", () => ({
  useTrustProviderStatus: () => ({ data: state.trustProvider, missingSignals: [] }),
}));
vi.mock("@/hooks/useHasMywot", () => ({
  useHasMywot: () => ({ hasMywot: state.hasMywot, taPubkey: state.assistant, known: true, isLoading: false }),
}));
vi.mock("@/hooks/useCanSearchMywot", () => ({
  useCanSearchMywot: () => ({
    hasMywot: state.hasMywot,
    isSearchObserver: state.isSearchObserver,
    canUseMywot: state.hasMywot && state.isSearchObserver,
    observerCheckedAt: state.observerCheckedAt,
  }),
}));
vi.mock("@/services/frontPage", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchModels: (key: { url: string }) => (state.modelsFor ? state.modelsFor(key.url) : Promise.resolve(state.models)),
  // The page asks for the list with its prices; these endpoints aren't Routstr nodes.
  fetchModelList: async (key: { url: string }) => ({
    ids: await (state.modelsFor ? state.modelsFor(key.url) : Promise.resolve(state.models)),
    routstr: state.routstrModels,
  }),
  printFrontPage: (...args: unknown[]) => state.print(...args),
}));

// The site as `useObserverSite` hands it over (its own tests: hooks/useObserverSite):
// unknown until the staged read answers, and unknown still when it fails.
vi.mock("@/hooks/useObserverSite", async () => {
  const { useEffect, useState } = await import("react");
  return {
    useObserverSite: () => {
      const [view, setView] = useState<unknown>(null);
      useEffect(() => {
        let live = true;
        const show = (loaded: unknown) => {
          const site = loaded as {
            event: unknown;
            index: { editions: unknown[] };
            servers: string[];
            settled?: boolean;
          };
          if (live) {
            setView({
              editions: site.index.editions,
              servers: site.servers,
              exists: !!site.event,
              settled: site.settled ?? true,
            });
          }
        };
        const later = state.siteLater;
        later
          .reduce(
            (shown, next) => shown.then(() => next.then(show)),
            (state.siteLoad ? state.siteLoad() : Promise.resolve(state.site)).then(show),
          )
          .catch(() => undefined);
        return () => {
          live = false;
        };
      }, []);
      return view;
    },
  };
});

// The runner's site as `useRunnerSite` hands it over (its own tests: hooks/useRunnerSite).
vi.mock("@/hooks/useRunnerSite", () => ({
  useRunnerSite: (runner: string | null, reader: string | null) => {
    if (!runner) return null;
    state.runnerSiteFor(runner, reader);
    const site = (state.runnerSite ?? { event: null, index: { editions: [] }, servers: [] }) as {
      event: unknown;
      index: { editions: unknown[] };
      servers: string[];
    };
    // A new object on every render, as a store update makes one: same servers, new list.
    return {
      status: "ready",
      view: { editions: site.index.editions, servers: [...site.servers], exists: !!site.event, settled: true },
    };
  },
}));

// The Assistant's own keys have their tests with the Morning paper screen (yourPaper/Morning); here it has none to check yet.
vi.mock("@/hooks/useAssistantAgentKeys", () => ({
  useAssistantAgentKeys: () => ({ reveal: () => {}, reload: () => {}, wrote: () => {}, status: "loading" }),
}));

// Most tests are of a reader past the first-run questions; the ones about the questions say otherwise.
vi.mock("@/lib/frontPage/firstRunSeen", () => ({
  firstRunSeen: () => state.firstRunSeen,
  markFirstRunSeen: (pubkey: string) => {
    state.markFirstRunSeen(pubkey);
    state.firstRunSeen = true;
  },
}));

vi.mock("@/services/observerPlace", () => ({
  searchPlaces: (...args: unknown[]) => state.searchPlaces(...args),
}));

// The relay isn't asked about a team or a topic in these tests: the check is its own seam.
// The Teams field's suggestions read the Sports Teams list from a relay: not this page's business.
vi.mock("@/hooks/useTeamSuggestions", () => ({ useTeamSuggestions: () => undefined, useTeamListed: () => undefined }));
const NO_OUTLETS = vi.hoisted(() => ({ listed: [], suggest: undefined }));
vi.mock("@/hooks/useOutletSuggestions", () => ({ useOutletSuggestions: () => NO_OUTLETS }));
vi.mock("@/services/interestCheck", () => ({
  checkReaderInterest: async () => ({ state: "unknown" }),
}));

vi.mock("@/services/observerSite", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  publishToObserver: (...args: unknown[]) => state.publish(...args),
  fetchBlob: (...args: unknown[]) => state.fetchBlob(...args),
}));

const hash = (c: string) => c.repeat(64);
const nowSec = () => Math.floor(Date.now() / 1000);
/** An edition on the site printed just now: today on any clock, whatever the hour the suite runs at. */
const todayEntry = (c: string, extra: Record<string, unknown> = {}) => {
  const day = new Date().toISOString().slice(0, 10);
  return { day, path: `/${day}.html`, sha256: hash(c), printedAt: nowSec(), ...extra };
};
const siteWith = (editions: Record<string, unknown>[], servers = ["https://files.example"]) => ({
  event: { kind: 35128 },
  index: { v: 1, title: "Lira's Observer", editions },
  servers,
  relays: [],
});

const printed = {
  status: "printed",
  html: "<!doctype html><html><body><h1>The Nostr Observer</h1></body></html>",
  corpus: { code: "4F2A9C", desks: { notes: [{}, {}] } },
  changes: [{ kind: "unwrapped", detail: "https://evil.example/x" }],
  quotes: 3,
  usage: { promptTokens: 1000, completionTokens: 500 },
  rounds: 1,
};

/** A setting's row in the "Your paper" panel, by its title. */
const settingRow = async (title: string) =>
  within(await screen.findByTestId("front-page-panel")).findByRole("button", { name: new RegExp(`^${title}`) });
/** Opens a setting's screen from its row. */
const openSetting = async (title: string) => {
  const row = await settingRow(title);
  await waitFor(() => expect(row).not.toBeDisabled());
  fireEvent.click(row);
  return within(screen.getByTestId("front-page-panel"));
};
/** Who writes it, with the model and the writing effort in view. */
const openWriterOptions = async () => {
  const at = await openSetting("Who writes it");
  if (!at.queryByRole("group", { name: "Writing effort" }))
    fireEvent.click(at.getByRole("button", { name: "More options" }));
  return at;
};
/** The bar's list of papers, opened. */
const openPapers = async () => {
  fireEvent.click(await screen.findByTestId("front-page-date"));
  return within(await screen.findByTestId("front-page-newsstand"));
};
const pickPaper = async (day: string) => fireEvent.click((await openPapers()).getByTestId(`front-page-paper-${day}`));
/** Something in the bar's "…" menu, pressed. */
const pickMore = async (item: "copy-link" | "download" | "info") => {
  fireEvent.keyDown(await screen.findByTestId("front-page-more"), { key: "Enter" });
  fireEvent.click(await screen.findByTestId(`front-page-${item}`));
};
const openAbout = async () => {
  await pickMore("info");
  return screen.findByTestId("front-page-info-panel");
};
/** What the bar's one action opens. */
const openAction = async () => {
  fireEvent.click(await screen.findByTestId("front-page-action"));
  return screen.findByTestId("front-page-action-details");
};
const press = (at: ReturnType<typeof within>, name: string | RegExp) =>
  fireEvent.click(at.getByRole("button", { name }));
const SETTINGS = ["Morning paper", "Who writes it", "What's in it", "Name and look", "Who can read it"];
const settingTitles = (panel: HTMLElement) =>
  within(within(panel).getByRole("list", { name: "Settings" }))
    .getAllByRole("button")
    .map((b) => SETTINGS.find((t) => b.textContent?.startsWith(t)));

describe("FrontPagePage", () => {
  beforeEach(() => {
    state.house = { status: "off" };
    resetPrintJob();
    window.history.replaceState(null, "", "/front-page");
    sessionStorage.clear();
    localStorage.clear();
    state.keys = { status: "ready", keys: [{ key: "sk-or-v1-x", url: "https://openrouter.ai/api/v1" }] };
    state.hasMywot = true;
    state.isSearchObserver = true;
    state.scoring = "calculating";
    state.models = ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4.5"];
    state.modelsFor = null;
    state.user = { pubkey: "a".repeat(64), npub: "npub1lira", displayName: "Lira" };
    state.print.mockReset();
    state.site = { event: null, index: { v: 1, title: "", editions: [] }, servers: [], relays: [] };
    state.publish.mockReset().mockResolvedValue({
      url: "https://x.nsite.lol",
      naddr: "naddr1x",
      editions: [],
      servers: ["https://files.example"],
    });
    state.fetchBlob.mockReset().mockResolvedValue(null);
    state.schedule = { status: "none" };
    state.scoringLoading = false;
    state.trustProvider = "brainstorm";
    state.observerCheckedAt = 1;
    state.siteLoad = null;
    state.siteLater = [];
    state.updateSchedule.mockReset().mockResolvedValue({ success: true });
    state.runnerSite = null;
    state.runnerSiteFor.mockReset();
    state.fonts = '@font-face{font-family:"Test Serif"}';
    state.fontsLoad = null;
    state.faces = { authors: {}, people: {} };
    state.facesLoad = null;
    state.facesSoFar = undefined;
    document.documentElement.classList.remove("dark");
  });

  it("when the provider lists no models, asks for one to be named before Print is offered", async () => {
    state.models = [];
    renderWithProviders(<FrontPagePage />);
    await waitFor(async () => expect(await settingRow("Who writes it")).toHaveTextContent("Choose a model to print"));
    expect(screen.getByTestId("front-page-print")).toBeDisabled();
    const writer = await openSetting("Who writes it");
    // The one thing missing is in the open, not behind More options.
    expect(writer.getByTestId("front-page-model-hint")).toHaveTextContent("Name a model to print");
    fireEvent.change(writer.getByTestId("front-page-model-input"), { target: { value: "llama3.3" } });
    expect(writer.queryByTestId("front-page-model-hint")).toBeNull();
    // Still there to finish typing in.
    expect(writer.getByTestId("front-page-model-input")).toHaveValue("llama3.3");
    press(writer, "Save");
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    expect(await settingRow("Who writes it")).toHaveTextContent("Your own AI: llama3.3");
  });

  it("names a model the reader's own provider has as the example of what to type", async () => {
    state.models = [];
    state.keys = { status: "ready", keys: [{ key: "sk-ant-x", url: "https://api.anthropic.com/v1" }] };
    renderWithProviders(<FrontPagePage />);
    const hint = await (await openSetting("Who writes it")).findByTestId("front-page-model-hint");
    expect(hint).toHaveTextContent("Name a model to print, e.g. claude-opus-5-5");
    expect(hint).not.toHaveTextContent("llama");
  });

  it("where no model of the provider's is known, says whose names to use, and keeps the local example for a local one", async () => {
    state.models = [];
    state.keys = { status: "ready", keys: [{ key: "sk-x", url: "https://api.openai.com/v1" }] };
    const view = renderWithProviders(<FrontPagePage />);
    const hint = await (await openSetting("Who writes it")).findByTestId("front-page-model-hint");
    expect(hint).toHaveTextContent("Name a model to print, as OpenAI names it");
    expect(hint).not.toHaveTextContent("llama");
    state.keys = { status: "ready", keys: [{ key: "", url: "http://localhost:11434/v1" }] };
    view.rerender(<FrontPagePage />);
    await waitFor(() =>
      expect(screen.getByTestId("front-page-model-hint")).toHaveTextContent("Name a model to print, e.g. llama3.3"),
    );
  });

  describe("before the first paper", () => {
    const row = (which: "key" | "wot") => screen.getByTestId(`front-page-setup-${which}`);

    it("with neither, lists both steps to do, each with its action, and offers no Print", async () => {
      state.keys = { status: "none" };
      state.hasMywot = false;
      state.isSearchObserver = false;
      renderWithProviders(<FrontPagePage />);
      const card = screen.getByTestId("front-page-setup");
      // Once the site says there are no papers yet.
      await waitFor(() => expect(card).toHaveTextContent("Before your first paper"));
      expect(row("key")).toHaveAttribute("data-state", "todo");
      expect(row("key")).toHaveTextContent("AI key: To do");
      expect(screen.getByTestId("front-page-connect").getAttribute("href")).toBe("/settings?tab=assistants&view=ai");
      expect(screen.getByRole("link", { name: "Connect an AI key" })).toBeInTheDocument();
      expect(row("wot")).toHaveAttribute("data-state", "todo");
      expect(row("wot")).toHaveTextContent("Web of trust: To do");
      expect(screen.getByRole("link", { name: "Set up your web of trust" }).getAttribute("href")).toBe("/setup");
      expect(screen.queryByTestId("front-page-print")).toBeNull();
    });

    it("doesn't call it the first paper when the reader already has some", async () => {
      state.hasMywot = false;
      state.isSearchObserver = false;
      // An older paper: none today, so it is the page, and the checklist is where Print is.
      const day = "2026-01-05";
      state.site = {
        event: { tags: [] },
        index: { v: 1, title: "", editions: [{ day, path: `/${day}.html`, sha256: "b".repeat(64) }] },
        servers: ["https://files.example"],
        relays: [],
      };
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-past-view");
      const panel = screen.getByTestId("front-page-panel");
      expect(within(panel).getByTestId("front-page-setup")).toHaveTextContent("To print your paper");
      expect(within(panel).getByTestId("front-page-setup")).not.toHaveTextContent("Before your first paper");
      expect(within(panel).queryByTestId("front-page-print")).toBeNull();
    });

    it("shows the whole paper this device kept, where the site holds the copy without the reader's private sections", async () => {
      const entry = todayEntry("b");
      state.site = siteWith([entry]);
      state.fetchBlob.mockResolvedValue(printed.html);
      const whole = { ...printed, html: printed.html.replace("</body>", "<p>Benfica drew at home.</p></body>") };
      localStorage.setItem(
        `frontPage:whole:${"a".repeat(64)}`,
        JSON.stringify([{ ...whole, printedAt: entry.printedAt * 1000, published: true }]),
      );
      renderWithProviders(<FrontPagePage />);
      const frame = await screen.findByTestId("front-page-frame");
      expect(frame.getAttribute("srcdoc")).toContain("Benfica drew at home.");
    });

    it("with today's paper on the site, shows it, with what setup needs leading the open panel", async () => {
      state.hasMywot = false;
      state.isSearchObserver = false;
      state.site = siteWith([todayEntry("b")]);
      state.fetchBlob.mockResolvedValue(printed.html);
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-frame")).toBeInTheDocument();
      // Setup unfinished: the panel is open over today's paper too, and the checklist leads it.
      const panel = screen.getByTestId("front-page-panel");
      const setup = within(panel).getByTestId("front-page-setup");
      expect(setup).toHaveTextContent("To print your paper");
      // The settings are all there under it.
      expect(settingTitles(panel)).toEqual(SETTINGS);
      const list = within(panel).getByRole("list", { name: "Settings" });
      expect(setup.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(panel).queryByTestId("front-page-print")).toBeNull();
    });

    it("with the key only, says which provider and still asks for the web of trust", () => {
      state.hasMywot = false;
      state.isSearchObserver = false;
      renderWithProviders(<FrontPagePage />);
      expect(row("key")).toHaveAttribute("data-state", "done");
      expect(row("key")).toHaveTextContent("AI key: Done");
      // The done row stays a link, to change the key.
      const change = screen.getByRole("link", { name: "AI key: using OpenRouter. Change" });
      expect(change).toHaveTextContent("Using OpenRouter");
      expect(change.getAttribute("href")).toBe("/settings?tab=assistants&view=ai");
      expect(screen.queryByTestId("front-page-connect")).toBeNull();
      expect(row("wot")).toHaveAttribute("data-state", "todo");
      expect(screen.getByTestId("front-page-setup-wot-action").getAttribute("href")).toBe("/setup");
      expect(screen.queryByTestId("front-page-print")).toBeNull();
    });

    it("with the web of trust only, asks for a key and keeps the web of trust a link", () => {
      state.keys = { status: "none" };
      renderWithProviders(<FrontPagePage />);
      expect(row("key")).toHaveAttribute("data-state", "todo");
      expect(screen.getByTestId("front-page-connect")).toBeInTheDocument();
      expect(row("wot")).toHaveAttribute("data-state", "done");
      expect(row("wot")).toHaveTextContent("Web of trust: Done");
      expect(screen.getByRole("link", { name: "Web of trust: ready. Change" }).getAttribute("href")).toBe("/setup");
      expect(screen.queryByTestId("front-page-print")).toBeNull();
    });

    it("with both, shows no checklist and offers Print", async () => {
      renderWithProviders(<FrontPagePage />);
      expect(screen.queryByTestId("front-page-setup")).toBeNull();
      expect(await screen.findByTestId("front-page-print")).toBeInTheDocument();
    });

    it("while the rankings are still arriving, shows the web of trust in progress, not done, and no Print", () => {
      state.isSearchObserver = false;
      renderWithProviders(<FrontPagePage />);
      expect(row("key")).toHaveAttribute("data-state", "done");
      expect(row("wot")).toHaveAttribute("data-state", "pending");
      expect(row("wot")).toHaveTextContent("Web of trust: In progress");
      expect(row("wot")).toHaveAttribute("data-reason", "calculating");
      expect(row("wot")).toHaveTextContent("Calculating…");
      expect(within(row("wot")).getByRole("status")).toHaveTextContent(
        "Your rankings are being prepared. This takes a few minutes.",
      );
      expect(screen.queryByTestId("front-page-setup-wot-action")).toBeNull();
      expect(screen.queryByTestId("front-page-setup-wot-change")).toBeNull();
      expect(screen.queryByTestId("front-page-print")).toBeNull();
    });

    it("says what the rankings are waiting for: publishing, or search catching up", () => {
      state.isSearchObserver = false;
      state.scoring = "publishing";
      const { unmount } = renderWithProviders(<FrontPagePage />);
      expect(row("wot")).toHaveAttribute("data-state", "pending");
      expect(row("wot")).toHaveTextContent("Publishing…");
      unmount();
      state.scoring = "ready";
      renderWithProviders(<FrontPagePage />);
      expect(row("wot")).toHaveAttribute("data-reason", "indexing");
      expect(row("wot")).toHaveTextContent("Almost ready");
      expect(within(row("wot")).getByRole("status")).toHaveTextContent("Search picks them up in a few minutes.");
    });

    it("asks for a calculation that never ran instead of waiting for it forever", () => {
      state.isSearchObserver = false;
      state.scoring = "idle";
      renderWithProviders(<FrontPagePage />);
      expect(row("wot")).toHaveAttribute("data-state", "todo");
      expect(row("wot")).toHaveAttribute("data-reason", "uncalculated");
      expect(row("wot")).toHaveTextContent("Your rankings haven't been calculated yet.");
      const calculate = screen.getByRole("link", { name: "Calculate your web of trust" });
      expect(calculate.getAttribute("href")).toBe("/dashboard");
      expect(screen.queryByTestId("front-page-setup-wot-status")).toBeNull();
    });

    it("offers a retry for a calculation that failed", () => {
      state.isSearchObserver = false;
      state.scoring = "failed";
      renderWithProviders(<FrontPagePage />);
      expect(row("wot")).toHaveAttribute("data-state", "todo");
      expect(row("wot")).toHaveTextContent("The last calculation didn't finish.");
      expect(screen.getByRole("link", { name: "Retry your web of trust calculation" }).getAttribute("href")).toBe(
        "/dashboard",
      );
    });

    it("with the key locked, keeps Unlock on the key row beside the rest of setup", () => {
      const reveal = vi.fn();
      state.keys = { status: "locked", reveal };
      state.hasMywot = false;
      state.isSearchObserver = false;
      renderWithProviders(<FrontPagePage />);
      expect(row("key")).toHaveAttribute("data-state", "locked");
      expect(row("key")).toHaveTextContent("AI key: To do");
      const unlock = screen.getByRole("button", { name: "Unlock your AI key" });
      expect(unlock).toHaveAttribute("data-testid", "front-page-unlock");
      fireEvent.click(unlock);
      expect(reveal).toHaveBeenCalledTimes(1);
      expect(row("wot")).toHaveAttribute("data-state", "todo");
      expect(screen.queryByTestId("front-page-print")).toBeNull();
    });

    it("calls it neither paper while the site is unknown, nor when it couldn't be read (audit, 2026-11-12)", async () => {
      state.keys = { status: "none" };
      state.siteLoad = () => new Promise(() => {});
      const { unmount } = renderWithProviders(<FrontPagePage />);
      expect(screen.getByTestId("front-page-setup")).toHaveTextContent("To print your paper");
      expect(screen.getByTestId("front-page-setup")).not.toHaveTextContent("Before your first paper");
      expect(screen.queryByTestId("front-page-empty")).toBeNull();
      unmount();
      state.siteLoad = () => Promise.reject(new Error("no relay answered"));
      renderWithProviders(<FrontPagePage />);
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.getByTestId("front-page-setup")).not.toHaveTextContent("Before your first paper");
      expect(screen.queryByTestId("front-page-empty")).toBeNull();
    });

    it("waits for the scoring status before offering a calculation (audit, 2026-11-12)", () => {
      state.isSearchObserver = false;
      state.scoring = "idle";
      state.scoringLoading = true;
      renderWithProviders(<FrontPagePage />);
      // Not known yet whether anything is missing: the panel waits to be asked, and says so.
      fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
      expect(within(screen.getByTestId("front-page-panel")).getByTestId("front-page-checking")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-setup-wot-calculate")).toBeNull();
    });

    it("with scores published but no 10040 naming Brainstorm, leads to activation (audit, 2026-11-12)", () => {
      state.isSearchObserver = false;
      state.scoring = "ready";
      for (const declared of ["none", "other"] as const) {
        state.trustProvider = declared;
        const { unmount } = renderWithProviders(<FrontPagePage />);
        expect(row("wot")).toHaveAttribute("data-state", "todo");
        expect(row("wot")).toHaveAttribute("data-reason", "activate");
        expect(row("wot")).not.toHaveTextContent("Almost ready");
        const activate = screen.getByRole("link", { name: "Activate Brainstorm for your web of trust" });
        expect(activate.getAttribute("href")).toBe("/setup/activate");
        expect(activate).toHaveTextContent("Activate");
        unmount();
      }
      // Named, or not known yet: still waiting for search.
      for (const declared of ["brainstorm", undefined] as const) {
        state.trustProvider = declared;
        const { unmount } = renderWithProviders(<FrontPagePage />);
        expect(row("wot")).toHaveAttribute("data-reason", "indexing");
        unmount();
      }
    });

    it("a signer that failed to read the key offers Retry, not Connect (audit, 2026-11-12)", () => {
      const reveal = vi.fn();
      state.keys = { status: "failed", error: "Your signer didn't answer.", reveal };
      renderWithProviders(<FrontPagePage />);
      expect(row("key")).toHaveAttribute("data-state", "failed");
      expect(screen.queryByTestId("front-page-connect")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Retry reading your AI key" }));
      expect(reveal).toHaveBeenCalledTimes(1);
    });

    it("clears a turned-away print's in-progress row once search is asked again (audit, 2026-11-12)", async () => {
      state.print.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
      const { rerender } = renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(row("wot")).toHaveAttribute("data-state", "pending"));
      // The search relay answers again, and says it ranks through them.
      state.observerCheckedAt = Date.now() + 1000;
      rerender(<FrontPagePage />);
      await waitFor(() => expect(screen.queryByTestId("front-page-setup")).toBeNull());
    });

    it("a turned-away print says so, and still says so once the ranking is ready, until the reader acts (audit, 2026-11-20)", async () => {
      state.print.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
      const { rerender } = renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      const notice = await screen.findByTestId("front-page-turned-away");
      expect(notice).toHaveTextContent(/isn't ranking through you yet/);
      state.observerCheckedAt = Date.now() + 1000;
      rerender(<FrontPagePage />);
      await waitFor(() => expect(screen.queryByTestId("front-page-setup")).toBeNull());
      expect(screen.getByTestId("front-page-turned-away")).toHaveTextContent(/now ranks through your web of trust/);
      fireEvent.click(screen.getByTestId("front-page-turned-away-dismiss"));
      await waitFor(() => expect(screen.queryByTestId("front-page-turned-away")).toBeNull());
    });

    it("over today's paper, a turned-away Print again says so in the bar, with why behind it, and the setup in the panel", async () => {
      state.site = siteWith([todayEntry("b")]);
      state.fetchBlob.mockResolvedValue(printed.html);
      state.print.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-frame");
      fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
      const panel = screen.getByTestId("front-page-panel");
      await waitFor(() => expect(within(panel).getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(within(panel).getByTestId("front-page-print"));
      await waitFor(() => expect(screen.getByTestId("front-page-action")).toHaveTextContent("Not printed"));
      expect(within(await openAction()).getByTestId("front-page-turned-away")).toHaveTextContent(
        "today's paper didn't print",
      );
      // Said once, where the rest of the reader's paper is.
      expect(screen.getAllByTestId("front-page-setup")).toHaveLength(1);
      expect(within(panel).getByTestId("front-page-setup")).toBeInTheDocument();
    });

    it("a print the relay turns away marks the web of trust in progress", async () => {
      state.print.mockResolvedValue({ status: "not-ready", reason: "projection-pending" });
      renderWithProviders(<FrontPagePage />);
      expect(screen.queryByTestId("front-page-setup")).toBeNull();
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(row("wot")).toHaveAttribute("data-state", "pending"));
      expect(row("key")).toHaveAttribute("data-state", "done");
    });
  });

  it("picks the best listed model, prints, and shows the paper sandboxed with what was removed", async () => {
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));

    const frame = await screen.findByTestId("front-page-frame");
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    // Nothing in a paper runs. With the page let in to see how far it is read, this is the line that holds.
    expect(frame.getAttribute("sandbox")).not.toContain("allow-scripts");
    expect(frame.getAttribute("srcdoc")).toContain("The Nostr Observer");
    expect(state.print.mock.calls[0][0]).toMatchObject({
      model: "anthropic/claude-sonnet-4.5",
      observer: "a".repeat(64),
      readerName: "Lira",
    });
    // Today's paper takes the page: a toolbar with the day and its actions, no line of counts
    // (they are not what the reader came for).
    expect(screen.getByTestId("front-page-today")).toContainElement(frame);
    expect(screen.queryByTestId("front-page-no-paper")).toBeNull();
    expect(screen.queryByTestId("front-page-hero")).toBeNull();
    expect(screen.queryByTestId("front-page-facts")).toBeNull();
    // The counts, edition number, model and what the check removed sit in the "…" menu, in "About this edition".
    expect(screen.queryByText("No. 4F2A9C")).toBeNull();
    const info = await openAbout();
    expect(info.textContent).toContain("Posts read2");
    expect(info.textContent).toContain("Quotes checked3");
    expect(info.textContent).toContain("Written byOpenRouter");
    expect(info.textContent).toContain("No. 4F2A9C");
    expect(info.textContent).toContain("anthropic/claude-sonnet-4.5");
    expect(screen.getByTestId("front-page-changes").textContent).toContain("evil.example");
    // Kept for this tab only.
    expect(sessionStorage.getItem(`frontPage:last:${"a".repeat(64)}`)).toContain("4F2A9C");
  });

  it("names two papers of one day apart: an evening print is already tomorrow's file", async () => {
    // Noon where the reader is; today's paper is an hour old, this morning's six.
    const noon = Date.parse(`${new Date().toISOString().slice(0, 10)}T12:00:00Z`);
    vi.useFakeTimers({ now: noon, toFake: ["Date"] });
    try {
      const file = (day: string, c: string, at: number) => ({
        day,
        path: `/${day}.html`,
        sha256: hash(c),
        printedAt: at / 1000,
      });
      const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
      const doc = {
        public: [],
        private: [
          ["task", "observer"],
          ["cron", "0 6 * * *", "UTC"],
        ],
      };
      state.schedule = { status: "ready", doc, schedule: readTask(doc), eventId: "e1", createdAt: 1 };
      state.site = siteWith([
        file(day(noon), "b", noon - 3_600_000),
        file(day(noon - 86_400_000), "c", noon - 6 * 3_600_000),
      ]);
      state.fetchBlob.mockResolvedValue(printed.html);
      renderWithProviders(<FrontPagePage />);
      const papers = (await openPapers()).getAllByRole("button");
      expect(papers[0]).toHaveTextContent(/^Today · /);
      expect(papers[1]).toHaveTextContent(/^Today, 6:00\sAM · /);
    } finally {
      vi.useRealTimers();
    }
  });

  describe("the paper's look", () => {
    const shown = async () => {
      state.site = siteWith([todayEntry("b", { posts: 12 })]);
      state.fetchBlob.mockResolvedValue(printed.html);
      renderWithProviders(<FrontPagePage />);
    };
    const srcdoc = () => screen.getByTestId("front-page-frame").getAttribute("srcdoc") ?? "";

    it("dresses the paper in Brainstorm's look and the app's theme, and again when the theme changes", async () => {
      await shown();
      const frame = await screen.findByTestId("front-page-frame");
      expect(srcdoc()).toContain("data-brainstorm-look");
      expect(srcdoc()).toContain('font-family:"Test Serif"');
      expect(srcdoc()).toContain('data-theme="light"');
      // The margin around the frame is the paper's own ground, so the page has no seam.
      expect(frame.parentElement).toHaveStyle({ backgroundColor: PAPER_GROUND.light });

      act(() => document.documentElement.classList.add("dark"));
      await waitFor(() => expect(srcdoc()).toContain('data-theme="dark"'));
      expect(screen.getByTestId("front-page-frame").parentElement).toHaveStyle({ backgroundColor: PAPER_GROUND.dark });
    });

    it("holds the paper until its fonts are in, so it is not drawn twice", async () => {
      let arrive!: (fonts: string) => void;
      state.fonts = undefined;
      state.fontsLoad = new Promise((resolve) => (arrive = resolve));
      await shown();
      await waitFor(() => expect(state.fetchBlob).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.queryByTestId("front-page-frame")).toBeNull();
      expect(screen.getByTestId("front-page-frame-loading")).toBeInTheDocument();

      await act(async () => arrive('@font-face{font-family:"Late Serif"}'));
      await screen.findByTestId("front-page-frame");
      expect(srcdoc()).toContain('font-family:"Late Serif"');
    });

    it("shows the paper in the look without its fonts when they cannot be loaded", async () => {
      state.fonts = undefined;
      state.fontsLoad = Promise.resolve("");
      await shown();
      await screen.findByTestId("front-page-frame");
      expect(srcdoc()).toContain("data-brainstorm-look");
      expect(srcdoc()).not.toContain("@font-face");
    });

    const ADA = "a".repeat(64);
    const quoting =
      '<!doctype html><html><body><div class="sheet"><header class="masthead"><h1>The Nostr Observer</h1></header>' +
      '<section class="fold"><div class="story"><p>Ada said <q>it held</q> ' +
      `<a href="https://brainstorm.world/p/${nip19.npubEncode(ADA)}">Ada</a></p></div></section>` +
      '<section class="band"><div class="band-head"><h2>Your topics</h2></div></section>' +
      '<section class="agate"><div class="cell"><div class="box-head">Conditions</div></div></section>' +
      "</div></body></html>";
    const adas: PaperFaces = {
      authors: {},
      people: { [ADA]: { name: "Ada", picture: "https://pics.example/ada.jpg" } },
    };
    const quotingShown = async () => {
      state.site = siteWith([todayEntry("b", { posts: 12 })]);
      state.fetchBlob.mockResolvedValue(quoting);
      renderWithProviders(<FrontPagePage />);
    };

    it("lists the paper's sections under its nameplate, and sets a face beside a quotation", async () => {
      state.faces = adas;
      await quotingShown();
      await screen.findByTestId("front-page-frame");
      const paper = new DOMParser().parseFromString(srcdoc(), "text/html");
      expect(Array.from(paper.querySelectorAll("nav.bs-sections a")).map((a) => a.textContent)).toEqual([
        "Front page",
        "Your topics",
        "Conditions",
      ]);
      expect(paper.querySelector("a.bs-face img")?.getAttribute("src")).toBe("https://pics.example/ada.jpg");
      expect(paper.querySelector(".bs-face-name")?.textContent).toBe("Ada");
    });

    const SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";
    const adaLink = () => {
      const paper = new DOMParser().parseFromString(srcdoc(), "text/html");
      const a = Array.from(paper.querySelectorAll("a")).find((link) => link.textContent === "Ada")!;
      return { href: a.getAttribute("href"), target: a.getAttribute("target") };
    };

    it("in a browser tab, leads a person's link to this site's own page, in a new tab", async () => {
      state.faces = adas;
      await quotingShown();
      const frame = await screen.findByTestId("front-page-frame");
      // Where the reader is signed in, not the production site a paper is published with.
      expect(adaLink().href).toBe(`${window.location.origin}/p/${nip19.npubEncode(ADA)}`);
      expect(adaLink().target).not.toBe("_top");
      expect(frame.getAttribute("sandbox")).toBe(SANDBOX);
    });

    it("in the installed app, opens it in the app's own window, which the frame may then be left for", async () => {
      // How an iPhone says a page was opened from the home screen.
      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
      try {
        state.faces = adas;
        await quotingShown();
        const frame = await screen.findByTestId("front-page-frame");
        expect(adaLink()).toEqual({
          href: `${window.location.origin}/p/${nip19.npubEncode(ADA)}`,
          target: "_top",
        });
        // Only on the reader's own tap, and still with no script.
        expect(frame.getAttribute("sandbox")).toBe(`${SANDBOX} allow-top-navigation-by-user-activation`);
      } finally {
        Reflect.deleteProperty(navigator, "standalone");
      }
    });

    it("holds the paper a moment for its faces, so it is not drawn twice", async () => {
      let arrive!: (faces: PaperFaces) => void;
      state.faces = undefined;
      state.facesLoad = new Promise((resolve) => (arrive = resolve));
      await quotingShown();
      await waitFor(() => expect(state.fetchBlob).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.queryByTestId("front-page-frame")).toBeNull();
      expect(screen.getByTestId("front-page-frame-loading")).toBeInTheDocument();

      await act(async () => arrive(adas));
      await screen.findByTestId("front-page-frame");
      expect(srcdoc()).toContain('class="bs-face"');
    });

    it("stops waiting for slow faces, and leaves the paper as the reader has it when they arrive", async () => {
      let arrive!: (faces: PaperFaces) => void;
      state.faces = undefined;
      state.facesLoad = new Promise((resolve) => (arrive = resolve));
      await quotingShown();
      await waitFor(() => expect(state.fetchBlob).toHaveBeenCalled());
      await act(async () => {});
      expect(screen.queryByTestId("front-page-frame")).toBeNull();

      await screen.findByTestId("front-page-frame");
      const first = srcdoc();
      expect(first).toContain('class="bs-sections"');
      expect(first).not.toContain('class="bs-face"');

      await act(async () => arrive(adas));
      await act(async () => {});
      expect(srcdoc()).toBe(first);
    });

    it("goes ahead with the faces found by then", async () => {
      state.faces = undefined;
      state.facesLoad = new Promise(() => {});
      state.facesSoFar = adas;
      await quotingShown();
      await screen.findByTestId("front-page-frame");
      expect(srcdoc()).toContain("https://pics.example/ada.jpg");
    });

    it("downloads the edition itself, in the house look every other reader sees", async () => {
      const saved: Blob[] = [];
      const urls = URL as unknown as { createObjectURL?: unknown; revokeObjectURL?: unknown };
      const before = { create: urls.createObjectURL, revoke: urls.revokeObjectURL };
      urls.createObjectURL = (blob: Blob) => (saved.push(blob), "blob:edition");
      urls.revokeObjectURL = () => {};
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
      try {
        await shown();
        await screen.findByTestId("front-page-frame");
        await pickMore("download");
        expect(saved).toHaveLength(1);
        const html = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.readAsText(saved[0]);
        });
        expect(html).toContain("The Nostr Observer");
        expect(html).toContain(PAPER_CSP);
        expect(html).not.toContain("data-brainstorm-look");
        expect(html).not.toContain("data-theme");
      } finally {
        click.mockRestore();
        urls.createObjectURL = before.create;
        urls.revokeObjectURL = before.revoke;
      }
    });
  });

  it("shows today's paper from the site as the page, the panel shut, and Print says it was already printed", async () => {
    state.site = siteWith([todayEntry("b", { posts: 12 })]);
    state.fetchBlob.mockResolvedValue(printed.html);
    renderWithProviders(<FrontPagePage />);

    const frame = await screen.findByTestId("front-page-frame");
    expect(screen.getByTestId("front-page-today")).toContainElement(frame);
    expect(frame.getAttribute("srcdoc")).toContain("The Nostr Observer");
    // Printed elsewhere (another app, the runner), it is shown under the frame's CSP all the same.
    expect(frame.getAttribute("srcdoc")).toContain(FRAME_CSP);
    expect(screen.queryByTestId("front-page-facts")).toBeNull();
    const about = await openAbout();
    expect(about).toHaveTextContent("Posts read12");
    // What a site's edition doesn't record isn't guessed at.
    expect(about).not.toHaveTextContent("Tokens");
    fireEvent.keyDown(about, { key: "Escape" });
    // Nothing around the paper: with today's printed and setup done, the panel starts shut.
    expect(screen.queryByTestId("front-page-hero")).toBeNull();
    expect(screen.queryByTestId("front-page-panel")).toBeNull();
    // Nothing to do about it, and the bar has no button for that.
    expect(screen.queryByTestId("front-page-action")).toBeNull();
    const toggle = screen.getByTestId("front-page-panel-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    const panel = screen.getByTestId("front-page-panel");
    expect(await settingRow("Morning paper")).toHaveTextContent("Off");
    const hint = within(panel).getByTestId("front-page-status");
    expect(hint).toHaveTextContent(/^Today's paper is ready\. Printed at .+\.$/);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    expect(screen.getByTestId("front-page-print")).toHaveTextContent("Print again");
    // The paper is beside it: nothing to open. The tick is decoration.
    expect(screen.queryByTestId("front-page-printed-today-open")).toBeNull();
    for (const svg of hint.querySelectorAll("svg")) expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("front-page-today")).toContainElement(frame);
    expect(state.print).not.toHaveBeenCalled();
  });

  // Text for a screen reader alone is set out of the flow (`sr-only`). In a part that scrolls and
  // isn't positioned it is laid out against the page instead, which then scrolls on into nothing.
  describe("the page never scrolls past the paper", () => {
    const SCROLLS = /(^|\s)overflow(-[xy])?-(auto|scroll)(\s|$)/;
    const POSITIONED = /(^|\s)(relative|absolute|fixed|sticky)(\s|$)/;
    const classOf = (el: Element) => el.getAttribute("class") ?? "";
    /** What in `root` is out of the flow and held by nothing up to the part it scrolls with; and how much there is. */
    const loose = (root: Element) => {
      const out = Array.from(root.querySelectorAll(".sr-only")).filter((el) => {
        for (let up = el.parentElement; up; up = up.parentElement) {
          if (POSITIONED.test(classOf(up))) return false;
          if (SCROLLS.test(classOf(up))) return true;
        }
        return false;
      });
      return { of: root.querySelectorAll(".sr-only").length > 0, loose: out.map((el) => el.textContent) };
    };

    it("whatever its settings hold", async () => {
      const doc = {
        public: [],
        private: [
          ["task", "observer"],
          ["cron", "0 6 * * *", "Asia/Tokyo"],
        ],
      };
      state.schedule = { status: "ready", doc, schedule: readTask(doc), eventId: "e1", createdAt: 1 };
      state.site = siteWith([todayEntry("b")]);
      state.fetchBlob.mockResolvedValue(printed.html);
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-frame");
      fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
      const found = [];
      for (const title of SETTINGS) {
        // This schedule's time is a morning in Tokyo, whatever it is here.
        const at = await openSetting(title === "Morning paper" ? "(Morning|Scheduled) paper" : title);
        found.push(loose(screen.getByTestId("front-page-panel")));
        press(at, "Back");
      }
      expect(found.flatMap((f) => f.loose)).toEqual([]);
      // There is such text in some of them, or this says nothing.
      expect(found.some((f) => f.of)).toBe(true);
    });

    it("however many papers are in the list", async () => {
      const at = nowSec();
      state.site = siteWith([
        todayEntry("b"),
        ...["c", "d", "e"].map((c, i) => {
          const printedAt = at - (i + 1) * 86_400;
          return todayEntry(c, { day: new Date(printedAt * 1000).toISOString().slice(0, 10), printedAt });
        }),
      ]);
      state.fetchBlob.mockResolvedValue(printed.html);
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-frame");
      await openPapers();
      expect(loose(document.body)).toEqual({ of: true, loose: [] });
    });

    it("on a phone, with the settings up as a sheet and a print under way", async () => {
      const width = window.innerWidth;
      window.innerWidth = 390;
      try {
        const doc = {
          public: [],
          private: [
            ["task", "observer"],
            ["cron", "0 6 * * *", "Asia/Tokyo"],
          ],
        };
        state.schedule = { status: "ready", doc, schedule: readTask(doc), eventId: "e1", createdAt: 1 };
        state.site = siteWith([todayEntry("b")]);
        state.fetchBlob.mockResolvedValue(printed.html);
        state.print.mockReturnValue(new Promise(() => {}));
        renderWithProviders(<FrontPagePage />);
        await screen.findByTestId("front-page-frame");
        fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
        expect(loose(await screen.findByRole("dialog", { name: "Your paper" }))).toEqual({ of: true, loose: [] });
        await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
        fireEvent.click(screen.getByTestId("front-page-print"));
        await screen.findByTestId("front-page-progress");
        expect(loose(document.body)).toEqual({ of: true, loose: [] });
      } finally {
        window.innerWidth = width;
      }
    });
  });

  describe("the paper's look", () => {
    const lookIn = (tags: string[][]) => {
      const doc = { public: [], private: [["task", "observer"], ...tags] };
      return { status: "ready", doc, schedule: readTask(doc), eventId: "e1", createdAt: 1 };
    };
    const shown = async (html = printed.html) => {
      state.site = siteWith([todayEntry("b", { posts: 12 })]);
      state.fetchBlob.mockResolvedValue(html);
      const page = renderWithProviders(<FrontPagePage />);
      const frame = await screen.findByTestId("front-page-frame");
      const look = /<style data-paper-look="([a-z-]+)">/.exec(frame.getAttribute("srcdoc") ?? "")?.[1] ?? null;
      page.unmount();
      return { look, ground: frame.style.backgroundColor };
    };

    it("is the one the reader chose for the paper they publish, on its own ground", async () => {
      state.schedule = lookIn([["look", "velvet"]]);
      expect(await shown()).toEqual({ look: "velvet", ground: "rgb(44, 15, 31)" });
      // And still is while the schedule is locked: this device has seen it.
      state.schedule = { status: "locked", reveal: vi.fn(), runners: [] };
      expect((await shown()).look).toBe("velvet");
    });

    it("is the one the paper went out in, on a device that never saw their choice", async () => {
      state.schedule = { status: "locked", reveal: vi.fn(), runners: [] };
      const { wearLook } = await import("@/lib/frontPage/looks");
      expect((await shown(await wearLook(printed.html, "metro"))).look).toBe("metro");
    });
  });

  it("reads 'today' on the schedule's clock when there is a readable schedule", async () => {
    const now = Date.now();
    // A fixed-offset zone where it is now `hour` o'clock (IANA's Etc/GMT signs are inverted).
    const zoneAt = (hour: number) => {
      let offset = hour - new Date(now).getUTCHours();
      if (offset > 14) offset -= 24;
      if (offset < -12) offset += 24;
      return offset === 0 ? "UTC" : offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
    };
    // 23 hours ago: earlier today where it is now 23:xx, yesterday where it is noon.
    const printedAt = Math.floor(now / 1000) - 23 * 3600;
    const day = new Date(printedAt * 1000).toISOString().slice(0, 10);
    state.site = {
      event: { tags: [] },
      index: { v: 1, title: "", editions: [{ day, path: `/${day}.html`, sha256: "b".repeat(64), printedAt }] },
      servers: ["https://files.example"],
      relays: [],
    };
    const scheduleIn = (zone: string) => {
      const doc = {
        public: [],
        private: [
          ["task", "observer"],
          ["cron", "0 6 * * *", zone],
        ],
      };
      return { status: "ready", doc, schedule: readTask(doc), eventId: "e1", createdAt: 1 };
    };

    state.fetchBlob.mockResolvedValue(printed.html);

    // Where it is 23:xx, that paper is today's: it is the page, and the hint agrees.
    state.schedule = scheduleIn(zoneAt(23));
    const late = renderWithProviders(<FrontPagePage />);
    expect(await screen.findByTestId("front-page-frame")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
    expect(await screen.findByTestId("front-page-status")).toHaveTextContent("Today's paper is ready.");
    late.unmount();

    // Where it is noon, it is yesterday's: the latest paper, said to be that, and no hint.
    state.schedule = scheduleIn(zoneAt(12));
    renderWithProviders(<FrontPagePage />);
    expect(await screen.findByTestId("front-page-date")).toHaveTextContent("Yesterday");
    expect(screen.getByTestId("front-page-past-view")).toBeInTheDocument();
    expect(screen.queryByTestId("front-page-today")).toBeNull();
    const panel = screen.getByTestId("front-page-panel");
    await waitFor(() => expect(within(panel).getByTestId("front-page-print")).not.toBeDisabled());
    expect(screen.getByTestId("front-page-status")).toHaveTextContent("No paper yet today.");
  });

  it("with only older papers, shows the latest one, dated, never as today's", async () => {
    state.site = siteWith([
      { day: "2026-11-09", path: "/2026-11-09.html", sha256: hash("1"), printedAt: 1_794_225_600 },
      { day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), printedAt: 1_794_312_000 },
    ]);
    state.fetchBlob.mockImplementation((sha: string) =>
      Promise.resolve(`<html><body><p>edition ${sha.slice(0, 1)}</p></body></html>`),
    );
    renderWithProviders(<FrontPagePage />);

    // The newest paper is the page, on the bare address; only it is fetched.
    const view = await screen.findByTestId("front-page-past-view");
    await waitFor(() =>
      expect(within(view).getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 2"),
    );
    expect(view).toHaveAttribute("data-day", "2026-11-10");
    expect(window.location.search).toBe("");
    expect(state.fetchBlob).toHaveBeenCalledTimes(1);
    // It says which day it is, and today's is there to print, once: the open panel has it.
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Tuesday, November 10, 2026");
    expect(screen.getByTestId("front-page-date")).toHaveTextContent("November 10");
    expect(screen.queryByTestId("front-page-today")).toBeNull();
    expect(screen.getByTestId("front-page-status")).toHaveTextContent("No paper yet today.");
    expect(screen.queryByTestId("front-page-action")).toBeNull();
    fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
    expect(screen.getByTestId("front-page-action")).toHaveTextContent("Print today's");
    // The list holds papers alone: today isn't one yet.
    const papers = await openPapers();
    expect(papers.getAllByRole("button").map((b) => b.getAttribute("aria-current"))).toEqual(["page", null]);
    expect(screen.queryByTestId("front-page-hero")).toBeNull();
    expect(screen.queryByTestId("front-page-print-again")).toBeNull();
  });

  describe("on a phone, upright or on its side", () => {
    /** A reader whose latest paper is an earlier day's: the page a phone opens to most mornings. */
    const lastPaper = () => {
      state.site = siteWith([
        { day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), printedAt: 1_794_312_000 },
      ]);
      state.fetchBlob.mockResolvedValue("<html><body><p>edition 2</p></body></html>");
      renderWithProviders(<FrontPagePage />);
    };

    it("gives the corner's floating button a place in the header: over the paper, it covered what was being read", async () => {
      lastPaper();
      await screen.findByTestId("front-page-frame");
      expect(screen.getByTestId("header-corner-dock")).toBeInTheDocument();
    });

    it("has one bar, the app's: which paper this is and what is done with it are in it", async () => {
      lastPaper();
      const bar = await screen.findByRole("banner");
      for (const id of ["front-page-date", "front-page-panel-toggle", "front-page-more"])
        expect(within(bar).getByTestId(id)).toBeInTheDocument();
      expect(screen.getAllByTestId("front-page-date")).toHaveLength(1);
    });

    it("says Print shorter on a phone, whose bar is short of room, and the whole of it aloud", async () => {
      const width = window.innerWidth;
      window.innerWidth = 390;
      try {
        lastPaper();
        const print = await screen.findByRole("button", { name: "Print today's" });
        expect(print).toHaveTextContent(/^Print$/);
      } finally {
        window.innerWidth = width;
      }
    });

    describe("the chat", () => {
      const width = window.innerWidth;
      const open = vi.fn();
      const more = async () => {
        lastPaper();
        fireEvent.keyDown(await screen.findByTestId("front-page-more"), { key: "Enter" });
        await screen.findByTestId("front-page-info");
        return screen.queryByRole("menuitem", { name: "Ask Brainstorm" });
      };
      afterEach(() => {
        window.innerWidth = width;
        state.chat = null;
        open.mockClear();
      });

      it("is under More on a phone, whose bar has no room for its button", async () => {
        window.innerWidth = 390;
        state.chat = { open };
        fireEvent.click((await more())!);
        await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
      });

      it("is in the bar on a wider screen, and not said twice", async () => {
        state.chat = { open };
        expect(await more()).toBeNull();
      });

      it("is not offered to someone it isn't for", async () => {
        window.innerWidth = 390;
        expect(await more()).toBeNull();
      });
    });

    it("names the panel's button in words, not by an icon alone, wherever the bar has room for them", async () => {
      lastPaper();
      const toggle = await screen.findByTestId("front-page-panel-toggle");
      const words = within(toggle).getByText("Your paper");
      expect(words.className.split(" ").filter((c) => /hidden|sr-only/.test(c))).toEqual([
        "group-data-[back]/bar:sr-only",
        "narrow:sr-only",
      ]);
    });

    it("lies under the bars at its two ends alone: the paper keeps clear of them itself, and has the rest", async () => {
      lastPaper();
      const frame = await screen.findByTestId("front-page-frame");
      expect(frame.getAttribute("srcdoc")).toContain("--bs-room-top");
      expect(frame.closest("[data-testid=front-page-paper]")!.className).not.toMatch(/(^|\s)(p|py)-/);
    });

    it("keeps its one bar on a wide screen while the paper is read, and gives a phone the whole screen", async () => {
      const width = window.innerWidth;
      try {
        for (const [wide, moved] of [
          [1280, ""],
          [390, "translateY(-57px)"],
        ] as const) {
          window.innerWidth = wide;
          lastPaper();
          const frame = (await screen.findByTestId("front-page-frame")) as HTMLIFrameElement;
          let y = 0;
          const inside = frame.contentWindow!;
          Object.defineProperty(inside, "scrollY", { configurable: true, get: () => y });
          Object.defineProperty(inside, "innerHeight", { configurable: true, value: 700 });
          Object.defineProperty(inside.document.documentElement, "scrollHeight", { configurable: true, value: 9000 });
          for (y of [0, 300, 600]) await act(async () => void (await new Promise((done) => setTimeout(done, 130))));
          expect(screen.getByTestId("front-page-view")).toHaveAttribute("data-reading", "true");
          expect(screen.getByRole("banner").parentElement!.style.transform).toBe(moved);
          cleanup();
        }
      } finally {
        window.innerWidth = width;
      }
    });

    it("steps the bars and the tab bar aside while the paper is read, and back at a turn or by keyboard", async () => {
      const width = window.innerWidth;
      window.innerWidth = 390;
      try {
        lastPaper();
        const frame = (await screen.findByTestId("front-page-frame")) as HTMLIFrameElement;
        const view = screen.getByTestId("front-page-view");
        expect(view).toHaveAttribute("data-reading", "false");
        let y = 0;
        const inside = frame.contentWindow!;
        Object.defineProperty(inside, "scrollY", { configurable: true, get: () => y });
        Object.defineProperty(inside, "innerHeight", { configurable: true, value: 700 });
        Object.defineProperty(inside.document.documentElement, "scrollHeight", { configurable: true, value: 9000 });
        const read = async (...to: number[]) => {
          for (const next of to) {
            y = next;
            await act(async () => void (await new Promise((done) => setTimeout(done, 130))));
          }
        };
        await read(0, 300, 600);
        expect(view).toHaveAttribute("data-reading", "true");
        expect(tabBarAside()).toBe(true);
        await read(570);
        expect(view).toHaveAttribute("data-reading", "false");
        expect(tabBarAside()).toBe(false);
        // The Tab key gets to a button while it is away: it comes back.
        await read(900);
        expect(view).toHaveAttribute("data-reading", "true");
        act(() => screen.getByTestId("front-page-panel-toggle").focus());
        expect(view).toHaveAttribute("data-reading", "false");
      } finally {
        window.innerWidth = width;
      }
    });
  });

  describe("the Your paper panel", () => {
    const older = () => {
      state.site = siteWith([
        { day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), headline: "Quiet day" },
      ]);
      state.fetchBlob.mockResolvedValue("<html><body><p>edition 2</p></body></html>");
    };

    it("with no paper today, is open beside the paper: where today's paper stands, Print, then the settings", async () => {
      older();
      renderWithProviders(<FrontPagePage />);
      const panel = await screen.findByRole("complementary", { name: "Your paper" });
      expect(panel).toBe(screen.getByTestId("front-page-panel"));
      const print = within(panel).getByTestId("front-page-print");
      await waitFor(() => expect(print).not.toBeDisabled());
      expect(print).toHaveTextContent("Print today's paper");
      const status = within(panel).getByTestId("front-page-status");
      expect(status).toHaveTextContent("No paper yet today.");
      expect(settingTitles(panel)).toEqual(SETTINGS);
      const list = within(panel).getByRole("list", { name: "Settings" });
      expect(status.compareDocumentPosition(print) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(print.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Last, who can read all of it.
      const privacy = within(panel).getByTestId("front-page-privacy");
      expect(privacy).toHaveTextContent("encrypted");
      expect(privacy).toHaveTextContent("Only you can read them.");
      expect(list.compareDocumentPosition(privacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // The paper keeps its place beside it; nothing is a dialog or a hero any more.
      expect(await screen.findByTestId("front-page-frame")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-hero")).toBeNull();
      expect(screen.queryByTestId("front-page-print-dialog")).toBeNull();
      // The toolbar's button says it is open, and shuts it.
      const toggle = screen.getByRole("button", { name: "Your paper" });
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(toggle);
      expect(screen.queryByTestId("front-page-panel")).toBeNull();
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.getByTestId("front-page-frame")).toBeInTheDocument();
    });

    it("from another day, the hint's Open goes to today's paper", async () => {
      state.site = siteWith([
        todayEntry("3"),
        { day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), headline: "Quiet day" },
      ]);
      state.fetchBlob.mockImplementation((sha: string) => Promise.resolve(`<p>edition ${sha.slice(0, 1)}</p>`));
      renderWithProviders(<FrontPagePage />);
      await pickPaper("2026-11-10");
      await screen.findByTestId("front-page-past-view");
      // The panel is the reader's paper, whichever day is on the page: Print is here too.
      fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
      expect(screen.getByTestId("front-page-status")).toHaveTextContent("Today's paper is ready.");
      fireEvent.click(screen.getByRole("button", { name: "Open today's paper" }));
      await waitFor(() => expect(screen.getByTestId("front-page-today")).toBeInTheDocument());
      expect(window.location.search).toBe("");
      expect(screen.getByTestId("front-page-panel")).toBeInTheDocument();
    });

    describe("on a narrow screen", () => {
      const width = window.innerWidth;
      beforeEach(() => {
        window.innerWidth = 390;
      });
      afterEach(() => {
        window.innerWidth = width;
      });
      /** jsdom never ends the sheet's closing animation, so it stays in the document: shut is what it says of itself. */
      const sheetShut = () => {
        const sheet = screen.queryByTestId("front-page-panel");
        return !sheet || sheet.getAttribute("data-state") === "closed";
      };

      it("starts shut even with no paper today, and steps aside when a print starts", async () => {
        older();
        let finish: (v: unknown) => void = () => {};
        state.print.mockReturnValue(new Promise((r) => (finish = r)));
        renderWithProviders(<FrontPagePage />);
        await screen.findByTestId("front-page-frame");
        expect(screen.queryByTestId("front-page-panel")).toBeNull();
        expect(screen.getByTestId("front-page-action")).toHaveTextContent(/^Print$/);
        fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
        const press = within(await screen.findByTestId("front-page-panel")).getByTestId("front-page-print");
        await waitFor(() => expect(press).not.toBeDisabled());
        fireEvent.click(press);
        // The sheet would cover the progress.
        expect(await screen.findByTestId("front-page-progress")).toBeInTheDocument();
        await waitFor(() => expect(sheetShut()).toBe(true));
        expect(screen.getByTestId("front-page-panel-toggle")).toHaveAttribute("aria-expanded", "false");
        finish(printed);
        expect(await screen.findByTestId("front-page-today")).toBeInTheDocument();
      });

      it("is a sheet over the page: named, dismissed with Escape, and the paper stays behind it", async () => {
        older();
        renderWithProviders(<FrontPagePage />);
        await screen.findByTestId("front-page-frame");
        const toggle = screen.getByTestId("front-page-panel-toggle");
        fireEvent.click(toggle);
        const sheet = await screen.findByRole("dialog", { name: "Your paper" });
        expect(sheet).toBe(screen.getByTestId("front-page-panel"));
        // Focus goes into it, so a keyboard or a screen reader is in the sheet, not behind it.
        await waitFor(() => expect(sheet).toHaveFocus());
        // Not a column of the page: the paper keeps the whole width behind it.
        expect(screen.queryByRole("complementary")).toBeNull();
        expect(screen.getByTestId("front-page-past-view")).not.toContainElement(sheet);
        expect(screen.getByTestId("front-page-frame")).toBeInTheDocument();
        // The same settings as beside the paper.
        expect(settingTitles(sheet)).toEqual(SETTINGS);
        fireEvent.keyDown(sheet, { key: "Escape" });
        await waitFor(() => expect(sheetShut()).toBe(true));
        expect(toggle).toHaveAttribute("aria-expanded", "false");
      });

      it("with changes not saved, asks before Escape shuts it", async () => {
        older();
        renderWithProviders(<FrontPagePage />);
        await screen.findByTestId("front-page-frame");
        fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
        const sheet = await screen.findByRole("dialog", { name: "Your paper" });
        const at = await openSetting("Name and look");
        fireEvent.change(at.getByRole("textbox", { name: "Name" }), { target: { value: "The Morning Me" } });
        fireEvent.keyDown(sheet, { key: "Escape" });
        const ask = await at.findByRole("alertdialog", { name: "Save your changes?" });
        expect(sheetShut()).toBe(false);
        fireEvent.click(within(ask).getByRole("button", { name: "Don't save" }));
        await waitFor(() => expect(sheetShut()).toBe(true));
        expect(state.updateSchedule).not.toHaveBeenCalled();
      });

      it("over today's paper, the hint's Open uncovers it", async () => {
        state.site = siteWith([todayEntry("b")]);
        state.fetchBlob.mockResolvedValue(printed.html);
        renderWithProviders(<FrontPagePage />);
        await screen.findByTestId("front-page-frame");
        fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
        fireEvent.click(screen.getByRole("button", { name: "Open today's paper" }));
        await waitFor(() => expect(sheetShut()).toBe(true));
        expect(screen.getByTestId("front-page-frame")).toBeInTheDocument();
      });
    });
  });

  it("with no papers at all, is the same page: the paper's place says the first one founds it, and Print is offered", async () => {
    renderWithProviders(<FrontPagePage />);
    // Once the site says there are none: an empty page still says what happens next.
    const empty = await screen.findByTestId("front-page-empty");
    expect(empty).toHaveTextContent("No papers yet. Yours is founded the day the first one prints.");
    const page = screen.getByTestId("front-page-no-paper");
    expect(page).toContainElement(empty);
    expect(screen.queryByTestId("front-page-frame")).toBeNull();
    // With no paper there is no list of them, and nothing to say of one.
    expect(screen.queryByTestId("front-page-date")).toBeNull();
    expect(screen.queryByTestId("front-page-more")).toBeNull();
    // The panel is open beside it, with Print.
    const panel = screen.getByTestId("front-page-panel");
    await waitFor(() => expect(within(panel).getByTestId("front-page-print")).not.toBeDisabled());
    expect(panel).not.toContainElement(empty);
  });

  it("a returning reader prints again from the panel", async () => {
    sessionStorage.setItem(
      `frontPage:last:${"a".repeat(64)}`,
      JSON.stringify({
        html: printed.html,
        code: "OLD001",
        printedAt: Date.now(),
        events: 5,
        quotes: 1,
        rounds: 1,
        usage: null,
        changes: [],
      }),
    );
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);

    expect(screen.getByTestId("front-page-header")).toBeInTheDocument();
    expect(screen.queryByTestId("front-page-print")).toBeNull();
    fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
    const panel = screen.getByTestId("front-page-panel");
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    expect(panel).toContainElement(screen.getByTestId("front-page-print"));
    fireEvent.click(screen.getByTestId("front-page-print"));
    await waitFor(() => expect(state.print).toHaveBeenCalledTimes(1));
    // Beside the paper it hides nothing: it stays as the reader left it.
    await waitFor(() => expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("Observer"));
    expect(screen.getByTestId("front-page-panel")).toBeInTheDocument();
    // One paper surface: no separate full-screen reader.
    expect(screen.queryByTestId("front-page-fullscreen")).toBeNull();
  });

  it("offers Publish for this tab's paper from before a reload that never reached the site (audit, 2026-11-12)", async () => {
    localStorage.setItem(`frontPage:observerNotice:${"a".repeat(64)}`, "1");
    const paper = {
      html: printed.html,
      code: "OLD001",
      printedAt: Date.now(),
      rounds: 1,
      usage: null,
      changes: [],
    };
    sessionStorage.setItem(`frontPage:last:${"a".repeat(64)}`, JSON.stringify(paper));
    renderWithProviders(<FrontPagePage />);
    const offer = await screen.findByTestId("front-page-action");
    expect(offer).toHaveAccessibleName("Publish: today's paper isn't on your Observer yet");
    fireEvent.click(offer);
    await waitFor(() => expect(state.publish).toHaveBeenCalledTimes(1));
    expect(state.publish.mock.calls[0][0]).toMatchObject({ code: "OLD001", printedAt: paper.printedAt });
    await waitFor(() => expect(screen.getByTestId("front-page-action")).toHaveTextContent("Published"));
    // Published: the tab's copy says so, and a reload doesn't offer it again.
    expect(JSON.parse(sessionStorage.getItem(`frontPage:last:${"a".repeat(64)}`)!).published).toBe(true);
  });

  it("doesn't offer a paper the tab marked published, or one the site already holds", async () => {
    sessionStorage.setItem(
      `frontPage:last:${"a".repeat(64)}`,
      JSON.stringify({
        html: printed.html,
        code: "P1",
        printedAt: Date.now(),
        rounds: 1,
        usage: null,
        changes: [],
        published: true,
      }),
    );
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-header");
    expect(screen.queryByTestId("front-page-action")).toBeNull();
  });

  it("a refused page is never shown; the violations are", async () => {
    state.print.mockResolvedValue({
      status: "refused",
      violations: [{ kind: "QUOTE", detail: "not found verbatim in any source event", excerpt: "made up" }],
      changes: [],
    });
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    expect(await screen.findByTestId("front-page-refused")).toBeInTheDocument();
    expect(screen.getByText("made up")).toBeInTheDocument();
    expect(screen.queryByTestId("front-page-frame")).toBeNull();
  });

  it("asks once, before the first publish, that the Observer is public; then publishes the clean paper", async () => {
    state.print.mockResolvedValue({
      ...printed,
      html: '<html><body><h2 class="lead-head">Relays went quiet</h2></body></html>',
    });
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    expect(await settingRow("Who can read it")).toHaveTextContent("Anyone");
    fireEvent.click(screen.getByTestId("front-page-print"));

    // Nothing goes out before the reader says yes.
    const notice = await screen.findByTestId("front-page-observer-notice");
    expect(notice).toHaveTextContent("public");
    // It comes by itself, so the rest of the page is as it was: the settings are still in reach.
    expect(screen.getByRole("button", { name: "Your paper" })).toBeInTheDocument();
    expect(state.publish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("front-page-observer-notice-ok"));
    expect(screen.queryByTestId("front-page-observer-notice")).toBeNull();
    expect(localStorage.getItem(`frontPage:observerNotice:${"a".repeat(64)}`)).toBe("1");

    await waitFor(() => expect(state.publish).toHaveBeenCalledTimes(1));
    expect(state.publish.mock.calls[0][0]).toMatchObject({
      pubkey: "a".repeat(64),
      name: "Lira",
      headline: "Relays went quiet",
      code: "4F2A9C",
      posts: 2,
      quotesVerified: 3,
      model: "anthropic/claude-sonnet-4.5",
    });
    await waitFor(() => expect(screen.getByTestId("front-page-action")).toHaveTextContent("Published"));

    // The way to the site is with who can read it.
    const readers = await openSetting("Who can read it");
    const links = await readers.findByTestId("front-page-observer-links");
    expect(links.querySelector("a")?.getAttribute("href")).toMatch(/observer\.nsite\.lol$/);
    expect(within(await openAbout()).queryByTestId("front-page-observer-links")).toBeNull();
  });

  /** "Only me" in "Who can read it", saved. */
  const keepToMyself = async () => {
    const readers = await openSetting("Who can read it");
    fireEvent.click(readers.getByRole("radio", { name: /^Only me/ }));
    press(readers, "Save");
  };

  it("read by the reader alone, prints without publishing and remembers the choice", async () => {
    state.signedIn = { pubkey: "a".repeat(64) };
    state.updateSchedule.mockResolvedValue({ success: true, absent: true });
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    await keepToMyself();
    expect(await settingRow("Who can read it")).toHaveTextContent("Only you");
    expect(localStorage.getItem(`frontPage:publish:${"a".repeat(64)}`)).toBe("off");
    // Never a reason to make a schedule: with none, this device holds the choice.
    expect(state.updateSchedule.mock.calls[0][1]).toEqual({ existingOnly: true });
    state.signedIn = undefined;
    fireEvent.click(screen.getByTestId("front-page-print"));
    await screen.findByTestId("front-page-frame");
    expect(state.publish).not.toHaveBeenCalled();
  });

  it("“Not now” publishes nothing, and asks again next time", async () => {
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    fireEvent.click(await screen.findByTestId("front-page-observer-notice-later"));
    expect(screen.queryByTestId("front-page-observer-notice")).toBeNull();
    expect(state.publish).not.toHaveBeenCalled();
    expect(localStorage.getItem(`frontPage:observerNotice:${"a".repeat(64)}`)).toBeNull();
  });

  it("says when the schedule didn't take a publishing change, which still holds here", async () => {
    state.updateSchedule.mockResolvedValue({ success: false, error: "None of your write relays took the change." });
    state.signedIn = { pubkey: "a".repeat(64) };
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    await keepToMyself();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Saved on this device only: None of your write relays took the change.",
    );
    // Sent again as it is, it is the same choice.
    press(within(screen.getByTestId("front-page-panel")), "Save");
    await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(2));
    const doc = { public: [], private: [["task", "observer"]] };
    expect(state.updateSchedule.mock.calls[1][0](doc).private).toContainEqual(["param", "publish", "no"]);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save" })).not.toBeDisabled());
    press(within(screen.getByTestId("front-page-panel")), "Back");
    expect(await settingRow("Who can read it")).toHaveTextContent("Only you");
    state.signedIn = undefined;
  });

  it("turning publishing off while the paper is written keeps that paper private", async () => {
    localStorage.setItem(`frontPage:observerNotice:${"a".repeat(64)}`, "1");
    let finish: (v: unknown) => void = () => {};
    state.print.mockReturnValue(new Promise((r) => (finish = r)));
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    await keepToMyself();
    finish(printed);
    await screen.findByTestId("front-page-frame");
    expect(state.publish).not.toHaveBeenCalled();
  });

  it("with no Blossom server list, publishes nothing and points to where servers are added", async () => {
    localStorage.setItem(`frontPage:observerNotice:${"a".repeat(64)}`, "1");
    const { PublishError } = await import("@/services/observerSite");
    state.print.mockResolvedValue(printed);
    state.publish.mockRejectedValueOnce(new PublishError("no servers", "no-servers"));
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    await waitFor(() => expect(screen.getByTestId("front-page-action")).toHaveTextContent("Not published"));
    const add = within(await openAction()).getByTestId("front-page-publish-add-server");
    expect(add.getAttribute("href")).toBe("/settings?tab=messages&focus=file-servers");
  });

  it("an account switch starts the page over: no paper, site or publish of the last account's", async () => {
    localStorage.setItem(`frontPage:observerNotice:${"a".repeat(64)}`, "1");
    state.print.mockResolvedValue(printed);
    const view = renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    await screen.findByTestId("front-page-frame");
    await waitFor(() => expect(state.publish).toHaveBeenCalledTimes(1));

    state.user = { pubkey: "b".repeat(64), npub: "npub1other", displayName: "Other" };
    view.rerender(<FrontPagePage />);
    expect(screen.queryByTestId("front-page-frame")).toBeNull();
    expect(screen.queryByTestId("front-page-publish-status")).toBeNull();
    expect(screen.getByTestId("front-page-no-paper")).toBeInTheDocument();
  });

  it("never sends the last provider's model to a new key while its list loads", async () => {
    const view = renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    state.modelsFor = () => new Promise(() => {});
    state.keys = { status: "ready", keys: [{ key: "sk-ant-x", url: "https://api.anthropic.com/v1" }] };
    view.rerender(<FrontPagePage />);
    // The new key's list hasn't come: there is no model to print with, so no Print.
    expect(screen.getByTestId("front-page-print")).toBeDisabled();
  });

  it("a failed publish keeps the paper and offers Retry", async () => {
    localStorage.setItem(`frontPage:observerNotice:${"a".repeat(64)}`, "1");
    state.print.mockResolvedValue(printed);
    state.publish.mockRejectedValueOnce(new Error("boom"));
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    await waitFor(() => expect(screen.getByTestId("front-page-action")).toHaveTextContent("Try again"));
    await openAction();
    expect(screen.getByTestId("front-page-frame")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("front-page-publish-retry"));
    await waitFor(() => expect(state.publish).toHaveBeenCalledTimes(2));
  });

  it("lists the papers, today's first, and reads one in the paper's place", async () => {
    state.site = siteWith([
      todayEntry("3", { code: "NOW003", headline: "Today's lead" }),
      { day: "2026-11-09", path: "/2026-11-09.html", sha256: hash("1"), code: "OLD001" },
      {
        day: "2026-11-10",
        path: "/2026-11-10.html",
        sha256: hash("2"),
        code: "NEW002",
        headline: "Relays went quiet",
        printedAt: 1_794_300_000,
      },
    ]);
    state.fetchBlob.mockImplementation((sha: string) =>
      Promise.resolve(`<html><body><p>edition ${sha.slice(0, 1)}</p></body></html>`),
    );
    renderWithProviders(<FrontPagePage />);

    // Today's paper is the page; only it is fetched.
    await waitFor(() => expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 3"));
    expect(state.fetchBlob).toHaveBeenCalledTimes(1);
    expect(state.fetchBlob).toHaveBeenCalledWith(hash("3"), ["https://files.example"], expect.anything());

    // Each by its day and what led it, newest first, with the one on the page marked.
    const papers = (await openPapers()).getAllByRole("button");
    expect(papers.map((p) => p.getAttribute("data-testid"))).toEqual([
      "front-page-paper-today",
      "front-page-paper-2026-11-10",
      "front-page-paper-2026-11-09",
    ]);
    expect(papers[0]).toHaveTextContent("Today's lead");
    expect(papers[0]).toHaveAttribute("aria-current", "page");
    expect(papers[1]).toHaveTextContent("Relays went quiet");
    expect(papers[1]).not.toHaveAttribute("aria-current");
    expect(papers[2]).toHaveTextContent("Edition No. OLD001");

    fireEvent.click(papers[2]);
    const view = await screen.findByTestId("front-page-past-view");
    expect(screen.queryByTestId("front-page-newsstand")).toBeNull();
    expect(window.location.search).toBe("?day=2026-11-09");
    await waitFor(() =>
      expect(within(view).getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 1"),
    );
    expect(screen.getAllByTestId("front-page-frame")).toHaveLength(1);
    expect(screen.queryByTestId("front-page-today")).toBeNull();
    const about = await openAbout();
    expect(about).toHaveTextContent("No. OLD001");
    fireEvent.keyDown(about, { key: "Escape" });

    // Another is a press away in the same list, which is the one way between them.
    expect(screen.queryByRole("button", { name: /The paper (before|after)/ })).toBeNull();
    await pickPaper("2026-11-10");
    await waitFor(() => expect(window.location.search).toBe("?day=2026-11-10"));
    await pickPaper("today");
    await waitFor(() => expect(screen.getByTestId("front-page-today")).toBeInTheDocument());
    expect(window.location.search).toBe("");
    expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 3");
  });

  it("copies the address of the paper on the page, and has none to copy for one that isn't published", async () => {
    const copied: string[] = [];
    const before = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void copied.push(text) },
    });
    Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
    try {
      state.site = siteWith([{ day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), headline: "Quiet" }]);
      state.fetchBlob.mockResolvedValue("<p>edition 2</p>");
      const view = renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-frame");
      await pickMore("copy-link");
      // The day's own page: the front page of the site is another paper tomorrow.
      await waitFor(() => expect(copied).toEqual([expect.stringMatching(/observer\.nsite\.lol\/2026-11-10/)]));
      expect(await screen.findByText("Link copied")).toBeInTheDocument();
      view.unmount();

      localStorage.setItem(`frontPage:publish:${"a".repeat(64)}`, "off");
      state.site = siteWith([]);
      state.print.mockResolvedValue(printed);
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      fireEvent.keyDown(await screen.findByTestId("front-page-more"), { key: "Enter" });
      expect(await screen.findByTestId("front-page-download")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-copy-link")).toBeNull();
    } finally {
      Reflect.deleteProperty(window, "isSecureContext");
      if (before) Object.defineProperty(navigator, "clipboard", before);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });

  it("the browser's Back from a past edition returns to today", async () => {
    state.site = siteWith([
      todayEntry("3"),
      { day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), headline: "Quiet day" },
    ]);
    state.fetchBlob.mockImplementation((sha: string) => Promise.resolve(`<p>edition ${sha.slice(0, 1)}</p>`));
    renderWithProviders(<FrontPagePage />);
    await pickPaper("2026-11-10");
    expect(await screen.findByTestId("front-page-past-view")).toBeInTheDocument();
    // eslint-disable-next-line no-restricted-syntax -- the reader's Back
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByTestId("front-page-today")).toBeInTheDocument());
    expect(window.location.search).toBe("");
  });

  it("opens the day a link names, and says so when there is no edition for it", async () => {
    state.site = siteWith([{ day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), headline: "Quiet" }]);
    state.fetchBlob.mockResolvedValue("<p>edition 2</p>");
    window.history.replaceState(null, "", "/front-page?day=2026-11-10");
    const first = renderWithProviders(<FrontPagePage />);
    const view = await screen.findByTestId("front-page-past-view");
    await waitFor(() =>
      expect(within(view).getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 2"),
    );
    first.unmount();

    window.history.replaceState(null, "", "/front-page?day=2026-01-01");
    renderWithProviders(<FrontPagePage />);
    expect(await screen.findByTestId("front-page-day-missing")).toBeInTheDocument();
    // None is marked, and the papers there are are still a press away.
    const papers = (await openPapers()).getAllByRole("button");
    expect(papers.map((p) => p.getAttribute("data-testid"))).toEqual(["front-page-paper-2026-11-10"]);
    expect(papers[0]).not.toHaveAttribute("aria-current");
  });

  it("with no paper today and the panel shut, prints today's from the bar, and says what it is doing", async () => {
    state.site = siteWith([{ day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2"), headline: "Quiet day" }]);
    state.fetchBlob.mockResolvedValue("<html><body><p>edition 2</p></body></html>");
    let finish: (v: unknown) => void = () => {};
    state.print.mockReturnValue(new Promise((done) => (finish = done)));
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-frame");
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    // Print is in the open panel: a second one in the bar would only ask which.
    expect(screen.queryByTestId("front-page-action")).toBeNull();
    fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
    fireEvent.click(screen.getByTestId("front-page-action"));
    await waitFor(() => expect(state.print).toHaveBeenCalledTimes(1));
    // What leaving does is said at once, not behind a press; the paper stays where it was.
    expect(await screen.findByTestId("front-page-keep-browsing")).toHaveTextContent("Keep this tab open");
    expect(screen.getByTestId("front-page-action")).toHaveTextContent("Printing…");
    expect(screen.getByTestId("front-page-past-view")).toContainElement(screen.getByTestId("front-page-frame"));
    fireEvent.keyDown(screen.getByTestId("front-page-action-details"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("front-page-progress")).toBeNull());
    expect(within(await openAction()).getByTestId("front-page-cancel")).toBeInTheDocument();

    await act(async () => finish(printed));
    expect(await screen.findByTestId("front-page-today")).toBeInTheDocument();
    expect(screen.getByTestId("front-page-date")).toHaveTextContent("Today");
  });

  it("goes to Print in the panel when it can't print from the bar yet", async () => {
    state.models = [];
    state.site = siteWith([{ day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2") }]);
    state.fetchBlob.mockResolvedValue("<p>edition 2</p>");
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-frame");
    fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
    fireEvent.click(screen.getByTestId("front-page-action"));
    expect(await screen.findByTestId("front-page-panel")).toBeInTheDocument();
    expect(state.print).not.toHaveBeenCalled();
  });

  it("says in the bar that today's didn't print, with why and the way to print again behind it", async () => {
    state.site = siteWith([{ day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2") }]);
    state.fetchBlob.mockResolvedValue("<p>edition 2</p>");
    state.print.mockRejectedValue(new Error("boom"));
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    const button = await screen.findByRole("button", { name: "Try again: today's paper didn't print" });
    fireEvent.click(button);
    expect(await screen.findByTestId("front-page-error")).toHaveTextContent("Something went wrong while printing");
    fireEvent.click(screen.getByTestId("front-page-try-again"));
    await waitFor(() => expect(state.print).toHaveBeenCalledTimes(2));
  });

  it("from the latest paper, another day adds one history entry, so Back returns to the latest", async () => {
    state.site = siteWith([
      { day: "2026-11-09", path: "/2026-11-09.html", sha256: hash("1") },
      { day: "2026-11-10", path: "/2026-11-10.html", sha256: hash("2") },
    ]);
    state.fetchBlob.mockImplementation((sha: string) => Promise.resolve(`<p>edition ${sha.slice(0, 1)}</p>`));
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 2"));
    await pickPaper("2026-11-09");
    await waitFor(() => expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 1"));
    expect(window.location.search).toBe("?day=2026-11-09");
    // eslint-disable-next-line no-restricted-syntax -- the reader's Back
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 2"));
    expect(window.location.search).toBe("");
  });

  it("an edition the first servers didn't have is fetched again from the full list (audit, 2026-11-20)", async () => {
    const entry = todayEntry("2", { printedAt: undefined });
    state.site = { ...siteWith([entry], ["https://a.example"]), settled: false };
    let full!: (v: unknown) => void;
    state.siteLater = [new Promise((r) => (full = r))];
    state.fetchBlob.mockImplementation((_sha: string, servers: string[]) =>
      Promise.resolve(servers.includes("https://b.example") ? "<html><body><p>edition 2</p></body></html>" : null),
    );
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(state.fetchBlob).toHaveBeenCalledTimes(1));
    // Not settled: a miss is not "missing" yet.
    expect(await screen.findByTestId("front-page-frame-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("front-page-frame-missing")).toBeNull();
    full(siteWith([entry], ["https://a.example", "https://b.example"]));
    await waitFor(() => expect(screen.getByTestId("front-page-frame").getAttribute("srcdoc")).toContain("edition 2"));
    expect(state.fetchBlob).toHaveBeenCalledTimes(2);
  });

  it("the panel doesn't open by itself when today's paper goes and comes back (audit, 2026-11-20)", async () => {
    const withToday = siteWith([todayEntry("b")]);
    let gone!: (v: unknown) => void;
    let back!: (v: unknown) => void;
    state.site = withToday;
    state.siteLater = [new Promise((r) => (gone = r)), new Promise((r) => (back = r))];
    state.fetchBlob.mockResolvedValue(printed.html);
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-frame");
    expect(screen.queryByTestId("front-page-panel")).toBeNull();
    // Today's paper is gone (the day turned, a site answer without it): how the panel is, is
    // the reader's by now, and the bar has the way to print.
    await act(async () => gone(siteWith([])));
    await screen.findByTestId("front-page-no-paper");
    expect(screen.queryByTestId("front-page-panel")).toBeNull();
    expect(screen.getByTestId("front-page-action")).toHaveTextContent("Print today's");
    // It comes back: the paper, and no panel the reader didn't open.
    await act(async () => back(withToday));
    await screen.findByTestId("front-page-frame");
    expect(screen.queryByTestId("front-page-panel")).toBeNull();
  });

  it("with no servers to ask, asks none and remembers no failure", async () => {
    state.site = siteWith([todayEntry("2", { printedAt: undefined })], []);
    renderWithProviders(<FrontPagePage />);
    expect(await screen.findByTestId("front-page-frame-missing")).toBeInTheDocument();
    expect(state.fetchBlob).not.toHaveBeenCalled();
  });

  it("with no servers known yet, the edition is loading, not missing (audit, 2026-11-12)", async () => {
    state.site = { ...siteWith([todayEntry("2", { printedAt: undefined })], []), settled: false };
    renderWithProviders(<FrontPagePage />);
    expect(await screen.findByTestId("front-page-frame-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("front-page-frame-missing")).toBeNull();
    expect(state.fetchBlob).not.toHaveBeenCalled();
  });

  describe("a print that outlives the page", () => {
    /** The print, held open: the test reports its events and finishes it. */
    function heldPrint() {
      const held = {
        finish: (_: unknown) => {},
        emit: (_: unknown) => {},
      };
      state.print.mockImplementation(
        (opts: { onEvent?: (e: unknown) => void }) =>
          new Promise((resolve) => {
            held.finish = resolve;
            held.emit = (e) => opts.onEvent?.(e);
          }),
      );
      return held;
    }

    it("keeps running when the reader leaves, and shows today's paper when they come back", async () => {
      const held = heldPrint();
      const first = renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      expect(await screen.findByTestId("front-page-progress")).toBeInTheDocument();
      expect(screen.getByTestId("front-page-keep-browsing")).toHaveTextContent(
        "You can keep browsing Brainstorm. Keep this tab open.",
      );
      // The engine loads when a print starts.
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      // Elsewhere in the app: the page is gone, the print is not.
      first.unmount();
      const signal = (state.print.mock.calls[0][0] as { signal: AbortSignal }).signal;
      expect(signal.aborted).toBe(false);
      await act(async () => held.finish(printed));

      renderWithProviders(<FrontPagePage />);
      const frame = await screen.findByTestId("front-page-frame");
      expect(frame.getAttribute("srcdoc")).toContain("The Nostr Observer");
      expect(screen.getByTestId("front-page-today")).toBeInTheDocument();
      expect(state.print).toHaveBeenCalledTimes(1);
    });

    it("with no paper on the page yet, shows its steps there, with what leaving does and the way to stop", async () => {
      const held = heldPrint();
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      await act(async () => held.emit({ type: "plan", event: { type: "sent", streamed: true } }));
      const page = within(screen.getByTestId("front-page-no-paper"));
      expect(await page.findByTestId("front-page-step-plan")).toHaveAttribute("data-state", "now");
      expect(page.getByTestId("front-page-keep-browsing")).toBeInTheDocument();
      expect(page.getByTestId("front-page-cancel")).toHaveTextContent("Cancel");
      // Said on the page, it isn't said in the bar again.
      expect(screen.queryByTestId("front-page-action")).toBeNull();
    });

    it("in the installed app, says what leaving it does: there is no tab to keep open", async () => {
      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
      try {
        heldPrint();
        renderWithProviders(<FrontPagePage />);
        await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
        fireEvent.click(screen.getByTestId("front-page-print"));
        await waitFor(() => expect(state.print).toHaveBeenCalled());
        expect(await screen.findByTestId("front-page-keep-browsing")).toHaveTextContent(
          "You can keep browsing Brainstorm. Keep the app on screen: if you leave it, the print stops, and picks up when you're back.",
        );
      } finally {
        Reflect.deleteProperty(navigator, "standalone");
      }
    });

    it("comes back to a print still running: its progress, not a second print", async () => {
      heldPrint();
      const first = renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      first.unmount();
      renderWithProviders(<FrontPagePage />);
      expect(screen.getByTestId("front-page-progress")).toBeInTheDocument();
      expect(await screen.findByTestId("front-page-print")).toBeDisabled();
    });

    it("a streaming print doesn't re-render the model list, nor price it again (audit, 2026-11-20)", async () => {
      const ids = Array.from({ length: 40 }, (_, i) => `vendor/model-${i}`);
      state.models = ids;
      state.routstrModels = ids.map((id) => ({
        id,
        name: id,
        contextLength: 200_000,
        text: true,
        enabled: true,
        usd: null,
        sats: { prompt: 0.001, completion: 0.002, request: 0, maxCost: null },
        maxCompletionTokens: null,
      }));
      const held = heldPrint();
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      await act(async () => held.emit({ type: "write", round: 1, event: { type: "sent", streamed: true } }));
      const writer = await openWriterOptions();
      expect(writer.getByRole("combobox", { name: "Model" })).toBeInTheDocument();
      const before = state.estimates;
      // A second of streaming: ten updates.
      for (let i = 0; i < 10; i++) {
        await act(async () =>
          held.emit({ type: "write", round: 1, event: { type: "content", text: `<p>chunk ${i}</p>` } }),
        );
        await act(async () => void (await new Promise((r) => setTimeout(r, 110))));
      }
      expect(state.estimates - before).toBe(0);
      state.routstrModels = null;
    });

    it("says Thinking, then Writing: the headline, with the details behind a disclosure", async () => {
      const held = heldPrint();
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      // The engine loads when a print starts.
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      const write = (event: unknown) => act(async () => held.emit({ type: "write", round: 1, event }));
      await write({ type: "sent", streamed: true });
      await waitFor(() =>
        expect(screen.getByTestId("front-page-write-line")).toHaveTextContent("Waiting for the model…"),
      );
      await write({ type: "first-byte" });
      await write({ type: "reasoning", text: "The relay outage leads." });
      await waitFor(() => expect(screen.getByTestId("front-page-write-line")).toHaveTextContent("Thinking…"));
      expect(screen.getByTestId("front-page-progress-status")).toHaveTextContent("Thinking…");
      await write({ type: "content", text: "<h1>The Nostr Observer</h1><h2>Relays went quiet</h2>" });
      await waitFor(() =>
        expect(screen.getByTestId("front-page-write-line")).toHaveTextContent("Writing: Relays went quiet"),
      );

      const toggle = screen.getByTestId("front-page-details-toggle");
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByTestId("front-page-details")).toBeNull();
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      const details = screen.getByTestId("front-page-details");
      expect(details).toHaveAttribute("aria-live", "off");
      expect(details).toHaveTextContent("OpenRouter · anthropic/claude-sonnet-4.5");
      expect(details).not.toHaveTextContent("sk-or-v1-x");
      expect(details).toHaveTextContent("Request sent");
      expect(details).toHaveTextContent("Section: Relays went quiet");
      expect(screen.getByTestId("front-page-thinking")).toHaveTextContent("The relay outage leads.");
      // Only the status line is a live region.
      expect(screen.getByTestId("front-page-progress-status")).toHaveAttribute("aria-live", "polite");
    });
    it("says Planning the paper first, and shows the plan's lead angle in the details", async () => {
      const held = heldPrint();
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      await act(async () => held.emit({ type: "plan", event: { type: "sent", streamed: true } }));
      await waitFor(() => expect(screen.getByTestId("front-page-step-plan")).toHaveAttribute("data-state", "now"));
      expect(screen.getByTestId("front-page-step-plan")).toHaveTextContent("Planning the paper");
      expect(screen.getByTestId("front-page-progress-status")).toHaveTextContent("Planning the paper");
      await act(async () => held.emit({ type: "planned", lead: "The relay held, then went quiet", full: 7 }));
      await act(async () => held.emit({ type: "write", round: 1, event: { type: "sent", streamed: true } }));
      await waitFor(() => expect(screen.getByTestId("front-page-step-plan")).toHaveAttribute("data-state", "done"));
      fireEvent.click(screen.getByTestId("front-page-details-toggle"));
      expect(screen.getByTestId("front-page-details")).toHaveTextContent(
        "Planned · posts read in full: 7 · lead: The relay held, then went quiet",
      );
    });
  });

  describe("relative days", () => {
    it("names today's paper Today, with the full date for screen readers and in the details", async () => {
      state.site = siteWith([todayEntry("b")]);
      state.fetchBlob.mockResolvedValue(printed.html);
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-frame");
      expect(screen.getByTestId("front-page-date")).toHaveTextContent(/^Today/);
      const heading = screen.getByRole("heading", { level: 1 });
      const year = String(new Date().getFullYear());
      expect(heading).toHaveTextContent(year);
      expect(await openAbout()).toHaveTextContent(year);
    });

    it("names past papers by relative day in the list, with the full date for screen readers", async () => {
      const yesterday = Math.floor(Date.now() / 1000) - 86_400;
      const day = new Date(yesterday * 1000).toISOString().slice(0, 10);
      state.site = siteWith([
        { day, path: `/${day}.html`, sha256: hash("2"), printedAt: yesterday, headline: "Quiet" },
      ]);
      state.fetchBlob.mockResolvedValue("<html><body>old</body></html>");
      renderWithProviders(<FrontPagePage />);
      const row = (await openPapers()).getByTestId(`front-page-paper-${day}`);
      expect(row).toHaveTextContent(/^Yesterday · /);
      fireEvent.click(row);
      await screen.findByTestId("front-page-past-view");
      const year = String(new Date(yesterday * 1000).getFullYear());
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(year);
    });
  });
});

describe("FrontPagePage: settings and the Assistant through the schedule", () => {
  const ASSISTANT = "b".repeat(64);
  const OR = "https://openrouter.ai/api/v1";
  const scheduleWith = (privateTags: string[][], publicTags: string[][] = []) => {
    const doc = { public: publicTags, private: [["task", "observer"], ...privateTags] };
    return {
      status: "ready",
      doc,
      schedule: readTask(doc),
      eventId: "e1",
      createdAt: 1,
      runners: publicTags.filter((t) => t[0] === "p").map((t) => t[1]),
    };
  };

  beforeEach(() => {
    state.house = { status: "off" };
    resetPrintJob();
    window.history.replaceState(null, "", "/front-page");
    sessionStorage.clear();
    localStorage.clear();
    state.keys = {
      status: "ready",
      keys: [
        { key: "sk-or-v1-first-1111", url: OR },
        { key: "sk-or-v1-second-a3f9", url: OR },
      ],
    };
    state.hasMywot = true;
    state.isSearchObserver = true;
    state.models = ["openai/gpt-4o-mini", "anthropic/claude-sonnet-4.5"];
    state.modelsFor = null;
    state.print.mockReset();
    state.site = { event: null, index: { v: 1, title: "", editions: [] }, servers: [], relays: [], reached: true };
    state.fetchBlob.mockReset().mockResolvedValue(null);
    state.schedule = { status: "none" };
    state.trustProvider = "brainstorm";
    state.siteLoad = null;
    state.siteLater = [];
    state.updateSchedule.mockReset().mockResolvedValue({ success: true });
    state.runnerSite = null;
    state.runnerSiteFor.mockReset();
    state.rememberedRunner = {};
    state.user = { pubkey: "a".repeat(64), npub: "npub1lira", displayName: "Lira" };
  });

  describe("Your paper: a short list, each setting on a screen of its own", () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const daily = ["cron", "0 6 * * *", zone, "1"];
    const panel = () => screen.findByTestId("front-page-panel");
    const row = settingRow;
    const open = openSetting;
    const edited = (call = 0) => {
      const change = state.updateSchedule.mock.calls[call][0] as (doc: unknown) => {
        public: string[][];
        private: string[][];
      };
      return change((state.schedule as { doc: unknown }).doc);
    };

    beforeEach(() => {
      state.assistant = ASSISTANT;
    });
    afterEach(() => {
      state.assistant = "t";
      flags.observerFallback = false;
    });

    it("lists five settings, each saying what is chosen, with nothing else to read", async () => {
      state.schedule = scheduleWith([
        daily,
        ["param", "model", "openai/gpt-4o-mini"],
        ["param", "place", "Lisbon, Portugal", "38.72", "-9.13", "metric"],
        ["teams", "Benfica", "Liverpool"],
        ["topics", "Jazz"],
        ["masthead", "The Morning Reader"],
        ["look", "metro"],
      ]);
      renderWithProviders(<FrontPagePage />);
      const list = within(await panel()).getByRole("list", { name: "Settings" });
      await waitFor(() => expect(list).toHaveTextContent("gpt-4o-mini"));
      expect(
        within(list)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual([
        "Morning paperEvery day, 6:00 AM",
        "Who writes itYour own AI: openai/gpt-4o-mini",
        "What's in it2 teams, 1 topic, weather",
        "Name and lookThe Morning Reader, Metro",
        "Who can read itAnyone",
      ]);
      expect(within(await panel()).queryByRole("textbox")).toBeNull();
      expect(within(await panel()).queryByRole("switch")).toBeNull();
    });

    it("opens a setting in the panel's place, and Back returns to its row", async () => {
      state.schedule = scheduleWith([daily]);
      renderWithProviders(<FrontPagePage />);
      const screenOf = await open("Name and look");
      const title = screenOf.getByRole("heading", { name: "Name and look" });
      await waitFor(() => expect(title).toHaveFocus());
      expect(screenOf.queryByRole("list", { name: "Settings" })).toBeNull();
      expect(screenOf.queryByTestId("front-page-print")).toBeNull();
      expect(screenOf.getByRole("button", { name: "Save" })).toBeDisabled();
      fireEvent.click(screenOf.getByRole("button", { name: "Back" }));
      await waitFor(async () => expect(await row("Name and look")).toHaveFocus());
      expect(state.updateSchedule).not.toHaveBeenCalled();
    });

    it("saves a screen once, then shows the list with the new choice", async () => {
      state.schedule = scheduleWith([daily, ["masthead", "The Daily Me"]]);
      renderWithProviders(<FrontPagePage />);
      const s = await open("Name and look");
      fireEvent.change(s.getByRole("textbox", { name: "Name" }), { target: { value: "The Lisbon Reader" } });
      fireEvent.click(s.getByRole("radio", { name: "Funnies" }));
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      expect(await row("Name and look")).toHaveTextContent("The Lisbon Reader, Funnies");
      expect(state.updateSchedule).toHaveBeenCalledTimes(1);
      expect(edited().private).toEqual(
        expect.arrayContaining([daily, ["masthead", "The Lisbon Reader"], ["look", "funnies"]]),
      );
    });

    it("asks before changes are lost, going back or shutting the panel", async () => {
      state.schedule = scheduleWith([daily, ["masthead", "The Daily Me"]]);
      renderWithProviders(<FrontPagePage />);
      let s = await open("Name and look");
      const rename = () =>
        fireEvent.change(s.getByRole("textbox", { name: "Name" }), { target: { value: "The Lisbon Reader" } });
      rename();
      fireEvent.click(s.getByRole("button", { name: "Back" }));
      expect(s.getByRole("alertdialog", { name: "Save your changes?" })).toBeInTheDocument();
      fireEvent.click(s.getByRole("button", { name: "Don't save" }));
      expect(await row("Name and look")).toHaveTextContent("The Daily Me");
      expect(state.updateSchedule).not.toHaveBeenCalled();

      s = await open("Name and look");
      rename();
      fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
      // Still open, asking.
      fireEvent.click(
        within(s.getByRole("alertdialog", { name: "Save your changes?" })).getByRole("button", { name: "Save" }),
      );
      await waitFor(() => expect(screen.queryByTestId("front-page-panel")).toBeNull());
      expect(state.updateSchedule).toHaveBeenCalledTimes(1);
      expect(edited().private).toContainEqual(["masthead", "The Lisbon Reader"]);
    });

    it("a save that didn't land stays on the screen, says so, and can be tried again", async () => {
      state.schedule = scheduleWith([daily, ["masthead", "The Daily Me"]]);
      state.updateSchedule.mockResolvedValueOnce({
        success: false,
        error: "None of your write relays took the change.",
      });
      renderWithProviders(<FrontPagePage />);
      const s = await open("Name and look");
      fireEvent.change(s.getByRole("textbox", { name: "Name" }), { target: { value: "The Lisbon Reader" } });
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      expect(await s.findByRole("alert")).toHaveTextContent("Not saved: None of your write relays took the change.");
      expect(s.getByRole("textbox", { name: "Name" })).toHaveValue("The Lisbon Reader");
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      expect(await row("Name and look")).toHaveTextContent("The Lisbon Reader");
    });

    it("the morning paper's switch saves as it is pressed, with no Save", async () => {
      state.schedule = scheduleWith([daily]);
      renderWithProviders(<FrontPagePage />);
      const s = await open("Morning paper");
      fireEvent.click(s.getByRole("switch", { name: "Print a morning paper" }));
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      expect(edited().private).toContainEqual(["paused"]);
      await waitFor(() => expect(s.getByRole("switch", { name: "Print a morning paper" })).not.toBeChecked());
      fireEvent.click(s.getByRole("button", { name: "Back" }));
      expect(await row("Morning paper")).toHaveTextContent("Off");
    });

    it("the time, the days and who prints are one save", async () => {
      localStorage.setItem(`frontPage:observerNotice:${"a".repeat(64)}`, "1");
      state.schedule = scheduleWith([daily]);
      renderWithProviders(<FrontPagePage />);
      const s = await open("Morning paper");
      fireEvent.change(s.getByLabelText("What time?"), { target: { value: "07:30" } });
      fireEvent.click(s.getByRole("button", { name: "Sunday" }));
      fireEvent.click(s.getByRole("radio", { name: /^My Assistant/ }));
      expect(state.updateSchedule).not.toHaveBeenCalled();
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      expect(await row("Morning paper")).toHaveTextContent("7:30 AM");
      expect(state.updateSchedule).toHaveBeenCalledTimes(1);
      expect(edited().public).toEqual([["p", ASSISTANT]]);
      expect(readTask(edited()).cron).toBe("30 7 * * 1-6");
    });

    it("who writes it is Brainstorm AI, under Brainstorm's own mark, or the reader's own AI", async () => {
      flags.observerFallback = true;
      state.house = { status: "ready", model: "brainstorm-observer" };
      state.schedule = scheduleWith([daily, ["param", "key", OR, "a3f9"], ["param", "model", "openai/gpt-4o-mini"]]);
      renderWithProviders(<FrontPagePage />);
      const s = await open("Who writes it");
      const house = s.getByRole("radio", { name: /^Brainstorm AI/ });
      expect(house.querySelector('svg[viewBox="0 0 71 73"]')).not.toBeNull();
      expect(house.querySelector(".lucide-sparkles")).toBeNull();
      expect(s.getByRole("radio", { name: /^My own AI/ })).toBeChecked();
      // Model and effort are there for who wants them.
      expect(s.queryByRole("combobox", { name: "Model" })).toBeNull();
      fireEvent.click(s.getByRole("button", { name: "More options" }));
      expect(await s.findByRole("combobox", { name: "Model" })).toBeInTheDocument();
      expect(s.getByRole("radiogroup", { name: "Writing effort" })).toBeInTheDocument();
      fireEvent.click(house);
      expect(s.queryByRole("button", { name: "More options" })).toBeNull();
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      expect(await row("Who writes it")).toHaveTextContent("Brainstorm AI, on your plan");
      expect(edited().private.filter((t) => t[0] === "param")).toEqual([
        ["param", "key", "https://brainstorm.world/ai"],
      ]);
    });

    it("who can read it, and what is left out of the public copy, are one save", async () => {
      state.signedIn = { pubkey: "a".repeat(64) };
      state.schedule = scheduleWith([daily, ["teams", "Benfica"]]);
      renderWithProviders(<FrontPagePage />);
      let s = await open("Who can read it");
      expect(s.getByRole("radio", { name: /^Anyone/ })).toBeChecked();
      expect(s.getByRole("checkbox", { name: "Weather" })).toBeChecked();
      expect(s.getByRole("checkbox", { name: "Teams" })).not.toBeChecked();
      fireEvent.click(s.getByRole("checkbox", { name: "Teams" }));
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      await row("Who can read it");
      expect(edited().private).toContainEqual(["private", "weather", "teams", "outlets"]);

      s = await open("Who can read it");
      fireEvent.click(s.getByRole("radio", { name: /^Only me/ }));
      expect(s.queryByRole("checkbox")).toBeNull();
      fireEvent.click(s.getByRole("button", { name: "Save" }));
      await waitFor(async () => expect(await row("Who can read it")).toHaveTextContent("Only you"));
      expect(edited(1).private).toContainEqual(["param", "publish", "no"]);
      state.signedIn = undefined;
    });

    it("says what the Assistant's papers don't use yet, and that they are public, only while it prints them", async () => {
      localStorage.setItem(`frontPage:publish:${"a".repeat(64)}`, "off");
      state.schedule = scheduleWith([daily, ["param", "publish", "no"]], [["p", ASSISTANT]]);
      const first = renderWithProviders(<FrontPagePage />);
      expect(await row("Who can read it")).toHaveTextContent("Only you, except morning papers");
      let s = await open("What's in it");
      expect(s.getByRole("note")).toHaveTextContent(
        "Your Assistant's morning papers don't use these yet. Papers you print yourself do.",
      );
      fireEvent.click(s.getByRole("button", { name: "Back" }));
      s = await open("Who can read it");
      expect(s.getByRole("note")).toHaveTextContent("Anyone can read the papers your Assistant prints.");
      fireEvent.click(s.getByRole("button", { name: "Change who prints" }));
      expect(await s.findByRole("heading", { name: "Morning paper" })).toBeInTheDocument();
      first.unmount();

      state.schedule = scheduleWith([daily]);
      renderWithProviders(<FrontPagePage />);
      s = await open("What's in it");
      expect(s.queryByRole("note")).toBeNull();
    });

    it("locked, offers to open them and only the setting this device holds itself", async () => {
      state.schedule = { status: "locked", reveal: vi.fn() };
      renderWithProviders(<FrontPagePage />);
      expect(await within(await panel()).findByRole("button", { name: "Open settings" })).toBeInTheDocument();
      const list = within(await panel()).getByRole("list", { name: "Settings" });
      expect(
        within(list)
          .getAllByRole("button")
          .map((b) => b.textContent),
      ).toEqual(["Who can read itAnyone"]);
      const s = await open("Who can read it");
      expect(s.getByRole("radio", { name: /^Only me/ })).toBeInTheDocument();
      expect(s.queryByRole("checkbox")).toBeNull();
    });
  });

  describe("Print, while the Assistant prints the mornings", () => {
    const named = [["p", ASSISTANT]];
    const mornings = ["cron", "0 6 * * *", Intl.DateTimeFormat().resolvedOptions().timeZone, "1"];
    // Only Date is frozen: the next morning is read off the wall clock.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date(2026, 10, 12, 13, 0, 0));
      state.assistant = ASSISTANT;
    });
    afterEach(() => {
      vi.useRealTimers();
      state.assistant = "t";
    });

    it("says when the Assistant prints next, beside a Print that prints now", async () => {
      state.schedule = scheduleWith([mornings], named);
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-print")).toHaveTextContent("Print today's paper");
      await waitFor(() =>
        expect(screen.getByTestId("front-page-status")).toHaveTextContent(
          "Your Assistant prints the next one Fri 6:00 AM.",
        ),
      );
    });

    it("says in one line that a morning was missed, whether or not one was printed since", async () => {
      state.schedule = scheduleWith([mornings], named);
      const none = renderWithProviders(<FrontPagePage />);
      await waitFor(() =>
        expect(screen.getByTestId("front-page-status")).toHaveTextContent(
          "No paper yet today. Your Assistant missed this morning's paper.",
        ),
      );
      expect(await settingRow("Morning paper")).toHaveTextContent("Missed this morning");
      none.unmount();
    });

    it.each([
      ["paused", [mornings, ["paused"]], "Off"],
      ["with no time yet", [], "Choose a time"],
      ["it can't read", [["cron", "@sunrise", "UTC", "1"]], "On a schedule this app can't read"],
    ])("never promises a paper from a schedule %s", async (_, tags, says) => {
      state.schedule = scheduleWith(tags, named);
      renderWithProviders(<FrontPagePage />);
      expect(await settingRow("(Morning|Scheduled) paper")).toHaveTextContent(says);
      expect(await screen.findByTestId("front-page-status")).toHaveTextContent(/^No paper yet today\.$/);
    });

    it("says so while the schedule is locked, without a time it can't read", async () => {
      state.schedule = { status: "locked", reveal: vi.fn(), runners: [ASSISTANT] };
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-status")).toHaveTextContent(
        "Your Assistant prints on your schedule.",
      );
    });

    it.each([
      ["their own devices", []],
      ["a key that isn't their Assistant", [["p", "c".repeat(64)]]],
    ])("keeps Print as it was for a schedule printed by %s", async (_, runners) => {
      state.schedule = scheduleWith([mornings], runners);
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-print")).toHaveTextContent("Print today's paper");
      expect(screen.getByTestId("front-page-status")).not.toHaveTextContent("Assistant");
    });
  });

  describe("with Brainstorm AI, for a reader with no AI key of their own", () => {
    const HOUSE_URL = "http://test.invalid/user/ai/v1";
    beforeEach(() => {
      state.keys = { status: "none" };
      state.house = { status: "ready", model: "brainstorm-observer" };
      state.modelsFor = async (url) => (url === HOUSE_URL ? ["brainstorm-observer"] : state.models);
    });

    it("asks for no key: the AI row is done, by Brainstorm AI, and still a link to add one", () => {
      state.hasMywot = false;
      state.isSearchObserver = false;
      renderWithProviders(<FrontPagePage />);
      const key = screen.getByTestId("front-page-setup-key");
      expect(key).toHaveAttribute("data-state", "done");
      expect(key).toHaveTextContent("AI: Done");
      const change = screen.getByRole("link", { name: "AI: using Brainstorm AI. Change" });
      expect(change.getAttribute("href")).toBe("/settings?tab=assistants&view=ai");
      expect(screen.queryByTestId("front-page-connect")).toBeNull();
    });

    it("prints with Brainstorm AI's one model, with no picker, and writes nothing to the schedule", async () => {
      state.schedule = scheduleWith([["param", "model", "anthropic/claude-sonnet-4.5"]]);
      state.print.mockResolvedValue(printed);
      renderWithProviders(<FrontPagePage />);
      expect(screen.queryByTestId("front-page-setup")).toBeNull();
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      expect(await settingRow("Who writes it")).toHaveTextContent("Brainstorm AI, on your plan");
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      // The schedule's model is for a key of the reader's own: never sent to Brainstorm AI.
      expect(state.print.mock.calls[0][0]).toMatchObject({ model: "brainstorm-observer" });
      expect(state.print.mock.calls[0][0].key).toEqual({ key: "", url: HOUSE_URL });
      expect(state.updateSchedule).not.toHaveBeenCalled();
    });

    it("waits, asking for nothing, while it is asked whether Brainstorm AI prints here", () => {
      state.house = { status: "checking" };
      renderWithProviders(<FrontPagePage />);
      expect(screen.queryByTestId("front-page-connect")).toBeNull();
      expect(screen.queryByTestId("front-page-print")).toBeNull();
    });

    it("prints with the model the check found, without asking for the list again", async () => {
      state.modelsFor = async (url) => {
        if (url === HOUSE_URL) throw new Error("the list can't be read");
        return state.models;
      };
      state.print.mockResolvedValue(printed);
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      expect(state.print.mock.calls[0][0]).toMatchObject({ model: "brainstorm-observer" });
    });

    it("asks for a key where Brainstorm AI isn't offered", () => {
      state.house = { status: "off" };
      renderWithProviders(<FrontPagePage />);
      expect(screen.getByTestId("front-page-setup-key")).toHaveAttribute("data-state", "todo");
      expect(screen.getByTestId("front-page-connect")).toBeInTheDocument();
    });

    it("prints with a saved key over Brainstorm AI", async () => {
      state.keys = { status: "ready", keys: [{ key: "sk-or-v1-x", url: "https://openrouter.ai/api/v1" }] };
      state.print.mockResolvedValue(printed);
      renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      expect(screen.queryByTestId("front-page-house")).toBeNull();
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      expect(state.print.mock.calls[0][0].key).toMatchObject({ key: "sk-or-v1-x" });
    });
  });

  describe("Brainstorm AI named as the model, over the reader's keys (ADR 0014)", () => {
    const HOUSE_URL = "http://test.invalid/user/ai/v1";
    const HOUSE_KEY = "https://brainstorm.world/ai";
    const ME = "a".repeat(64);
    beforeEach(() => {
      flags.observerFallback = false;
      state.house = { status: "ready", model: "brainstorm-observer" };
      state.modelsFor = async (url) => (url === HOUSE_URL ? ["brainstorm-observer"] : state.models);
      state.print.mockResolvedValue(printed);
    });
    afterEach(() => {
      flags.observerFallback = false;
    });
    const pick = async (who: RegExp) => {
      const writer = await openSetting("Who writes it");
      fireEvent.click(writer.getByRole("radio", { name: who }));
      await waitFor(() => expect(writer.getByRole("button", { name: "Save" })).not.toBeDisabled());
      await act(async () => press(writer, "Save"));
    };
    const printsWith = async () => {
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      state.print.mockClear();
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalled());
      return state.print.mock.calls[0][0];
    };

    it("offers it beside the keys; picked, it prints with it on every visit, and the key comes back when asked", async () => {
      const view = renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      await pick(/^Brainstorm AI/);
      expect(await settingRow("Who writes it")).toHaveTextContent("Brainstorm AI, on your plan");
      view.unmount();

      renderWithProviders(<FrontPagePage />);
      expect(await settingRow("Who writes it")).toHaveTextContent("Brainstorm AI, on your plan");
      expect((await printsWith()).key).toEqual({ key: "", url: HOUSE_URL });
      await pick(/^My own AI/);
      await waitFor(async () => expect(await settingRow("Who writes it")).toHaveTextContent("Your own AI"));
      expect((await printsWith()).key).toMatchObject({ key: "sk-or-v1-first-1111" });
      // Where the service has no fallback writer, the schedule isn't touched.
      expect(state.updateSchedule).not.toHaveBeenCalled();
    });

    it("names it in the schedule's key where the service writes with it, and the schedule's naming prints with it", async () => {
      flags.observerFallback = true;
      state.schedule = scheduleWith([
        ["param", "key", OR, "a3f9"],
        ["param", "model", "openai/gpt-4o-mini"],
      ]);
      const view = renderWithProviders(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      await pick(/^Brainstorm AI/);
      expect(state.updateSchedule).toHaveBeenCalledTimes(1);
      const change = state.updateSchedule.mock.calls[0][0] as (d: unknown) => { private: string[][] };
      const out = change({
        public: [],
        private: [
          ["task", "observer"],
          ["param", "key", OR, "a3f9"],
          ["param", "model", "openai/gpt-4o-mini"],
        ],
      });
      expect(out.private.filter((t) => t[0] === "param")).toEqual([["param", "key", HOUSE_KEY]]);
      view.unmount();
      resetPrintJob();

      // Another device's choice: the schedule names it, nothing on this one does.
      localStorage.clear();
      state.updateSchedule.mockClear();
      state.schedule = scheduleWith([["param", "key", HOUSE_KEY]]);
      renderWithProviders(<FrontPagePage />);
      expect(await settingRow("Who writes it")).toHaveTextContent("Brainstorm AI, on your plan");
      expect((await printsWith()).key).toEqual({ key: "", url: HOUSE_URL });
      expect(state.updateSchedule).not.toHaveBeenCalled();
      // Back to a key: the schedule names the reader's first again.
      await pick(/^My own AI/);
      const back = state.updateSchedule.mock.calls[0][0] as (d: unknown) => { private: string[][] };
      expect(
        back({
          public: [],
          private: [
            ["task", "observer"],
            ["param", "key", HOUSE_KEY],
          ],
        }).private,
      ).toContainEqual(["param", "key", OR, "1111"]);
      expect((await printsWith()).key).toMatchObject({ key: "sk-or-v1-first-1111" });
    });

    it("named in Settings, it doesn't rewrite the schedule: it says what the schedule prints with, and asks", async () => {
      flags.observerFallback = true;
      chooseHouse(ME, true);
      state.schedule = scheduleWith([["param", "key", OR, "a3f9"]]);
      renderWithProviders(<FrontPagePage />);
      const writer = await openSetting("Who writes it");
      expect(writer.getByRole("note")).toHaveTextContent("Your morning papers still use your own AI.");
      press(writer, "Back");
      expect((await printsWith()).key).toEqual({ key: "", url: HOUSE_URL });
      expect(state.updateSchedule).not.toHaveBeenCalled();
      const again = await openSetting("Who writes it");
      await act(async () => press(again, "Use Brainstorm AI for them too"));
      expect(state.updateSchedule).toHaveBeenCalledTimes(1);
    });

    it("prints with the reader's key where Brainstorm AI isn't offered, whatever names it", async () => {
      state.house = { status: "off" };
      chooseHouse(ME, true);
      state.schedule = scheduleWith([["param", "key", HOUSE_KEY]]);
      renderWithProviders(<FrontPagePage />);
      const writer = await openWriterOptions();
      expect(writer.getByTestId("front-page-key")).toHaveTextContent("OpenRouter ····1111");
      expect(writer.queryByRole("radio", { name: /^Brainstorm AI/ })).toBeNull();
      press(writer, "Back");
      expect((await printsWith()).key).toMatchObject({ key: "sk-or-v1-first-1111" });
    });
  });

  it("prints with the key and model the schedule names", async () => {
    state.schedule = scheduleWith([
      ["param", "key", OR, "a3f9"],
      ["param", "model", "openai/gpt-4o-mini"],
    ]);
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    const writer = await openWriterOptions();
    expect(writer.getByTestId("front-page-key")).toHaveTextContent("OpenRouter ····a3f9");
    press(writer, "Back");
    fireEvent.click(screen.getByTestId("front-page-print"));
    await waitFor(() => expect(state.print).toHaveBeenCalled());
    expect(state.print.mock.calls[0][0]).toMatchObject({ model: "openai/gpt-4o-mini" });
    expect(state.print.mock.calls[0][0].key).toMatchObject({ key: "sk-or-v1-second-a3f9" });
    // Reading the settings writes nothing.
    expect(state.updateSchedule).not.toHaveBeenCalled();
  });

  it("prints with the writing effort the schedule names, and a pick goes back to the schedule", async () => {
    state.schedule = scheduleWith([["param", "effort", "deep"]]);
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    let writer = await openWriterOptions();
    expect(writer.getByRole("radio", { name: "Deep" })).toBeChecked();
    // Deep says it costs more.
    expect(writer.getByTestId("front-page-effort-note")).toHaveTextContent(/costs more/);
    expect(state.updateSchedule).not.toHaveBeenCalled();

    fireEvent.click(writer.getByRole("radio", { name: "Standard" }));
    await act(async () => press(writer, "Save"));
    expect(state.updateSchedule).toHaveBeenCalledTimes(1);
    const change = state.updateSchedule.mock.calls[0][0] as (d: unknown) => { private: string[][] };
    const out = change({
      public: [],
      private: [
        ["task", "observer"],
        ["param", "effort", "deep"],
      ],
    });
    // Standard is the param's absence.
    expect(out.private.some((t) => t[0] === "param" && t[1] === "effort")).toBe(false);
    writer = await openWriterOptions();
    expect(writer.getByRole("radio", { name: "Standard" })).toBeChecked();
    fireEvent.click(writer.getByRole("radio", { name: "Deep" }));
    await act(async () => press(writer, "Save"));
    const back = state.updateSchedule.mock.calls[1][0] as (d: unknown) => { private: string[][] };
    expect(back({ public: [], private: [["task", "observer"]] }).private).toContainEqual(["param", "effort", "deep"]);
    fireEvent.click(screen.getByTestId("front-page-print"));
    await waitFor(() => expect(state.print).toHaveBeenCalled());
    expect(state.print.mock.calls[0][0]).toMatchObject({ effort: "deep" });
  });

  it("the writing effort moves with the arrow keys, as one radio group (audit, 2026-11-20)", async () => {
    renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    await openWriterOptions();
    const standard = screen.getByTestId("front-page-effort-standard");
    expect(standard).toHaveAttribute("role", "radio");
    act(() => standard.focus());
    // Radix moves the focus on the next tick.
    await act(async () => {
      fireEvent.keyDown(standard, { key: "ArrowRight" });
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(document.activeElement).toBe(screen.getByTestId("front-page-effort-deep"));
  });

  it("writes a model named here to the schedule once, on Save, so every app shares it", async () => {
    state.models = [];
    renderWithProviders(<FrontPagePage />);
    const writer = await openSetting("Who writes it");
    const input = await writer.findByTestId("front-page-model-input");
    fireEvent.change(input, { target: { value: "llama3.3" } });
    fireEvent.blur(input);
    expect(state.updateSchedule).not.toHaveBeenCalled();
    await act(async () => press(writer, "Save"));
    expect(state.updateSchedule).toHaveBeenCalledTimes(1);
    const change = state.updateSchedule.mock.calls[0][0] as (d: unknown) => { private: string[][] };
    expect(change({ public: [], private: [["task", "observer"]] }).private).toContainEqual([
      "param",
      "model",
      "llama3.3",
    ]);
  });

  it("holds the screen while a setting is being saved (audit, 2026-11-12)", async () => {
    state.models = [];
    let finish: (v: unknown) => void = () => undefined;
    state.updateSchedule.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderWithProviders(<FrontPagePage />);
    const writer = await openSetting("Who writes it");
    const input = await writer.findByTestId("front-page-model-input");
    fireEvent.change(input, { target: { value: "llama3.3" } });
    press(writer, "Save");
    expect(await writer.findByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(writer.getByTestId("front-page-key")).toBeDisabled();
    expect(input).toHaveAttribute("readonly");
    await act(async () => finish({ success: true }));
    expect(await settingRow("Who writes it")).toHaveTextContent("Your own AI: llama3.3");
  });

  it("says when a model couldn't be saved for the other apps, and prints with it here", async () => {
    state.models = [];
    state.updateSchedule.mockResolvedValue({ success: false, error: "Only 1 of your 3 write relays answered." });
    state.print.mockResolvedValue(printed);
    renderWithProviders(<FrontPagePage />);
    const writer = await openSetting("Who writes it");
    fireEvent.change(await writer.findByTestId("front-page-model-input"), { target: { value: "llama3.3" } });
    press(writer, "Save");
    expect(await writer.findByRole("alert")).toHaveTextContent(
      "Saved on this device only: Only 1 of your 3 write relays answered.",
    );
    press(writer, "Back");
    await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
    fireEvent.click(screen.getByTestId("front-page-print"));
    await waitFor(() => expect(state.print).toHaveBeenCalled());
    expect(state.print.mock.calls[0][0]).toMatchObject({ model: "llama3.3" });
  });

  it("remembers a model per account, and drops one remembered before accounts (audit, 2026-11-12)", async () => {
    state.models = [];
    // From before the key named its account: nobody can tell whose it is.
    localStorage.setItem(`frontPage:model:${OR}`, "legacy/model");
    const view = renderWithProviders(<FrontPagePage />);
    const writer = await openSetting("Who writes it");
    const input = (await writer.findByTestId("front-page-model-input")) as HTMLInputElement;
    expect(input.value).toBe("");
    expect(localStorage.getItem(`frontPage:model:${OR}`)).toBeNull();

    fireEvent.change(input, { target: { value: "model-of-a" } });
    await act(async () => press(writer, "Save"));
    expect(localStorage.getItem(`frontPage:model:${"a".repeat(64)}:${OR}`)).toBe("model-of-a");
    // The migration writes only this account's own remembered model.
    const change = state.updateSchedule.mock.calls[0][0] as (d: unknown) => { private: string[][] };
    expect(change({ public: [], private: [["task", "observer"]] }).private).not.toContainEqual([
      "param",
      "model",
      "legacy/model",
    ]);

    // Another account on this browser doesn't see it, nor sign it into its schedule.
    state.updateSchedule.mockClear();
    state.user = { pubkey: "b".repeat(64), npub: "npub1other", displayName: "Other" };
    view.rerender(<FrontPagePage />);
    const theirs = (await (
      await openSetting("Who writes it")
    ).findByTestId("front-page-model-input")) as HTMLInputElement;
    expect(theirs.value).toBe("");
  });

  describe("the link to the published Observer, with who can read it", () => {
    // NIP-5A: the key in base36, then the site's name, at the gateway.
    const MINE = "https://494rtk7ddoepe5ru2lx4oc855i6lc23p3apolh04feq8q517saobserver.nsite.lol";
    const ASSISTANTS = "https://4og1sx0wpug6bz5f2vb8qruk2geg9nwv786ngf3qgy79ljxqkbobserver.nsite.lol";
    const copied = vi.fn();
    const openPublishing = async () => {
      if (!screen.queryByTestId("front-page-panel"))
        fireEvent.click(await screen.findByTestId("front-page-panel-toggle"));
      await openSetting("Who can read it");
      return screen.getByTestId("front-page-panel");
    };
    beforeEach(() => {
      copied.mockReset().mockResolvedValue(undefined);
      vi.stubGlobal("isSecureContext", true);
      Object.defineProperty(navigator, "clipboard", { value: { writeText: copied }, configurable: true });
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, "clipboard");
    });

    it("copies the web address people open, and says so", async () => {
      state.site = { ...siteWith([todayEntry("b")]), reached: true };
      renderWithProviders(<FrontPagePage />);
      const publishing = await openPublishing();
      fireEvent.click(await within(publishing).findByRole("button", { name: "Copy link" }));
      expect(await within(publishing).findByRole("button", { name: "Link copied" })).toBeInTheDocument();
      expect(copied).toHaveBeenCalledWith(MINE);
    });

    it("leads to the Assistant's site when the Assistant prints the paper", async () => {
      state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", ASSISTANT]]);
      state.runnerSite = { ...siteWith([todayEntry("c")]), reached: true };
      renderWithProviders(<FrontPagePage />);
      const publishing = await openPublishing();
      fireEvent.click(await within(publishing).findByRole("button", { name: "Copy link" }));
      await waitFor(() => expect(copied).toHaveBeenCalledWith(ASSISTANTS));
      expect(within(publishing).getByRole("link", { name: "Open my Observer" })).toHaveAttribute("href", ASSISTANTS);
    });

    it.each([
      ["the Assistant's, over an older paper the reader printed", 3600, 60, () => ASSISTANTS],
      ["the reader's own, printed after the Assistant's", 60, 3600, () => MINE],
    ])("with papers on both sites, leads to the newest: %s", async (_case, mineAgo, theirsAgo, expected) => {
      state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", ASSISTANT]]);
      state.site = { ...siteWith([todayEntry("b", { printedAt: nowSec() - mineAgo })]), reached: true };
      state.runnerSite = { ...siteWith([todayEntry("c", { printedAt: nowSec() - theirsAgo })]), reached: true };
      renderWithProviders(<FrontPagePage />);
      const publishing = await openPublishing();
      fireEvent.click(await within(publishing).findByRole("button", { name: "Copy link" }));
      await waitFor(() => expect(copied).toHaveBeenCalledWith(expected()));
    });

    it("is not offered before anything is published", async () => {
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-panel");
      const publishing = await openPublishing();
      expect(within(publishing).getByRole("radio", { name: /^Anyone/ })).toBeChecked();
      expect(within(publishing).queryByRole("button", { name: "Copy link" })).toBeNull();
    });
  });

  it("with no runner, reads only the reader's own site", async () => {
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-no-paper");
    expect(state.runnerSiteFor).not.toHaveBeenCalled();
  });

  it("reads the Assistant's site when the schedule names it, and shows today's paper from it", async () => {
    state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", ASSISTANT]]);
    state.runnerSite = { ...siteWith([todayEntry("c")]), reached: true };
    state.fetchBlob.mockResolvedValue(printed.html);
    renderWithProviders(<FrontPagePage />);
    const frame = await screen.findByTestId("front-page-frame");
    expect(frame.getAttribute("srcdoc")).toContain("The Nostr Observer");
    expect(state.runnerSiteFor).toHaveBeenCalledWith(ASSISTANT, "a".repeat(64));
    expect(state.fetchBlob.mock.calls[0][0]).toBe(hash("c"));
  });

  it("a new copy of the same servers doesn't restart an edition's download (audit, 2026-11-12)", async () => {
    state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", ASSISTANT]]);
    state.runnerSite = { ...siteWith([todayEntry("c")]), reached: true };
    state.fetchBlob.mockReturnValue(new Promise(() => {}));
    const view = renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(state.fetchBlob).toHaveBeenCalledTimes(1));
    view.rerender(<FrontPagePage />);
    view.rerender(<FrontPagePage />);
    expect(state.fetchBlob).toHaveBeenCalledTimes(1);
    expect((state.fetchBlob.mock.calls[0][2] as { signal: AbortSignal }).signal.aborted).toBe(false);
  });

  it("while the schedule is read, shows the site of the runner it named last time on this device", async () => {
    state.schedule = { status: "loading" };
    state.rememberedRunner = { ["a".repeat(64)]: ASSISTANT };
    state.runnerSite = { ...siteWith([todayEntry("c")]), reached: true };
    state.fetchBlob.mockResolvedValue(printed.html);
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-frame");
    expect(state.runnerSiteFor).toHaveBeenCalledWith(ASSISTANT, "a".repeat(64));
  });

  it("remembers the runner the schedule names, and forgets it once a read finds none", async () => {
    state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", ASSISTANT]]);
    const view = renderWithProviders(<FrontPagePage />);
    await waitFor(() => expect(state.rememberedRunner["a".repeat(64)]).toBe(ASSISTANT));

    // A read no relay answered says nothing.
    state.schedule = { status: "none" };
    view.rerender(<FrontPagePage />);
    expect(state.rememberedRunner["a".repeat(64)]).toBe(ASSISTANT);

    state.schedule = { status: "none", checkedAt: 1 };
    view.rerender(<FrontPagePage />);
    await waitFor(() => expect(state.rememberedRunner["a".repeat(64)]).toBeNull());
  });

  it("never reads a runner's site with a conflict", async () => {
    state.schedule = scheduleWith(
      [],
      [
        ["p", ASSISTANT],
        ["p", "c".repeat(64)],
      ],
    );
    renderWithProviders(<FrontPagePage />);
    await screen.findByTestId("front-page-no-paper");
    expect(state.runnerSiteFor).not.toHaveBeenCalled();
  });

  describe("the weather's place, in What's in it", () => {
    const somerville = {
      name: "Somerville, Massachusetts, United States",
      latitude: 42.3876,
      longitude: -71.0995,
      fahrenheit: true,
    };
    const where = async () => {
      await openSetting("What's in it");
      return screen.getByTestId("front-page-panel");
    };

    beforeEach(() => {
      state.assistant = "t";
      state.searchPlaces.mockReset().mockResolvedValue([somerville]);
    });

    it("shows the place the schedule holds, with its units", async () => {
      state.schedule = scheduleWith([["param", "place", "Lisboa, Portugal", "38.72", "-9.13", "metric"]]);
      renderWithProviders(<FrontPagePage />);
      const section = await where();
      expect(within(section).getByTestId("front-page-where-place")).toHaveTextContent("Lisboa, Portugal");
      expect(within(section).getByRole("radio", { name: "°C" })).toBeChecked();
      expect(state.searchPlaces).not.toHaveBeenCalled();
    });

    it("the forecast is left out of the public copy until the reader says otherwise, and only that is saved", async () => {
      state.schedule = scheduleWith([
        ["param", "place", "Lisboa, Portugal", "38.72", "-9.13", "metric"],
        ["private", "weather", "topics"],
      ]);
      renderWithProviders(<FrontPagePage />);
      const readers = await openSetting("Who can read it");
      const weather = readers.getByRole("checkbox", { name: "Weather" });
      expect(weather).toBeChecked();
      fireEvent.click(weather);
      press(readers, "Save");
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => { private: string[][] };
      const out = change((state.schedule as { doc: unknown }).doc);
      expect(out.private.find((t) => t[0] === "private")).toEqual(["private", "topics"]);
      expect(out.private.filter((t) => t[0] === "param")).toEqual([
        ["param", "place", "Lisboa, Portugal", "38.72", "-9.13", "metric"],
      ]);
      expect((await openSetting("Who can read it")).getByRole("checkbox", { name: "Weather" })).not.toBeChecked();
    });

    it("a picked place is written to the schedule's private side as the reference app writes it, and stays", async () => {
      state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]]);
      let saved!: (v: unknown) => void;
      state.updateSchedule.mockReturnValue(new Promise((r) => (saved = r)));
      renderWithProviders(<FrontPagePage />);
      const section = await where();
      fireEvent.change(within(section).getByRole("textbox", { name: "City" }), { target: { value: "Somerville" } });
      fireEvent.click(within(section).getByRole("button", { name: "Search" }));
      fireEvent.click(await within(section).findByRole("button", { name: somerville.name }));

      expect(within(section).getByTestId("front-page-where-place")).toHaveTextContent(somerville.name);
      expect(within(section).getByRole("radio", { name: "°F" })).toBeChecked();
      expect(state.updateSchedule).not.toHaveBeenCalled();
      press(within(section), "Save");
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      // The edit is the schedule's own: it changes that one param and leaves the rest.
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => {
        public: string[][];
        private: string[][];
      };
      const doc = (state.schedule as { doc: { public: string[][]; private: string[][] } }).doc;
      const out = change(doc);
      expect(out.public).toEqual([]);
      expect(out.private).toContainEqual(["param", "place", somerville.name, "42.39", "-71.1", "us"]);
      expect(out.private).toContainEqual(["cron", "0 6 * * *", "UTC", "1"]);
      await act(async () => saved({ success: true }));
      expect(await settingRow("What's in it")).toHaveTextContent("weather");
      expect(within(await where()).getByTestId("front-page-where-place")).toHaveTextContent(somerville.name);
    });

    it("when the schedule doesn't take it, says so, and leaving shows what the schedule still holds", async () => {
      state.schedule = scheduleWith([["param", "place", "Lisboa, Portugal", "38.72", "-9.13", "metric"]]);
      state.updateSchedule.mockResolvedValue({ success: false, error: "None of your write relays took the change." });
      renderWithProviders(<FrontPagePage />);
      const section = await where();
      fireEvent.click(within(section).getByRole("button", { name: "Remove" }));
      press(within(section), "Save");
      expect(await within(section).findByRole("alert")).toHaveTextContent(
        "Not saved: None of your write relays took the change.",
      );
      press(within(section), "Back");
      press(within(section), "Don't save");
      expect(within(await where()).getByTestId("front-page-where-place")).toHaveTextContent("Lisboa, Portugal");
    });

    // A print reads the name, topics and teams from the open schedule: until it opens, a paper
    // printed has none of them.
    it("with the account locked, offers to open the settings before Print, and prints only when told to go without", async () => {
      state.schedule = { status: "locked", reveal: vi.fn() };
      state.print.mockReturnValue(new Promise(() => {}));
      renderWithProviders(<FrontPagePage />);
      const panel = await screen.findByTestId("front-page-panel");
      expect(await within(panel).findByTestId("front-page-settings-closed")).toHaveTextContent(
        "Your account is locked on this device, and your paper's settings with it.",
      );
      expect(within(panel).queryByTestId("front-page-print")).toBeNull();
      expect(within(panel).queryByRole("textbox")).toBeNull();
      fireEvent.click(within(panel).getByRole("button", { name: "Open settings" }));
      expect((state.schedule as { reveal: unknown }).reveal).toHaveBeenCalledTimes(1);
      expect(state.print).not.toHaveBeenCalled();

      const anyway = await within(panel).findByRole("button", { name: "Print without them" });
      expect(anyway).toHaveAccessibleDescription("That paper won't have the name, look, topics or teams you chose.");
      fireEvent.click(anyway);
      await waitFor(() => expect(state.print).toHaveBeenCalledTimes(1));
    });

    it.each([
      ["locked", { status: "locked" }],
      ["not opened last time", { status: "failed", error: "Your signer didn't answer." }],
    ])("%s, pressing Your paper is asking for its settings: no second button", async (_name, closed) => {
      const reveal = vi.fn();
      const revealKeys = vi.fn();
      state.schedule = { ...closed, reveal };
      state.keys = { status: "locked", reveal: revealKeys };
      renderWithProviders(<FrontPagePage />);
      await screen.findByTestId("front-page-panel");
      // Open as the page starts: nobody pressed anything yet, so nothing is asked.
      expect(reveal).not.toHaveBeenCalled();
      const toggle = screen.getByTestId("front-page-panel-toggle");
      fireEvent.click(toggle);
      expect(reveal).not.toHaveBeenCalled();
      fireEvent.click(toggle);
      expect(reveal).toHaveBeenCalledTimes(1);
      // The AI key is behind the same lock: one ask opens both.
      expect(revealKeys).toHaveBeenCalledTimes(1);
    });

    it("while the schedule is read, Print waits for it, then prints", async () => {
      state.schedule = { status: "loading" };
      state.print.mockReturnValue(new Promise(() => {}));
      const { rerender } = renderWithProviders(<FrontPagePage />);
      const waiting = await screen.findByRole("button", { name: "Opening your paper's settings" });
      // Everything else is ready by now: it is the schedule alone that Print waits for.
      await screen.findByTestId("front-page-panel");
      expect(waiting).toBeDisabled();
      fireEvent.click(waiting);
      expect(state.print).not.toHaveBeenCalled();

      state.schedule = scheduleWith([["masthead", "The Lisbon Reader"]]);
      rerender(<FrontPagePage />);
      await waitFor(() => expect(screen.getByTestId("front-page-print")).not.toBeDisabled());
      fireEvent.click(screen.getByTestId("front-page-print"));
      await waitFor(() => expect(state.print).toHaveBeenCalledTimes(1));
    });

    it("when the signer didn't open the schedule, offers to try again before Print", async () => {
      const reveal = vi.fn();
      state.schedule = { status: "failed", error: "Your signer didn't answer.", reveal };
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-settings-closed")).toHaveTextContent(
        "Your paper's settings didn't open.",
      );
      expect(screen.queryByTestId("front-page-print")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(reveal).toHaveBeenCalledTimes(1);
      expect(state.print).not.toHaveBeenCalled();
    });

    it.each([
      ["Open settings", { status: "locked" }],
      ["Try again", { status: "failed", error: "Your signer didn't answer." }],
    ])("the second click of a double-click on %s prints nothing and opens nothing", async (_name, closed) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        state.schedule = { ...closed, reveal: vi.fn() };
        state.print.mockReturnValue(new Promise(() => {}));
        const { rerender } = renderWithProviders(<FrontPagePage />);
        await screen.findByRole("button", { name: "Print without them" });
        // Opened between the two clicks: Print and the settings are where the button was.
        state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]]);
        rerender(<FrontPagePage />);
        fireEvent.click(screen.getByTestId("front-page-print"));
        fireEvent.click(await settingRow("Morning paper"));
        expect(state.print).not.toHaveBeenCalled();
        expect(await settingRow("Morning paper")).toBeInTheDocument();

        vi.setSystemTime(Date.now() + 700);
        fireEvent.click(screen.getByTestId("front-page-print"));
        await waitFor(() => expect(state.print).toHaveBeenCalledTimes(1));
      } finally {
        vi.useRealTimers();
      }
    });

    it("says nothing beside Print when the schedule is open, or there is none", async () => {
      renderWithProviders(<FrontPagePage />);
      const panel = await screen.findByTestId("front-page-panel");
      await waitFor(() => expect(within(panel).getByTestId("front-page-print")).not.toBeDisabled());
      expect(within(panel).queryByTestId("front-page-settings-closed")).toBeNull();
    });

    it("the privacy line names who else can read the settings when someone prints for the reader", async () => {
      state.assistant = ASSISTANT;
      state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", ASSISTANT]]);
      const first = renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-privacy")).toHaveTextContent(
        "Only you and your Assistant can read them.",
      );
      first.unmount();
      // A printer that isn't the reader's Assistant is named as the schedule names it.
      state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]], [["p", "c".repeat(64)]]);
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-privacy")).toHaveTextContent(
        "Only you and the key named to print it can read them.",
      );
    });
  });

  describe("what makes the paper the reader's own", () => {
    const at = async (title: string) => {
      await openSetting(title);
      return screen.getByTestId("front-page-panel");
    };
    const named = () => at("Name and look");
    const inside = () => at("What's in it");

    it("shows the name, teams and topics the schedule holds", async () => {
      state.schedule = scheduleWith([
        ["masthead", "The Daily Me"],
        ["teams", "Chicago Bulls"],
        ["topics", "Jazz", "Space"],
      ]);
      renderWithProviders(<FrontPagePage />);
      const name = within(await named());
      expect(name.getByRole("textbox", { name: "Name" })).toHaveValue("The Daily Me");
      press(name, "Back");
      const lists = within(await inside());
      expect(lists.getByRole("button", { name: "Remove Chicago Bulls" })).toBeInTheDocument();
      expect(lists.getByRole("button", { name: "Remove Space" })).toBeInTheDocument();
    });

    it("Save writes a screen's changes as plain tags in one edit, on the private side, and keeps the rest", async () => {
      state.schedule = scheduleWith([
        ["param", "effort", "deep"],
        ["masthead", "The Daily Me"],
        ["teams", "Chicago Bulls"],
      ]);
      renderWithProviders(<FrontPagePage />);
      const lists = within(await inside());
      press(lists, "Remove Chicago Bulls");
      fireEvent.change(lists.getByRole("textbox", { name: "Topics" }), { target: { value: "Jazz" } });
      fireEvent.submit(lists.getByRole("textbox", { name: "Topics" }).closest("form")!);
      expect(state.updateSchedule).not.toHaveBeenCalled();
      press(lists, "Save");
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => {
        public: string[][];
        private: string[][];
      };
      const out = change((state.schedule as { doc: unknown }).doc);
      expect(out.public).toEqual([]);
      expect(out.private).toEqual([
        ["task", "observer"],
        ["param", "effort", "deep"],
        ["masthead", "The Daily Me"],
        ["topics", "Jazz"],
      ]);
      // What was saved is on show.
      expect(await settingRow("What's in it")).toHaveTextContent("1 topic");
    });

    it("shows the look the schedule holds, and Save writes the one picked as its own tag", async () => {
      state.schedule = scheduleWith([["look", "metro"]]);
      renderWithProviders(<FrontPagePage />);
      const section = await named();
      expect(within(section).getByRole("radio", { name: "Metro" })).toBeChecked();
      fireEvent.click(within(section).getByRole("radio", { name: "Funnies" }));
      fireEvent.click(within(section).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => { private: string[][] };
      expect(change((state.schedule as { doc: unknown }).doc).private).toEqual([
        ["task", "observer"],
        ["look", "funnies"],
      ]);
      expect(await settingRow("Name and look")).toHaveTextContent(/^Name and look.+, Funnies$/);
    });

    it("on a phone, previews today's paper in a look over the sheet, and closing it leaves the sheet open", async () => {
      const width = window.innerWidth;
      window.innerWidth = 390;
      try {
        sessionStorage.setItem(
          `frontPage:last:${"a".repeat(64)}`,
          JSON.stringify({
            html: `<!doctype html><html><head><title>The Daily Me</title></head><body><h1>The Daily Me</h1><p>All night.</p><aside data-personal="weather"><p>Clear sky.</p></aside></body></html>`,
            code: "4F2A9C",
            model: "m",
            printedAt: Date.now(),
            events: 1,
            quotes: 1,
            rounds: 1,
            usage: null,
            changes: [],
            published: true,
          }),
        );
        state.schedule = scheduleWith([["look", "metro"]]);
        renderWithProviders(<FrontPagePage />);
        await screen.findByTestId("front-page-frame");
        if (!screen.queryByTestId("front-page-panel")) fireEvent.click(screen.getByTestId("front-page-panel-toggle"));
        const section = await named();
        fireEvent.click(within(section).getByRole("button", { name: "Preview your paper" }));
        const preview = await screen.findByRole("dialog", { name: "Your paper in Metro" });
        const shown = (await within(preview).findByTitle("Your paper in Metro")).getAttribute("srcdoc");
        expect(shown).toContain("All night.");
        // The weather is private until the reader says otherwise, so it isn't in what people would see.
        expect(shown).not.toContain("Clear sky.");
        fireEvent.click(within(preview).getByRole("button", { name: "Close" }));
        await waitFor(() => expect(screen.queryByRole("dialog", { name: "Your paper in Metro" })).toBeNull());
        expect(screen.getByTestId("front-page-panel-toggle")).toHaveAttribute("aria-expanded", "true");
      } finally {
        window.innerWidth = width;
        sessionStorage.clear();
      }
    });

    it("shows the outlets the schedule holds, and saves one the reader adds as its own tag on the private side", async () => {
      state.schedule = scheduleWith([
        ["teams", "Chicago Bulls"],
        ["outlet", "theguardian.com", "The Guardian"],
      ]);
      renderWithProviders(<FrontPagePage />);
      const section = await inside();
      expect(within(section).getByRole("button", { name: "Remove The Guardian" })).toBeInTheDocument();
      fireEvent.change(within(section).getByRole("textbox", { name: "Outlets" }), { target: { value: "npr.org" } });
      fireEvent.submit(within(section).getByRole("textbox", { name: "Outlets" }).closest("form")!);
      fireEvent.click(within(section).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => {
        public: string[][];
        private: string[][];
      };
      const out = change((state.schedule as { doc: unknown }).doc);
      expect(out.public).toEqual([]);
      expect(out.private).toEqual([
        ["task", "observer"],
        ["teams", "Chicago Bulls"],
        ["outlet", "theguardian.com", "The Guardian"],
        ["outlet", "npr.org", "npr.org"],
      ]);
    });

    it("a reader's first outlet starts out of the public copy, whatever they chose for the rest, and says so", async () => {
      state.schedule = scheduleWith([["private", "teams"]]);
      renderWithProviders(<FrontPagePage />);
      const lists = within(await inside());
      fireEvent.change(lists.getByRole("textbox", { name: "Outlets" }), { target: { value: "npr.org" } });
      fireEvent.submit(lists.getByRole("textbox", { name: "Outlets" }).closest("form")!);
      expect(lists.getByTestId("front-page-first-outlet")).toHaveTextContent("Only you will see this section");
      press(lists, "Save");
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => { private: string[][] };
      const out = change((state.schedule as { doc: unknown }).doc);
      expect(out.private.find((t) => t[0] === "private")).toEqual(["private", "teams", "outlets"]);
    });

    it("a tagline is saved with the rest, as the schedule's `motto`", async () => {
      state.schedule = scheduleWith([["masthead", "The Daily Me"]]);
      renderWithProviders(<FrontPagePage />);
      const section = await named();
      fireEvent.change(within(section).getByRole("textbox", { name: "Tagline" }), {
        target: { value: "News from the people I trust" },
      });
      fireEvent.click(within(section).getByRole("button", { name: "Save" }));
      await waitFor(() => expect(state.updateSchedule).toHaveBeenCalledTimes(1));
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => { private: string[][] };
      const out = change((state.schedule as { doc: unknown }).doc);
      expect(out.private.find((t) => t[0] === "motto")).toEqual(["motto", "News from the people I trust"]);
      expect(out.private.find((t) => t[0] === "masthead")).toEqual(["masthead", "The Daily Me"]);
    });

    it("a save some write relays never take says where it is, and names them", async () => {
      state.schedule = scheduleWith([["masthead", "The Daily Me"]]);
      state.updateSchedule.mockResolvedValue({
        success: true,
        accepted: 3,
        total: 5,
        refusing: ["wss://profiles.example/", "wss://members.example/"],
      });
      renderWithProviders(<FrontPagePage />);
      const section = await named();
      expect(screen.queryByTestId("front-page-relays-note")).not.toBeInTheDocument();
      fireEvent.change(within(section).getByRole("textbox", { name: "Name" }), {
        target: { value: "The Morning Me" },
      });
      fireEvent.click(within(section).getByRole("button", { name: "Save" }));
      expect(await screen.findByTestId("front-page-relays-note")).toHaveTextContent(
        "Saved to 3 of your 5 write relays. 2 of them don't take this kind of event: profiles.example, members.example.",
      );
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("a save the schedule didn't take says so and keeps the draft", async () => {
      state.schedule = scheduleWith([["masthead", "The Daily Me"]]);
      state.updateSchedule.mockResolvedValue({ success: false, error: "None of your write relays took the change." });
      renderWithProviders(<FrontPagePage />);
      const section = await named();
      fireEvent.change(within(section).getByRole("textbox", { name: "Name" }), {
        target: { value: "The Morning Me" },
      });
      fireEvent.click(within(section).getByRole("button", { name: "Save" }));
      expect(await within(section).findByRole("alert")).toHaveTextContent("Not saved");
      expect(within(section).getByRole("textbox", { name: "Name" })).toHaveValue("The Morning Me");
    });
  });

  describe("the first-run questions", () => {
    beforeEach(() => {
      state.firstRunSeen = false;
      state.markFirstRunSeen.mockReset();
      state.schedule = { status: "none" };
    });
    afterEach(() => {
      state.firstRunSeen = true;
    });

    it("a reader with no schedule and no papers is asked them in place of the page", async () => {
      renderWithProviders(<FrontPagePage />);
      const run = await screen.findByTestId("front-page-first-run");
      expect(within(run).getByRole("heading", { level: 1 })).toHaveTextContent("Where are you?");
      expect(screen.queryByTestId("front-page-panel-toggle")).toBeNull();
      expect(screen.queryByTestId("front-page-panel")).toBeNull();
      expect(state.updateSchedule).not.toHaveBeenCalled();
    });

    it("nobody else is: a reader past them, one with a schedule, a locked one, or one with papers", async () => {
      state.firstRunSeen = true;
      const seen = renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-empty")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-first-run")).toBeNull();
      seen.unmount();

      state.firstRunSeen = false;
      state.schedule = scheduleWith([["cron", "0 6 * * *", "UTC", "1"]]);
      const scheduled = renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-empty")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-first-run")).toBeNull();
      scheduled.unmount();

      state.schedule = { status: "locked" };
      const locked = renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-empty")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-first-run")).toBeNull();
      locked.unmount();

      state.schedule = { status: "none" };
      state.site = siteWith([todayEntry("b")]);
      state.fetchBlob.mockResolvedValue(new TextEncoder().encode("<html><body>today</body></html>"));
      renderWithProviders(<FrontPagePage />);
      expect(await screen.findByTestId("front-page-today")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-first-run")).toBeNull();
    });

    it("Skip setup leaves them for the page, writes nothing, and they aren't asked again", async () => {
      renderWithProviders(<FrontPagePage />);
      fireEvent.click(
        within(await screen.findByTestId("front-page-first-run")).getByRole("button", { name: "Skip setup" }),
      );
      expect(await screen.findByTestId("front-page-empty")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-first-run")).toBeNull();
      expect(state.markFirstRunSeen).toHaveBeenCalledWith("a".repeat(64));
      expect(state.updateSchedule).not.toHaveBeenCalled();
    });

    it("Found my paper writes every answer in one edit, says so, and then gives way to the page", async () => {
      state.updateSchedule.mockImplementation(async () => {
        // The schedule now exists: the summary still gets its moment.
        state.schedule = scheduleWith([["cron", "30 7 * * *", "UTC", "1"]]);
        return { success: true };
      });
      renderWithProviders(<FrontPagePage />);
      const run = await screen.findByTestId("front-page-first-run");
      const next = () => fireEvent.click(within(run).getByRole("button", { name: "Next" }));
      next();
      fireEvent.change(within(run).getByRole("textbox", { name: "Teams" }), { target: { value: "Chicago Bulls" } });
      fireEvent.click(within(run).getByRole("button", { name: "Add" }));
      next();
      next();
      fireEvent.click(within(run).getByRole("radio", { name: /My devices/ }));
      next();
      fireEvent.change(within(run).getByLabelText("Every morning at"), { target: { value: "07:30" } });
      next();
      fireEvent.change(within(run).getByRole("textbox", { name: "Paper's name" }), {
        target: { value: "The Daily Me" },
      });
      fireEvent.click(within(run).getByRole("button", { name: "Found my paper" }));

      await waitFor(() =>
        expect(within(run).getByRole("heading", { level: 1 })).toHaveTextContent("Your paper is set."),
      );
      expect(state.updateSchedule).toHaveBeenCalledTimes(1);
      const change = state.updateSchedule.mock.calls[0][0] as (doc: unknown) => {
        public: string[][];
        private: string[][];
      };
      const out = change({ public: [], private: [["task", "observer"], ["paused"]] });
      expect(out.public).toEqual([]);
      expect(out.private).toContainEqual(["teams", "Chicago Bulls"]);
      expect(out.private).toContainEqual(["masthead", "The Daily Me"]);
      expect(out.private.find((t) => t[0] === "cron")?.slice(0, 2)).toEqual(["cron", "30 7 * * *"]);
      expect(out.private.some((t) => t[0] === "paused")).toBe(false);
      expect(state.markFirstRunSeen).toHaveBeenCalledWith("a".repeat(64));

      fireEvent.click(within(run).getByRole("button", { name: "Go to your paper" }));
      expect(await screen.findByTestId("front-page-empty")).toBeInTheDocument();
      expect(screen.queryByTestId("front-page-first-run")).toBeNull();
    });

    it("a founding the schedule didn't take keeps the questions and is not marked done", async () => {
      state.updateSchedule.mockResolvedValue({ success: false, error: "None of your write relays took the change." });
      renderWithProviders(<FrontPagePage />);
      const run = await screen.findByTestId("front-page-first-run");
      for (let i = 0; i < 5; i++) fireEvent.click(within(run).getByRole("button", { name: "Next" }));
      fireEvent.click(within(run).getByRole("button", { name: "Found my paper" }));
      expect(await within(run).findByRole("alert")).toHaveTextContent("Not saved");
      expect(state.markFirstRunSeen).not.toHaveBeenCalled();
    });
  });
});
