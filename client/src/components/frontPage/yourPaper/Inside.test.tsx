import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { InsideScreen, type PaperContents } from "./Inside";
import type { ScreenPlace } from "./SettingsList";

const checked = vi.hoisted(() => vi.fn());
const offered = vi.hoisted(() => ({
  suggest: undefined as ((text: string) => { name: string; line?: string }[]) | undefined,
  listed: undefined as ((name: string) => boolean) | undefined,
}));
vi.mock("@/hooks/useTeamSuggestions", () => ({
  useTeamSuggestions: () => offered.suggest,
  useTeamListed: () => offered.listed,
}));
const listed = vi.hoisted(() => ({
  outlets: [] as { name: string; site: string; type?: string; country?: string }[],
}));
vi.mock("@/hooks/useOutletSuggestions", async () => {
  const { suggestOutlets } = await import("@/lib/frontPage/outletSuggestions");
  return {
    useOutletSuggestions: () => ({
      listed: listed.outlets,
      suggest: listed.outlets.length ? (text: string) => suggestOutlets(listed.outlets, text) : undefined,
    }),
  };
});
vi.mock("@/services/interestCheck", () => ({ checkReaderInterest: (...args: unknown[]) => checked(...args) }));

const saved: PaperContents = { teams: ["Chicago Bulls"], topics: ["Jazz"], outlets: [], place: null };
const GUARDIAN = { site: "theguardian.com", name: "The Guardian" };
const place: ScreenPlace<"readers"> = { onBack: vi.fn(), goTo: vi.fn(), asked: { current: null }, onUnsaved: vi.fn() };
const show = (contents: Partial<PaperContents> = {}, props: Partial<Parameters<typeof InsideScreen>[0]> = {}) => {
  const onSave = vi.fn().mockResolvedValue({ ok: true });
  render(
    <InsideScreen
      contents={{ ...saved, ...contents }}
      reader={"a".repeat(64)}
      byAssistant={false}
      published
      saving={false}
      onSave={onSave}
      place={place}
      {...props}
    />,
  );
  return { onSave };
};
const save = () => screen.getByRole("button", { name: "Save" });
const pressSave = () => act(async () => void fireEvent.click(save()));

beforeEach(() => {
  checked.mockReset().mockResolvedValue({ state: "unknown" });
});

describe("What's in it (the Your paper panel)", () => {
  it("shows what the schedule holds, and saves every change in one go, only when asked", async () => {
    const { onSave } = show();
    expect(screen.getByRole("button", { name: "Remove Chicago Bulls" })).toBeInTheDocument();
    expect(save()).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "Chicago Cubs" } });
    fireEvent.submit(screen.getByRole("textbox", { name: "Teams" }).closest("form")!);
    fireEvent.click(screen.getByRole("button", { name: "Remove Jazz" }));
    expect(onSave).not.toHaveBeenCalled();
    await pressSave();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({ ...saved, teams: ["Chicago Bulls", "Chicago Cubs"], topics: [] });
  });

  it("with a place, says beside it what a print sends, and to whom", () => {
    show({ place: { name: "Lisbon, Portugal", latitude: 38.72, longitude: -9.13, fahrenheit: false } });
    expect(screen.getByTestId("front-page-where-effect")).toHaveTextContent(
      "When you print, your browser sends this place, to within about a kilometre, to Open-Meteo for the forecast.",
    );
  });

  it("checks each team and topic through the reader's own lens, and warns about one nobody wrote about", async () => {
    checked
      .mockReset()
      .mockImplementation(async (_reader: string, name: string) =>
        name === "Jazz" ? { state: "found", posts: 30 } : { state: "quiet" },
      );
    show();
    expect(await screen.findByText("30 posts")).toBeInTheDocument();
    expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
      "Nothing about Chicago Bulls from the people you trust this week.",
    );
    expect(checked.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["a".repeat(64), "Chicago Bulls"],
      ["a".repeat(64), "Jazz"],
    ]);
  });

  it("does not question the spelling of a quiet team the Sports Teams list holds, only of a topic", async () => {
    checked.mockReset().mockResolvedValue({ state: "quiet" });
    offered.listed = () => true;
    try {
      show();
      const [teams, topics] = await screen.findAllByTestId("list-field-quiet");
      expect(teams.textContent).toBe(
        "Nothing about Chicago Bulls from the people you trust this week. Keep it if it's just been quiet.",
      );
      expect(topics).toHaveTextContent("Nothing about Jazz from the people you trust this week. Check the spelling,");
    } finally {
      offered.listed = undefined;
    }
  });

  it("offers teams from the Sports Teams list as the reader types one, and never for a topic", async () => {
    offered.suggest = (text) => (text ? [{ name: "Borussia Dortmund", line: "Football · Germany" }] : []);
    try {
      const { onSave } = show();
      fireEvent.change(screen.getByRole("textbox", { name: "Topics" }), { target: { value: "bor" } });
      expect(screen.queryByRole("group", { name: "Suggestions" })).toBeNull();
      fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "bor" } });
      fireEvent.click(within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button"));
      await pressSave();
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ teams: ["Chicago Bulls", "Borussia Dortmund"] }));
    } finally {
      offered.suggest = undefined;
    }
  });

  it("offers outlets from the News Outlets list as the reader types, and saves a pick as its site and its name", async () => {
    listed.outlets = [{ name: "The Guardian", site: "theguardian.com", type: "Newspaper", country: "United Kingdom" }];
    try {
      const { onSave } = show();
      const field = screen.getByRole("textbox", { name: "Outlets" });
      fireEvent.change(field, { target: { value: "guar" } });
      const offer = within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button");
      expect(offer).toHaveTextContent("Newspaper · United Kingdom · theguardian.com");
      fireEvent.click(offer);
      expect(screen.getByRole("button", { name: "Remove The Guardian" })).toBeInTheDocument();
      await pressSave();
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ outlets: [GUARDIAN] }));
    } finally {
      listed.outlets = [];
    }
  });

  it("follows a site the list does not have by its address, and takes nothing that is neither", async () => {
    const { onSave } = show();
    const field = screen.getByRole("textbox", { name: "Outlets" });
    fireEvent.change(field, { target: { value: "my favourite paper" } });
    fireEvent.submit(field.closest("form")!);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Pick an outlet from the suggestions, or type its site’s address, like example.com.",
    );
    fireEvent.change(field, {
      target: { value: "https://www.Example-News.org/world/a-long-story-address-well-past-forty-characters" },
    });
    fireEvent.submit(field.closest("form")!);
    await pressSave();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ outlets: [{ site: "example-news.org", name: "example-news.org" }] }),
    );
  });

  it("says a first outlet is the reader's alone, only where there is a public copy to be left out of", () => {
    const add = () => {
      const field = screen.getByRole("textbox", { name: "Outlets" });
      fireEvent.change(field, { target: { value: "npr.org" } });
      fireEvent.submit(field.closest("form")!);
    };
    show();
    expect(screen.queryByTestId("front-page-first-outlet")).toBeNull();
    add();
    expect(screen.getByTestId("front-page-first-outlet")).toHaveTextContent("Only you will see this section");
    cleanup();
    show({ outlets: [GUARDIAN] });
    add();
    expect(screen.queryByTestId("front-page-first-outlet")).toBeNull();
    cleanup();
    show({}, { published: false });
    add();
    expect(screen.queryByTestId("front-page-first-outlet")).toBeNull();
  });

  it("checks each outlet by its site, and says so plainly when nobody the reader trusts shared from it", async () => {
    checked
      .mockReset()
      .mockImplementation(async (_reader: string, _name: string, _signal: unknown, site?: string) =>
        site === "theguardian.com" ? { state: "found", posts: 5 } : { state: "quiet" },
      );
    show({
      teams: [],
      topics: [],
      outlets: [GUARDIAN, { site: "npr.org", name: "NPR" }],
    });
    expect(await screen.findByText("5 posts")).toBeInTheDocument();
    expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
      "Nothing shared from NPR by the people you trust this week. Keep it if it's just been quiet.",
    );
    expect(checked.mock.calls.map((c) => [c[0], c[1], c[3]])).toEqual([
      ["a".repeat(64), "The Guardian", "theguardian.com"],
      ["a".repeat(64), "NPR", "npr.org"],
    ]);
  });

  it("follows a site once: another listing of a site it holds is neither offered nor added", () => {
    listed.outlets = [
      { name: "BBC News", site: "bbc.com" },
      { name: "BBC", site: "bbc.com" },
    ];
    try {
      const { onSave } = show({ outlets: [{ site: "bbc.com", name: "BBC News" }] });
      const field = screen.getByRole("textbox", { name: "Outlets" });
      fireEvent.change(field, { target: { value: "bbc" } });
      expect(screen.queryByRole("group", { name: "Suggestions" })).toBeNull();
      fireEvent.submit(field.closest("form")!);
      fireEvent.change(field, { target: { value: "www.bbc.com/news" } });
      fireEvent.submit(field.closest("form")!);
      expect(screen.queryByRole("button", { name: "Remove BBC" })).toBeNull();
      expect(screen.getByRole("button", { name: "Remove BBC News" })).toBeInTheDocument();
      expect(save()).toBeDisabled();
      expect(onSave).not.toHaveBeenCalled();
    } finally {
      listed.outlets = [];
    }
  });
});
