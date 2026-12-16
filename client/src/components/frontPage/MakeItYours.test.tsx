import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MakeItYours } from "./MakeItYours";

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

const saved = {
  name: "The Daily Me",
  motto: "",
  look: "newsprint" as const,
  teams: ["Chicago Bulls"],
  topics: ["Jazz"],
  outlets: [] as { site: string; name: string }[],
  keptPrivate: [] as ("teams" | "topics" | "outlets")[],
};
const GUARDIAN = { site: "theguardian.com", name: "The Guardian" };
const show = (props: Partial<Parameters<typeof MakeItYours>[0]> = {}) => {
  const onSave = vi.fn();
  const view = render(
    <MakeItYours {...saved} schedule="readable" saving={false} error={null} onSave={onSave} {...props} />,
  );
  return { onSave, view };
};
const save = () => screen.getByRole("button", { name: "Save" });

describe("MakeItYours (the Your paper panel: name, teams, topics)", () => {
  it("shows what the schedule holds, and says which prints use it", () => {
    show();
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toHaveValue("The Daily Me");
    expect(screen.getByRole("button", { name: "Remove Chicago Bulls" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove Jazz" })).toBeInTheDocument();
    expect(screen.getByTestId("front-page-yours-note")).toHaveTextContent(
      "Papers you print here use these: your name and tagline on the paper, what the people you trust said about your topics and teams, and what they shared from your outlets. A private section is left out of the paper you publish, from the next one, and is read on this device only. Your Assistant and Amethyst don't use these yet.",
    );
    // Nothing changed: nothing to save.
    expect(save()).toBeDisabled();
  });

  it("saves every change in one go, only when asked", () => {
    const { onSave } = show();
    fireEvent.change(screen.getByRole("textbox", { name: "Paper's name" }), { target: { value: " The Morning Me " } });
    fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "Chicago Cubs" } });
    fireEvent.submit(screen.getByRole("textbox", { name: "Teams" }).closest("form")!);
    fireEvent.click(screen.getByRole("button", { name: "Remove Jazz" }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith({
      name: "The Morning Me",
      motto: "",
      look: "newsprint",
      teams: ["Chicago Bulls", "Chicago Cubs"],
      topics: [],
      outlets: [],
      keptPrivate: [],
    });
  });

  it("the line under the name is the reader's to write, and the nameplate shows both as they will print", () => {
    const { onSave } = show();
    const plate = screen.getByTestId("front-page-nameplate");
    expect(plate).toHaveTextContent("The Daily Me");
    expect(plate).toHaveTextContent("Your paper writes its own line");
    fireEvent.change(screen.getByRole("textbox", { name: "Tagline" }), {
      target: { value: "  News from the people I trust " },
    });
    expect(plate).toHaveTextContent("News from the people I trust");
    expect(plate).not.toHaveTextContent("writes its own line");
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ ...saved, motto: "News from the people I trust" });
  });

  it("offers six looks for the published paper, the standing one chosen, and saves the one picked", () => {
    const { onSave } = show();
    const looks = screen.getByRole("radiogroup", { name: "Look of your published paper" });
    expect(
      within(looks)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Newsprint", "Airmail", "Metro", "Night Wire", "Velvet", "Funnies"]);
    expect(within(looks).getByRole("radio", { name: "Newsprint" })).toBeChecked();
    expect(screen.getByTestId("front-page-look-line")).toHaveTextContent("The classic front page.");
    // Where it shows and where it doesn't: the paper in the app never changes with it.
    expect(screen.getByTestId("front-page-look-note")).toHaveTextContent(
      "Your published paper wears it from the next one you print here. In the app your paper keeps Brainstorm's look, and your Assistant prints in Newsprint.",
    );

    fireEvent.click(within(looks).getByRole("radio", { name: "Metro" }));
    expect(screen.getByTestId("front-page-look-line")).toHaveTextContent("The day as a transit map. Sharp and modern.");
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith({ ...saved, look: "metro" });
  });

  it("the arrow keys pick a look too", async () => {
    show();
    const newsprint = screen.getByRole("radio", { name: "Newsprint" });
    newsprint.focus();
    fireEvent.keyDown(newsprint, { key: "ArrowDown" });
    await waitFor(() => expect(screen.getByRole("radio", { name: "Airmail" })).toBeChecked());
  });

  it("with no paper yet there is nothing to preview", () => {
    show();
    expect(screen.queryByRole("button", { name: "Preview your paper" })).toBeNull();
  });

  it("previews the reader's own paper as it would be published: the look picked, their private sections out", async () => {
    // The preview loads these when first opened. Cold, on a busy machine, that alone can outlast
    // the second a query waits, so they are loaded before anything is timed.
    const [{ loadLook }] = await Promise.all([
      import("@/lib/frontPage/looks"),
      import("@/lib/frontPage/personal"),
      import("@/lib/frontPage/validate"),
    ]);
    await Promise.all([loadLook("velvet"), loadLook("airmail")]);

    const html = `<!doctype html><html><head><title>The Daily Me</title></head><body><h1>The Daily Me</h1><p>All night.</p>
<section data-personal="topics"><h2>Your topics</h2><p>A quartet played.</p></section>
<aside data-personal="weather"><p>Clear sky in Lisbon.</p></aside></body></html>`;
    const { onSave } = show({ paper: { html, keptPrivate: ["weather"] } });
    fireEvent.click(screen.getByRole("radio", { name: "Velvet" }));
    fireEvent.click(screen.getByRole("switch", { name: "Show your topics in the paper you publish" }));
    fireEvent.click(screen.getByRole("button", { name: "Preview your paper" }));

    const dialog = await screen.findByRole("dialog", { name: "Your paper in Velvet" });
    const page = async (look: string) => {
      // Longer than the usual second: making the page is real work, and a CI machine can be slow.
      const frame = await within(dialog).findByTitle(`Your paper in ${look}`, {}, { timeout: 4000 });
      return frame.getAttribute("srcdoc") ?? "";
    };
    const velvet = await page("Velvet");
    expect(velvet).toContain('data-paper-look="velvet"');
    expect(velvet).toContain("All night.");
    expect(velvet).not.toContain("quartet");
    expect(velvet).not.toContain("Lisbon");
    // Nothing in it runs, and it holds to the published page's own policy.
    expect(within(dialog).getByTitle("Your paper in Velvet")).toHaveAttribute("sandbox", "");
    expect(velvet).toContain("default-src 'none'");

    // Another look is one press away, and is the one picked when the preview closes.
    fireEvent.click(within(dialog).getByRole("button", { name: "Airmail" }));
    expect(await page("Airmail")).toContain('data-paper-look="airmail"');
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("radio", { name: "Airmail" })).toBeChecked();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("with no name of its own the nameplate shows the standing one", () => {
    show({ name: "" });
    expect(screen.getByTestId("front-page-nameplate")).toHaveTextContent("The Nostr Observer");
  });

  it("a change put back is nothing to save", () => {
    show();
    const name = screen.getByRole("textbox", { name: "Paper's name" });
    fireEvent.change(name, { target: { value: "Other" } });
    expect(save()).toBeEnabled();
    fireEvent.change(name, { target: { value: "The Daily Me  " } });
    expect(save()).toBeDisabled();
  });

  it("holds while it saves, says when the schedule didn't take it, and follows what the schedule then holds", () => {
    const { view } = show({ saving: true });
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toBeDisabled();
    expect(screen.getByTestId("front-page-yours-saving")).toBeInTheDocument();
    view.rerender(
      <MakeItYours {...saved} schedule="readable" saving={false} error="No relay took it." onSave={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved: No relay took it.");
    view.rerender(
      <MakeItYours
        {...saved}
        name="Renamed elsewhere"
        schedule="readable"
        saving={false}
        error={null}
        onSave={vi.fn()}
      />,
    );
    expect(screen.getByRole("textbox", { name: "Paper's name" })).toHaveValue("Renamed elsewhere");
  });

  it("with the schedule locked, says what is behind the lock and unlocks from here", () => {
    const onUnlock = vi.fn();
    const { view } = show({ schedule: "locked", onUnlock });
    expect(screen.getByTestId("front-page-yours-locked")).toHaveTextContent(
      "Your paper's name, look, teams, topics and outlets are locked with your schedule.",
    );
    expect(screen.queryByRole("textbox", { name: "Paper's name" })).toBeNull();
    const unlock = screen.getByRole("button", {
      name: "Unlock to edit your paper's name, look, teams, topics and outlets",
    });
    expect(unlock).toHaveTextContent("Unlock to edit");
    fireEvent.click(unlock);
    expect(onUnlock).toHaveBeenCalledTimes(1);
    view.rerender(<MakeItYours {...saved} schedule="unknown" saving={false} error={null} onSave={vi.fn()} />);
    expect(screen.queryByRole("textbox", { name: "Paper's name" })).toBeNull();
    expect(screen.getByTestId("front-page-yours-unknown")).toBeInTheDocument();
  });

  it("checks each team and topic through the reader's own lens, and warns about one nobody wrote about", async () => {
    checked
      .mockReset()
      .mockImplementation(async (_reader: string, name: string) =>
        name === "Jazz" ? { state: "found", posts: 30 } : { state: "quiet" },
      );
    show({ reader: "a".repeat(64) });
    expect(await screen.findByText("30 posts")).toBeInTheDocument();
    expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
      "Nothing about Chicago Bulls from the people you trust this week.",
    );
    expect(checked.mock.calls.map((c) => [c[0], c[1]])).toEqual([
      ["a".repeat(64), "Chicago Bulls"],
      ["a".repeat(64), "Jazz"],
    ]);
  });

  it("checks nothing while it isn't told whose paper it is", () => {
    checked.mockReset();
    show();
    expect(checked).not.toHaveBeenCalled();
  });

  it("does not question the spelling of a quiet team the Sports Teams list holds, only of a topic", async () => {
    checked.mockReset().mockResolvedValue({ state: "quiet" });
    offered.listed = () => true;
    try {
      show({ reader: "a".repeat(64) });
      const [teams, topics] = await screen.findAllByTestId("list-field-quiet");
      expect(teams.textContent).toBe(
        "Nothing about Chicago Bulls from the people you trust this week. Keep it if it has only been quiet.",
      );
      expect(topics).toHaveTextContent("Nothing about Jazz from the people you trust this week. Check the spelling,");
    } finally {
      offered.listed = undefined;
    }
  });

  it("offers teams from the Sports Teams list as the reader types one, and never for a topic", () => {
    offered.suggest = (text) => (text ? [{ name: "Borussia Dortmund", line: "Football · Germany" }] : []);
    try {
      const { onSave } = show();
      fireEvent.change(screen.getByRole("textbox", { name: "Topics" }), { target: { value: "bor" } });
      expect(screen.queryByRole("group", { name: "Suggestions" })).toBeNull();
      fireEvent.change(screen.getByRole("textbox", { name: "Teams" }), { target: { value: "bor" } });
      fireEvent.click(within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button"));
      fireEvent.click(save());
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ teams: ["Chicago Bulls", "Borussia Dortmund"] }));
    } finally {
      offered.suggest = undefined;
    }
  });

  it("shows the outlets the schedule holds by name, and that they are kept out of the published paper", () => {
    show({ outlets: [GUARDIAN], keptPrivate: ["outlets"] });
    expect(screen.getByRole("button", { name: "Remove The Guardian" })).toBeInTheDocument();
    expect(screen.getByTestId("front-page-yours-outlets-shown")).toHaveTextContent("Private");
    expect(save()).toBeDisabled();
  });

  it("offers outlets from the News Outlets list as the reader types, and saves a pick as its site and its name", () => {
    listed.outlets = [{ name: "The Guardian", site: "theguardian.com", type: "Newspaper", country: "United Kingdom" }];
    try {
      const { onSave } = show({ keptPrivate: ["outlets"] });
      const field = screen.getByRole("textbox", { name: "Outlets" });
      fireEvent.change(field, { target: { value: "guar" } });
      const offer = within(screen.getByRole("group", { name: "Suggestions" })).getByRole("button");
      expect(offer).toHaveTextContent("Newspaper · United Kingdom · theguardian.com");
      fireEvent.click(offer);
      expect(screen.getByRole("button", { name: "Remove The Guardian" })).toBeInTheDocument();
      fireEvent.click(save());
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ outlets: [GUARDIAN] }));
    } finally {
      listed.outlets = [];
    }
  });

  it("follows a site the list does not have by its address, and takes nothing that is neither", () => {
    const { onSave } = show({ keptPrivate: ["outlets"] });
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
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ outlets: [{ site: "example-news.org", name: "example-news.org" }] }),
    );
  });

  it("keeps a reader’s first outlet out of the published paper unless they choose to publish it", () => {
    // A reader who had chosen to publish everything: nothing is named private.
    const { onSave } = show({ keptPrivate: [] });
    expect(screen.getByTestId("front-page-yours-outlets-shown")).toHaveTextContent("Published");
    const field = screen.getByRole("textbox", { name: "Outlets" });
    fireEvent.change(field, { target: { value: "npr.org" } });
    fireEvent.submit(field.closest("form")!);
    expect(screen.getByTestId("front-page-yours-outlets-shown")).toHaveTextContent("Private");
    fireEvent.click(save());
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ keptPrivate: ["outlets"] }));
    // The choice is still theirs.
    fireEvent.click(screen.getByRole("switch", { name: "Show your outlets in the paper you publish" }));
    fireEvent.click(save());
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ keptPrivate: [] }));
  });

  it("leaves the choice alone for a reader who already follows outlets and publishes them", () => {
    const { onSave } = show({ outlets: [GUARDIAN], keptPrivate: [] });
    const field = screen.getByRole("textbox", { name: "Outlets" });
    fireEvent.change(field, { target: { value: "npr.org" } });
    fireEvent.submit(field.closest("form")!);
    fireEvent.click(save());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ keptPrivate: [] }));
  });

  it("checks each outlet by its site, and says so plainly when nobody the reader trusts shared from it", async () => {
    checked
      .mockReset()
      .mockImplementation(async (_reader: string, _name: string, _signal: unknown, site?: string) =>
        site === "theguardian.com" ? { state: "found", posts: 5 } : { state: "quiet" },
      );
    show({
      reader: "a".repeat(64),
      teams: [],
      topics: [],
      outlets: [GUARDIAN, { site: "npr.org", name: "NPR" }],
      keptPrivate: ["outlets"],
    });
    expect(await screen.findByText("5 posts")).toBeInTheDocument();
    expect(await screen.findByTestId("list-field-quiet")).toHaveTextContent(
      "Nothing shared from NPR by the people you trust this week. Keep it if it has only been quiet.",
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
      const { onSave } = show({ outlets: [{ site: "bbc.com", name: "BBC News" }], keptPrivate: ["outlets"] });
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
