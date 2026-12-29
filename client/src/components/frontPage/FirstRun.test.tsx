import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { FIRST_ANSWERS } from "@/lib/frontPage/firstRun";
import { FirstRun } from "./FirstRun";

const state = vi.hoisted(() => ({
  noticeSeen: false,
  accept: vi.fn(),
  search: vi.fn(),
  checked: vi.fn(),
}));
// observer-service's fallback writer, on or off for this deployment (VITE_FEATURE_OBSERVER_FALLBACK).
const features = vi.hoisted(() => ({ observerFallback: false }));
vi.mock("@/config/featureFlags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/featureFlags")>()),
  FEATURES: features,
}));
vi.mock("@/services/interestCheck", () => ({
  checkReaderInterest: (...args: unknown[]) => state.checked(...args),
}));
vi.mock("@/services/observerPlace", () => ({ searchPlaces: (...args: unknown[]) => state.search(...args) }));
vi.mock("@/services/printJob", () => ({
  observerNoticeSeen: () => state.noticeSeen,
  acceptObserverNotice: (pubkey: string) => {
    state.accept(pubkey);
    state.noticeSeen = true;
  },
}));

const offered = vi.hoisted(() => ({
  suggest: undefined as ((text: string) => { name: string; line?: string }[]) | undefined,
  listed: undefined as ((name: string) => boolean) | undefined,
}));
vi.mock("@/hooks/useTeamSuggestions", () => ({
  useTeamSuggestions: () => offered.suggest,
  useTeamListed: () => offered.listed,
}));

const READER = "a".repeat(64);
const ASSISTANT = "b".repeat(64);
const lisbon = { name: "Lisbon, Portugal", latitude: 38.72509, longitude: -9.1498, fahrenheit: false };

const show = (props: Partial<Parameters<typeof FirstRun>[0]> = {}) => {
  const onFound = vi.fn().mockResolvedValue({ ok: true });
  const onSkip = vi.fn();
  const onDone = vi.fn();
  render(<FirstRun reader={READER} assistant={null} onFound={onFound} onSkip={onSkip} onDone={onDone} {...props} />);
  return { onFound, onSkip, onDone };
};
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const next = () => fireEvent.click(screen.getByRole("button", { name: "Next" }));
const to = (n: number) => {
  for (let i = 0; i < n; i++) next();
};
const addTo = (label: string, text: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
};

describe("FirstRun (the questions before a reader's first paper)", () => {
  beforeEach(() => {
    state.checked.mockReset().mockResolvedValue({ state: "unknown" });
    state.noticeSeen = false;
    features.observerFallback = false;
    state.accept.mockReset();
    state.search.mockReset().mockResolvedValue([lisbon]);
  });

  it("asks one question a screen, in order, and Back returns with the answers kept", () => {
    show();
    expect(screen.getByRole("navigation", { name: "Step 1 of 6" })).toBeInTheDocument();
    expect(title()).toBe("Where are you?");
    next();
    expect(title()).toBe("Which teams do you follow?");
    addTo("Teams", "Chicago Bulls");
    next();
    expect(title()).toBe("What do you love reading about?");
    next();
    expect(title()).toBe("Who prints it?");
    next();
    expect(title()).toBe("Who can read it?");
    next();
    expect(title()).toBe("What is your paper called?");
    expect(screen.getByRole("navigation", { name: "Step 6 of 6" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.getByRole("button", { name: "Found my paper" })).toBeInTheDocument();
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(title()).toBe("Which teams do you follow?");
    expect(screen.getByRole("button", { name: "Remove Chicago Bulls" })).toBeInTheDocument();
  });

  it("can be left at any point, and leaving writes nothing", () => {
    const { onFound, onSkip } = show();
    next();
    fireEvent.click(screen.getByRole("button", { name: "Skip setup" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onFound).not.toHaveBeenCalled();
  });

  it("without an Assistant, the paper prints on the reader's devices or when they ask, and asking sets no time", () => {
    show();
    to(3);
    const who = screen.getByRole("radiogroup", { name: "Who prints it?" });
    expect(
      within(who)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("value")),
    ).toEqual(["devices", "ask"]);
    expect(within(who).getByRole("radio", { name: /Only when I ask/ })).toBeChecked();
    next();
    expect(title()).toBe("Who can read it?");
    expect(screen.queryByLabelText("Every morning at")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(within(screen.getByRole("radiogroup")).getByRole("radio", { name: /My devices/ }));
    next();
    expect(title()).toBe("When, and who can read it?");
    expect(screen.getByLabelText("Every morning at")).toHaveValue(FIRST_ANSWERS.time);
  });

  it("naming the Assistant waits for the reader's yes to a public Observer", () => {
    show({ assistant: ASSISTANT });
    to(3);
    const who = screen.getByRole("radiogroup", { name: "Who prints it?" });
    expect(
      within(who)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("value")),
    ).toEqual(["assistant", "devices", "ask"]);
    expect(within(who).getByRole("radio", { name: /Only when I ask/ })).toBeChecked();
    fireEvent.click(within(who).getByRole("radio", { name: /My Brainstorm Assistant/ }));
    const notice = screen.getByRole("group", { name: "Your Observer is public" });
    expect(notice).toHaveTextContent("Your Assistant publishes your Observer.");
    expect(within(who).getByRole("radio", { name: /My Brainstorm Assistant/ })).not.toBeChecked();
    fireEvent.click(within(notice).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("group", { name: "Your Observer is public" })).toBeNull();
    expect(state.accept).not.toHaveBeenCalled();
    expect(within(who).getByRole("radio", { name: /Only when I ask/ })).toBeChecked();

    fireEvent.click(within(who).getByRole("radio", { name: /My Brainstorm Assistant/ }));
    fireEvent.click(screen.getByRole("button", { name: "Let it print" }));
    expect(state.accept).toHaveBeenCalledWith(READER);
    expect(within(who).getByRole("radio", { name: /My Brainstorm Assistant/ })).toBeChecked();
    // It prints with the reader's keys: the step says so.
    expect(screen.getByTestId("first-run-keys")).toHaveTextContent(
      "It prints with keys you give it, and each morning's paper is billed to them.",
    );
  });

  describe("where Brainstorm AI can write the scheduled paper", () => {
    beforeEach(() => {
      features.observerFallback = true;
    });
    const setup = () => screen.getByTestId("first-run-default");

    it("starts on the Assistant and Brainstorm AI, and waits for the reader's yes to a public Observer", async () => {
      const { onFound } = show({ assistant: ASSISTANT });
      to(3);
      expect(setup()).toHaveTextContent("My Brainstorm Assistant");
      expect(setup()).toHaveTextContent("Brainstorm AI");
      expect(setup()).toHaveTextContent("counted against your plan");
      expect(screen.queryByRole("radiogroup")).toBeNull();
      // The yes is the way on: nothing is taken for granted by pressing Next.
      const notice = screen.getByRole("group", { name: "Your Observer is public" });
      expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
      expect(state.accept).not.toHaveBeenCalled();

      fireEvent.click(within(notice).getByRole("button", { name: "Let it print" }));
      expect(state.accept).toHaveBeenCalledWith(READER);
      expect(screen.queryByRole("group", { name: "Your Observer is public" })).toBeNull();
      expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
      next();
      expect(title()).toBe("When, and who can read it?");
      next();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Found my paper" })));
      expect(onFound).toHaveBeenCalledWith(expect.objectContaining({ printer: "assistant", writer: "house" }));
      expect(screen.getByTestId("first-run-summary")).toHaveTextContent(
        "written by Brainstorm AI and printed by your Assistant.",
      );
    });

    it("Not now names nobody, and shows the other ways to print", async () => {
      const { onFound } = show({ assistant: ASSISTANT });
      to(3);
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      expect(state.accept).not.toHaveBeenCalled();
      const who = screen.getByRole("radiogroup", { name: "Who prints it?" });
      expect(within(who).getByRole("radio", { name: /Only when I ask/ })).toBeChecked();
      next();
      next();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Found my paper" })));
      expect(onFound).toHaveBeenCalledWith(expect.objectContaining({ printer: "ask" }));
    });

    it("leaving the question unanswered names nobody, and it is still asked on the way back", () => {
      show({ assistant: ASSISTANT });
      to(3);
      fireEvent.click(screen.getByRole("button", { name: "When" }));
      expect(title()).toBe("Who can read it?");
      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByRole("group", { name: "Your Observer is public" })).toBeInTheDocument();
    });

    it("who prints is behind Change", () => {
      show({ assistant: ASSISTANT });
      to(3);
      fireEvent.click(screen.getByRole("button", { name: "Change who prints" }));
      const who = screen.getByRole("radiogroup", { name: "Who prints it?" });
      fireEvent.click(within(who).getByRole("radio", { name: /My devices/ }));
      expect(screen.queryByTestId("first-run-writer")).toBeNull();
      next();
      expect(title()).toBe("When, and who can read it?");
    });

    it("who writes is behind Change: a model of the reader's own, whose key is given after", async () => {
      state.noticeSeen = true;
      const { onFound } = show({ assistant: ASSISTANT });
      to(3);
      fireEvent.click(screen.getByRole("button", { name: "Change who writes" }));
      const writes = screen.getByRole("radiogroup", { name: "Who writes it?" });
      expect(within(writes).getByRole("radio", { name: /Brainstorm AI/ })).toBeChecked();
      fireEvent.click(within(writes).getByRole("radio", { name: /My own model/ }));
      next();
      next();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Found my paper" })));
      expect(onFound).toHaveBeenCalledWith(expect.objectContaining({ printer: "assistant", writer: "own" }));
      // Leaving for Settings mid-way would lose the answers: the way there is on the last screen.
      expect(screen.getByRole("link", { name: "Give your Assistant a key" })).toHaveAttribute(
        "href",
        "/settings?tab=assistants&view=ai",
      );
    });

    it("a reader who already said yes is asked nothing: Next goes on", () => {
      state.noticeSeen = true;
      show({ assistant: ASSISTANT });
      to(3);
      expect(setup()).toBeInTheDocument();
      expect(screen.queryByRole("group", { name: "Your Observer is public" })).toBeNull();
      next();
      expect(title()).toBe("When, and who can read it?");
    });

    it("without an Assistant there is no such start", () => {
      show();
      to(3);
      expect(screen.queryByTestId("first-run-default")).toBeNull();
      expect(screen.getByRole("radio", { name: /Only when I ask/ })).toBeChecked();
    });
  });

  it("a reader who already said yes starts with their Assistant", () => {
    state.noticeSeen = true;
    show({ assistant: ASSISTANT });
    to(3);
    expect(screen.getByRole("radio", { name: /My Brainstorm Assistant/ })).toBeChecked();
  });

  it("founds the paper with every answer in one go, then says what was set", async () => {
    let took!: (v: unknown) => void;
    const onFound = vi.fn().mockReturnValue(new Promise((r) => (took = r)));
    const { onDone } = show({ onFound });
    fireEvent.change(screen.getByRole("textbox", { name: "City" }), { target: { value: "Lisbon" } });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    fireEvent.click(await screen.findByRole("button", { name: lisbon.name }));
    next();
    addTo("Teams", "Chicago Bulls");
    next();
    fireEvent.click(within(screen.getByRole("group", { name: "Ideas" })).getByRole("button", { name: "Space" }));
    next();
    fireEvent.click(screen.getByRole("radio", { name: /My devices/ }));
    next();
    fireEvent.change(screen.getByLabelText("Every morning at"), { target: { value: "07:30" } });
    fireEvent.click(screen.getByRole("switch", { name: /Publish each paper/ }));
    next();
    fireEvent.change(screen.getByRole("textbox", { name: "Paper's name" }), { target: { value: "The Daily Me" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Tagline" }), {
      target: { value: "News from the people I trust" },
    });
    // The nameplate shows both as they will print.
    expect(screen.getByTestId("front-page-nameplate")).toHaveTextContent("The Daily Me");
    expect(screen.getByTestId("front-page-nameplate")).toHaveTextContent("News from the people I trust");
    expect(onFound).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Found my paper" }));
    expect(onFound).toHaveBeenCalledTimes(1);
    expect(onFound).toHaveBeenCalledWith({
      place: lisbon,
      teams: ["Chicago Bulls"],
      topics: ["Space"],
      printer: "devices",
      writer: "own",
      time: "07:30",
      publish: false,
      name: "The Daily Me",
      motto: "News from the people I trust",
    });
    // One signature is out: nothing else can be pressed into it.
    expect(screen.getByRole("button", { name: /Founding/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    await act(async () => took({ ok: true }));
    expect(title()).toBe("Your paper is set.");
    expect(screen.getByTestId("first-run-summary")).toHaveTextContent("printed by your devices");
    fireEvent.click(screen.getByRole("button", { name: "Go to your paper" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("when the schedule doesn't take it, says why and keeps the answers to try again", async () => {
    const onFound = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "None of your write relays took the change." })
      .mockResolvedValueOnce({ ok: false, error: null })
      .mockResolvedValueOnce({ ok: true });
    show({ onFound });
    to(5);
    fireEvent.change(screen.getByRole("textbox", { name: "Paper's name" }), { target: { value: "The Daily Me" } });
    fireEvent.click(screen.getByRole("button", { name: "Found my paper" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: None of your write relays took the change.");
    expect(title()).toBe("What is your paper called?");
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toHaveValue("The Daily Me");
    // A signature the reader turned down is no error: the question just stays.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Found my paper" })));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(title()).toBe("What is your paper called?");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Found my paper" })));
    expect(title()).toBe("Your paper is set.");
  });

  it("sketches the paper as it is answered, and says which prints use the answers", () => {
    show();
    const sketch = screen.getByRole("figure", { name: "A sketch of your paper" });
    expect(within(sketch).getByTestId("first-run-sketch-name")).toHaveTextContent("The Nostr Observer");
    expect(sketch).toHaveTextContent("A sketch of where your answers go in a paper you print here.");
    expect(sketch).toHaveTextContent("Your Assistant and Amethyst don't use teams, topics or a name of your own yet.");
    next();
    addTo("Teams", "Chicago Bulls");
    expect(within(sketch).getByTestId("first-run-sketch-teams")).toHaveTextContent("Chicago Bulls");
    expect(screen.getByRole("heading", { level: 1 }).nextElementSibling).toHaveTextContent(
      "Your paper has a box for what the people you trust said about them.",
    );
    expect(screen.getByTestId("first-run-not-yet")).toHaveTextContent(
      "Papers you print here use this, so it shows in a paper you publish. Your Assistant and Amethyst don't use it yet.",
    );
    to(4);
    fireEvent.change(screen.getByRole("textbox", { name: "Paper's name" }), { target: { value: "The Daily Me" } });
    expect(within(sketch).getByTestId("first-run-sketch-name")).toHaveTextContent("The Daily Me");
  });

  it("checks a team as it is added, and warns about one nobody wrote about without holding the reader up", async () => {
    state.checked.mockImplementation(async (_reader: string, name: string) =>
      name === "Chicago Bul" ? { state: "quiet" } : { state: "found", posts: 12 },
    );
    show();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    addTo("Teams", "Chicago Bul");
    expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
      "Nothing about Chicago Bul from the people you trust this week.",
    );
    expect(state.checked.mock.calls[0].slice(0, 2)).toEqual([READER, "Chicago Bul"]);
    // A warning, not a gate.
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  it("does not question the spelling of a quiet team the Sports Teams list holds", async () => {
    state.checked.mockResolvedValue({ state: "quiet" });
    offered.listed = (name) => name === "Borussia Dortmund";
    try {
      show();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      addTo("Teams", "Borussia Dortmund");
      const warning = await screen.findByTestId("list-field-quiet");
      expect(warning.textContent).toBe(
        "Nothing about Borussia Dortmund from the people you trust this week. Keep it if it's just been quiet.",
      );
    } finally {
      offered.listed = undefined;
    }
  });

  it("offers teams from the Sports Teams list on the teams question, and adds the one pressed", () => {
    offered.suggest = (text) => (text ? [{ name: "Borussia Dortmund", line: "Football · Germany" }] : []);
    try {
      show();
      next();
      fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "bor" } });
      fireEvent.click(within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button"));
      expect(screen.getByRole("button", { name: "Remove Borussia Dortmund" })).toBeInTheDocument();
      next();
      fireEvent.change(screen.getByRole("textbox", { name: "Topics" }), { target: { value: "bor" } });
      expect(screen.queryByRole("group", { name: "Suggestions" })).toBeNull();
    } finally {
      offered.suggest = undefined;
    }
  });
});
