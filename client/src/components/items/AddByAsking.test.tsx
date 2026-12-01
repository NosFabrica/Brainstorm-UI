/**
 * Adding to a list by asking: an admin says what to add, the model drafts it,
 * the item's own page shows what it would be, and nothing is signed until the
 * admin presses the button that says so.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NostrEvent } from "nostr-tools";
import { renderWithProviders } from "@/test/utils";
import { resolveConcept, type HeaderEvent } from "@/lib/conceptResolution";
import type { ModelReply } from "@/lib/addAgent";

const { CURATOR, HOUSE, ME, state, publish } = vi.hoisted(() => ({
  CURATOR: "b83a28b7e4e5d20bd960c5faeb6625f95529166b8bdb045d42634a2f35919450",
  HOUSE: "be7bf5de068c1d842ed34a7c270507ec940f5ea51671cfd062a95e9d09420d0a",
  ME: "1".repeat(64),
  state: {
    admin: true,
    defs: null as unknown,
    replies: [] as unknown[],
    items: [] as unknown[],
    exists: true as boolean | null,
    facts: null as { name: string | null } | null,
    keys: [] as unknown[],
    asked: [] as unknown[],
  },
  publish: vi.fn(),
}));

vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () => ({ pubkey: ME, isAdmin: state.admin }),
}));
vi.mock("@/hooks/useListDefinitions", () => ({ useListDefinitions: () => state.defs }));
vi.mock("@/hooks/useLinkTemplates", () => ({ useLinkTemplates: () => ({ data: new Map() }) }));
vi.mock("@/services/lists", () => ({ publishListEvent: (t: unknown) => publish(t) }));
vi.mock("@/services/addModel", () => ({
  chatCompletionsModel: (key: unknown) => {
    state.keys.push(key);
    return async (request: unknown) => {
      state.asked.push(structuredClone(request));
      return state.replies.shift();
    };
  },
}));
vi.mock("@/services/dictionary", async (original) => ({
  ...(await original<typeof import("@/services/dictionary")>()),
  loadConceptItems: async () => state.items,
}));
vi.mock("@/services/github", () => ({
  githubAccountExists: async () => state.exists,
  fetchGitHubAccount: async () => state.facts,
}));
// The item's own page, stood in for: it says which item it was handed.
vi.mock("@/components/items/itemViews", () => ({
  tierThreeFor: () =>
    function Page({ event }: { event: { tags: string[][] } }) {
      return <p data-testid="its-own-page">{event.tags.find((t) => t[0] === "github-username")?.[1]}</p>;
    },
}));

import { AddByAsking } from "./AddByAsking";

const COMMUNITY = `39998:${CURATOR}:github-accounts`;
const header = (pubkey: string, d: string, tags: string[][]): HeaderEvent => ({
  id: pubkey.slice(0, 8).padEnd(64, "0"),
  pubkey,
  kind: 39998,
  created_at: 1,
  tags: [["d", d], ["names", "GitHub account", "GitHub accounts"], ["required", "github-username"], ...tags],
});
const community = header(CURATOR, "github-accounts", [["b", COMMUNITY, "pointer"]]);
const houseCopy = header(HOUSE, "github-accounts", [
  ["optional", "description"],
  ["b", COMMUNITY, "pointer"],
]);

const drafts = (values: Record<string, string>): ModelReply => ({
  text: null,
  toolCalls: [{ id: "call-1", name: "draft_item", input: { values } }],
});
const says = (text: string): ModelReply => ({ text, toolCalls: [] });

async function ask(text: string) {
  const user = userEvent.setup();
  await user.click(screen.getByTestId("add-by-asking-open"));
  await user.type(screen.getByTestId("add-by-asking-model"), "some-model");
  await user.type(screen.getByTestId("add-by-asking-key"), "sk-test");
  await user.type(screen.getByTestId("add-by-asking-input"), text);
  await user.click(screen.getByTestId("add-by-asking-send"));
  return user;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
  sessionStorage.clear();
  publish.mockReset();
  publish.mockImplementation(async (t: { tags: string[][] }) => ({ ...t, id: "f".repeat(64), pubkey: ME, sig: "" }));
  state.admin = true;
  state.replies = [];
  state.items = [];
  state.exists = true;
  state.facts = null;
  state.keys = [];
  state.asked = [];
  state.defs = {
    governing: "house",
    settled: true,
    definitions: [
      { source: "community", resolved: resolveConcept({ community, communityCoordinate: COMMUNITY })! },
      { source: "house", resolved: resolveConcept({ community, communityCoordinate: COMMUNITY, house: houseCopy })! },
    ],
  };
});

describe("AddByAsking", () => {
  it("is an admin's, for now", () => {
    state.admin = false;
    renderWithProviders(<AddByAsking header={community as NostrEvent} />);
    expect(screen.queryByTestId("add-by-asking")).toBeNull();
  });

  it("is on the lists it has been made ready for, and no others", () => {
    const places = header(CURATOR, "food-and-drink-places", []);
    renderWithProviders(<AddByAsking header={places as NostrEvent} />);
    expect(screen.queryByTestId("add-by-asking")).toBeNull();
  });

  it("waits for a model and a key before anything can be sent", async () => {
    renderWithProviders(<AddByAsking header={community as NostrEvent} />);
    const user = userEvent.setup();
    await user.click(screen.getByTestId("add-by-asking-open"));
    await user.type(screen.getByTestId("add-by-asking-input"), "add octocat");
    expect(screen.getByTestId("add-by-asking-send")).toBeDisabled();
  });

  it("shows the drafted item as its own page, and signs nothing until Publish is pressed", async () => {
    state.replies = [drafts({ "github-username": "octocat", description: "GitHub's mascot" }), says("Here's octocat.")];
    renderWithProviders(<AddByAsking header={community as NostrEvent} />);
    const user = await ask("add octocat, GitHub's mascot");

    expect(await screen.findByText("Here's octocat.")).toBeInTheDocument();
    expect(await screen.findByTestId("its-own-page")).toHaveTextContent("octocat");
    // The key went to the model's connection and nowhere else.
    expect(state.keys).toEqual([{ url: "https://openrouter.ai/api/v1", key: "sk-test", model: "some-model" }]);
    expect(publish).not.toHaveBeenCalled();

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0]).toMatchObject({
      kind: 39999,
      tags: expect.arrayContaining([
        ["z", COMMUNITY],
        ["github-username", "octocat"],
        ["description", "GitHub's mascot"],
      ]),
    });
    expect(await screen.findByTestId("add-by-asking-added")).toBeInTheDocument();
  });

  it("points at the item that's already there, with nothing to publish", async () => {
    state.items = [
      {
        id: "a".repeat(64),
        pubkey: ME,
        kind: 39999,
        created_at: 1,
        content: "",
        tags: [
          ["d", "x"],
          ["z", COMMUNITY],
          ["github-username", "Octocat"],
        ],
      },
    ];
    state.replies = [drafts({ "github-username": "octocat" }), says("octocat is already on the list.")];
    renderWithProviders(<AddByAsking header={community as NostrEvent} />);
    await ask("add octocat");

    expect(await screen.findByTestId("add-by-asking-listed")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    expect(screen.queryByTestId("its-own-page")).toBeNull();
  });

  it("keeps a draft on screen while other things are asked, until it's published or discarded", async () => {
    state.items = [
      {
        id: "a".repeat(64),
        pubkey: ME,
        kind: 39999,
        created_at: 1,
        content: "",
        tags: [
          ["d", "x"],
          ["z", COMMUNITY],
          ["github-username", "torvalds"],
        ],
      },
    ];
    state.replies = [
      drafts({ "github-username": "octocat" }),
      says("Here's octocat."),
      drafts({ "github-username": "torvalds" }),
      says("torvalds is already on the list."),
    ];
    renderWithProviders(<AddByAsking header={community} />);
    const user = await ask("add octocat");
    expect(await screen.findByTestId("its-own-page")).toHaveTextContent("octocat");

    await user.type(screen.getByTestId("add-by-asking-input"), "add torvalds");
    await user.click(screen.getByTestId("add-by-asking-send"));
    expect(await screen.findByTestId("add-by-asking-listed")).toBeInTheDocument();
    // The draft made earlier is still there to publish.
    expect(screen.getByTestId("its-own-page")).toHaveTextContent("octocat");
    expect(screen.getByTestId("add-by-asking-publish")).toBeInTheDocument();

    await user.click(screen.getByTestId("add-by-asking-discard"));
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("reads the handle out of however it was written, and describes the account by the name GitHub has for it", async () => {
    state.facts = { name: "The Octocat" };
    state.replies = [drafts({ "github-username": "https://github.com/octocat" }), says("Drafted octocat.")];
    renderWithProviders(<AddByAsking header={community} />);
    const user = await ask("add https://github.com/octocat");

    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toEqual(
      expect.arrayContaining([
        ["github-username", "octocat"],
        ["description", "The Octocat"],
      ]),
    );
  });

  it("carries a field the house's copy declares though the reader's own definition doesn't", async () => {
    // This reader sees the list as the community wrote it: the handle alone.
    (state.defs as { governing: string }).governing = "community";
    state.facts = { name: "The Octocat" };
    state.replies = [drafts({ "github-username": "octocat" }), says("Drafted octocat.")];
    renderWithProviders(<AddByAsking header={community} />);
    const user = await ask("add octocat");

    await user.click(await screen.findByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toContainEqual(["description", "The Octocat"]);
  });

  it("keeps the key for the life of the tab in a development build, so a reload doesn't ask for it again", async () => {
    state.replies = [says("Which account do you mean?")];
    const first = renderWithProviders(<AddByAsking header={community} />);
    await ask("add someone");
    await screen.findByText("Which account do you mean?");
    first.unmount();

    renderWithProviders(<AddByAsking header={community} />);
    await userEvent.setup().click(screen.getByTestId("add-by-asking-open"));
    expect(screen.getByTestId("add-by-asking-key")).toHaveValue("sk-test");
    // The tab's own storage, gone when the tab closes: never the storage that outlives it.
    expect(JSON.stringify({ ...localStorage })).not.toContain("sk-test");
  });

  it("gives each of several things asked for a draft of its own, published or discarded one at a time", async () => {
    state.replies = [
      {
        text: null,
        toolCalls: [
          { id: "a", name: "draft_item", input: { values: { "github-username": "torvalds" } } },
          { id: "b", name: "draft_item", input: { values: { "github-username": "octocat" } } },
        ],
      },
      says("Both drafted."),
    ];
    renderWithProviders(<AddByAsking header={community} />);
    const user = await ask("add torvalds and octocat");

    const cards = await screen.findAllByTestId("add-by-asking-draft");
    expect(cards.map((c) => within(c).getByTestId("its-own-page").textContent)).toEqual(["torvalds", "octocat"]);

    await user.click(within(cards[1]).getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toContainEqual(["github-username", "octocat"]);
    // The other draft is still there, untouched.
    await waitFor(() => expect(screen.getAllByTestId("add-by-asking-draft")).toHaveLength(1));
    expect(screen.getByTestId("its-own-page")).toHaveTextContent("torvalds");
  });

  it("lets a draft's fields be changed by hand, publishes what they were changed to, and tells the model", async () => {
    state.facts = { name: "The Octocat" };
    state.replies = [drafts({ "github-username": "octocat" }), says("Drafted octocat."), says("Noted.")];
    renderWithProviders(<AddByAsking header={community} />);
    const user = await ask("add octocat");

    const description = await screen.findByTestId("add-by-asking-field-description");
    expect(description).toHaveValue("The Octocat");
    await user.clear(description);
    await user.type(description, "GitHub's mascot");
    // Which account it is isn't a field to retype: that's asked for again.
    expect(screen.queryByTestId("add-by-asking-field-github-username")).toBeNull();

    await user.type(screen.getByTestId("add-by-asking-input"), "thanks");
    await user.click(screen.getByTestId("add-by-asking-send"));
    await screen.findByText("Noted.");
    const last = (state.asked.at(-1) as { messages: { role: string; text?: string }[] }).messages.at(-1)!;
    expect(last.text).toContain("thanks");
    expect(last.text).toContain("GitHub's mascot");

    await user.click(screen.getByTestId("add-by-asking-publish"));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    expect(publish.mock.calls[0][0].tags).toContainEqual(["description", "GitHub's mascot"]);
  });

  it("remembers the provider and the model for next time, and never the key", async () => {
    // As everyone but a developer gets it.
    vi.stubEnv("DEV", false);
    state.replies = [says("Which account do you mean?")];
    const first = renderWithProviders(<AddByAsking header={community} />);
    await ask("add someone");
    await screen.findByText("Which account do you mean?");
    expect(JSON.stringify({ ...localStorage })).not.toContain("sk-test");
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("sk-test");
    first.unmount();

    renderWithProviders(<AddByAsking header={community} />);
    await userEvent.setup().click(screen.getByTestId("add-by-asking-open"));
    expect(screen.getByTestId("add-by-asking-model")).toHaveValue("some-model");
    expect(screen.getByTestId("add-by-asking-key")).toHaveValue("");
  });

  it("says it's working while the model is", async () => {
    let answer: (reply: ModelReply) => void = () => {};
    state.replies = [new Promise<ModelReply>((resolve) => (answer = resolve))];
    renderWithProviders(<AddByAsking header={community} />);
    await ask("add octocat");

    expect(await screen.findByTestId("add-by-asking-working")).toBeInTheDocument();
    answer(says("Which account do you mean?"));
    await screen.findByText("Which account do you mean?");
    expect(screen.queryByTestId("add-by-asking-working")).toBeNull();
  });

  it("drafts nothing for a handle GitHub doesn't have", async () => {
    state.exists = false;
    state.replies = [drafts({ "github-username": "no-such-handle" }), says("There's no such account.")];
    renderWithProviders(<AddByAsking header={community as NostrEvent} />);
    await ask("add no-such-handle");

    expect(await screen.findByText("There's no such account.")).toBeInTheDocument();
    expect(screen.queryByTestId("add-by-asking-publish")).toBeNull();
  });
});
