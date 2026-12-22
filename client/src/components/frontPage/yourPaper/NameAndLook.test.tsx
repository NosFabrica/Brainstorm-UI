import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NameScreen, type PaperDress } from "./NameAndLook";
import type { ScreenPlace } from "./SettingsList";

const saved: PaperDress = { name: "The Daily Me", motto: "", look: "brainstorm", plainVoice: false };
const place: ScreenPlace = { onBack: vi.fn(), goTo: vi.fn(), asked: { current: null }, onUnsaved: vi.fn() };
const show = ({ dress = saved, ...props }: Partial<Parameters<typeof NameScreen>[0]> = {}) => {
  const onSave = vi.fn().mockResolvedValue({ ok: true });
  const all = { dress, paper: null, byAssistant: false, saving: false, onSave, place, ...props };
  const view = render(<NameScreen {...all} />);
  return { onSave, again: (next: Partial<typeof all>) => view.rerender(<NameScreen {...all} {...next} />) };
};
const save = () => screen.getByRole("button", { name: "Save" });
const pressSave = () => act(async () => void fireEvent.click(save()));

describe("Name and look (the Your paper panel)", () => {
  it("the line under the name is the reader's to write, and the nameplate shows both as they will print", async () => {
    const { onSave } = show();
    const plate = screen.getByTestId("front-page-nameplate");
    expect(plate).toHaveTextContent("The Daily Me");
    expect(plate).toHaveTextContent("Your paper writes its own line");
    fireEvent.change(screen.getByRole("textbox", { name: "Tagline" }), {
      target: { value: "  News from the people I trust " },
    });
    expect(plate).toHaveTextContent("News from the people I trust");
    expect(plate).not.toHaveTextContent("writes its own line");
    await pressSave();
    expect(onSave).toHaveBeenCalledWith({ ...saved, motto: "News from the people I trust" });
  });

  it("offers seven looks for the paper, Brainstorm's chosen, and saves the one picked", async () => {
    const { onSave } = show();
    const looks = screen.getByRole("radiogroup", { name: "Look" });
    expect(
      within(looks)
        .getAllByRole("radio")
        .map((r) => r.getAttribute("aria-label")),
    ).toEqual(["Brainstorm", "Newsprint", "Airmail", "Metro", "Night Wire", "Velvet", "Funnies"]);
    expect(within(looks).getByRole("radio", { name: "Brainstorm" })).toBeChecked();
    expect(screen.getByTestId("front-page-look-line")).toHaveTextContent("Brainstorm's own. Clean and modern.");
    fireEvent.click(within(looks).getByRole("radio", { name: "Metro" }));
    expect(screen.getByTestId("front-page-look-line")).toHaveTextContent("The day as a transit map. Sharp and modern.");
    expect(onSave).not.toHaveBeenCalled();
    await pressSave();
    expect(onSave).toHaveBeenCalledWith({ ...saved, look: "metro" });
  });

  it("says what a look does to the wording, and lets the reader keep the usual one", async () => {
    const { onSave } = show();
    // Brainstorm's own look leaves the wording alone.
    expect(screen.queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Airmail" }));
    expect(screen.getByTestId("front-page-voice-line")).toHaveTextContent(
      "Stories are told like a letter, in the order things happened. This starts with your next paper.",
    );
    const keep = screen.getByRole("switch", { name: "Keep the usual wording" });
    expect(keep).not.toBeChecked();
    fireEvent.click(keep);
    expect(screen.getByTestId("front-page-voice-line")).toHaveTextContent("Airmail changes only how your paper looks.");
    // It stays kept under another look.
    fireEvent.click(screen.getByRole("radio", { name: "Funnies" }));
    expect(screen.getByRole("switch")).toBeChecked();
    await pressSave();
    expect(onSave).toHaveBeenCalledWith({ ...saved, look: "funnies", plainVoice: true });
  });

  it("the arrow keys pick a look too", async () => {
    show();
    const standing = screen.getByRole("radio", { name: "Brainstorm" });
    standing.focus();
    fireEvent.keyDown(standing, { key: "ArrowDown" });
    await waitFor(() => expect(screen.getByRole("radio", { name: "Newsprint" })).toBeChecked());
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
    const { onSave } = show({ paper: { html, keptPrivate: ["weather", "topics"] } });
    fireEvent.click(screen.getByRole("radio", { name: "Velvet" }));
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
    show({ dress: { ...saved, name: "" } });
    expect(screen.getByTestId("front-page-nameplate")).toHaveTextContent("The Nostr Observer");
  });

  it("a change put back is nothing to save", () => {
    show();
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "Other" } });
    expect(save()).toBeEnabled();
    fireEvent.change(name, { target: { value: "The Daily Me  " } });
    expect(save()).toBeDisabled();
  });

  it("holds while it saves, and follows another device's change while the reader hasn't touched it", () => {
    const { again } = show({ saving: true });
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(name).toBeDisabled();
    again({ saving: false, dress: { ...saved, name: "Renamed elsewhere" } });
    expect(name).toHaveValue("Renamed elsewhere");
    // Once they have, what they typed stays.
    fireEvent.change(name, { target: { value: "Mine" } });
    again({ saving: false, dress: { ...saved, name: "Renamed again" } });
    expect(name).toHaveValue("Mine");
  });
});
