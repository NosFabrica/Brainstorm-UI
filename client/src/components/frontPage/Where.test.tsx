import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ObserverPlace } from "@/lib/frontPage/place";
import { Where } from "./Where";

const search = vi.hoisted(() => vi.fn());
vi.mock("@/services/observerPlace", () => ({ searchPlaces: (...args: unknown[]) => search(...args) }));

const lisbon: ObserverPlace = { name: "Lisbon, Portugal", latitude: 38.72509, longitude: -9.1498, fahrenheit: false };
const somerville: ObserverPlace = {
  name: "Somerville, Massachusetts, United States",
  latitude: 42.3876,
  longitude: -71.0995,
  fahrenheit: true,
};

const show = (props: Partial<Parameters<typeof Where>[0]> = {}) => {
  const onChoose = vi.fn();
  render(<Where place={null} schedule="readable" saving={false} error={null} onChoose={onChoose} {...props} />);
  return onChoose;
};
const type = (text: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "City" }), { target: { value: text } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Search" }));

describe("Where (the Your paper panel)", () => {
  beforeEach(() => {
    search.mockReset().mockResolvedValue([]);
  });

  it("with no place, asks for a city, and says where what is typed goes and where the place shows", () => {
    show();
    expect(screen.getByRole("textbox", { name: "City" })).toHaveValue("");
    expect(screen.getByTestId("front-page-where-sent")).toHaveTextContent(
      "Searching sends what you type from your browser to Open-Meteo",
    );
    expect(screen.getByTestId("front-page-where-effect")).toHaveTextContent(
      "Papers you print here carry the forecast for your place under their name",
    );
    // No place, nothing to publish or keep back.
    expect(screen.queryByRole("switch")).toBeNull();
    // Nothing leaves before the reader asks, and an empty search asks nothing.
    type("Lis");
    expect(search).not.toHaveBeenCalled();
    type("  ");
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(search).not.toHaveBeenCalled();
  });

  it("searches what was typed, lists the matches, and saves the one the reader picks", async () => {
    search.mockResolvedValue([lisbon, somerville]);
    const onChoose = show();
    type(" Lisbon ");
    submit();
    const matches = await screen.findByRole("list", { name: "Places" });
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0][0]).toBe("Lisbon");
    expect(
      within(matches)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual([lisbon.name, somerville.name]);
    expect(onChoose).not.toHaveBeenCalled();
    fireEvent.click(within(matches).getByRole("button", { name: somerville.name }));
    expect(onChoose).toHaveBeenCalledWith(somerville);
    expect(screen.queryByRole("list", { name: "Places" })).toBeNull();
  });

  it("lists six matches at most", async () => {
    search.mockResolvedValue(Array.from({ length: 8 }, (_, i) => ({ ...lisbon, name: `Place ${i}` })));
    show();
    type("Place");
    submit();
    expect(within(await screen.findByRole("list", { name: "Places" })).getAllByRole("button")).toHaveLength(6);
  });

  it("says when nothing matched, and when the search didn't answer", async () => {
    show();
    type("Qqqq");
    submit();
    expect(await screen.findByTestId("front-page-where-none")).toHaveTextContent("No place found by that name.");
    search.mockRejectedValue(new Error("offline"));
    submit();
    expect(await screen.findByTestId("front-page-where-failed")).toHaveTextContent("The search didn't answer.");
    expect(screen.queryByTestId("front-page-where-none")).toBeNull();
    // The field is still there to try again.
    expect(screen.getByRole("textbox", { name: "City" })).toHaveValue("Qqqq");
  });

  it("with a place, shows it with its units, and changes them, another place, or none", async () => {
    search.mockResolvedValue([somerville]);
    const onChoose = show({ place: lisbon });
    expect(screen.getByTestId("front-page-where-place")).toHaveTextContent("Lisbon, Portugal");
    expect(screen.queryByRole("textbox", { name: "City" })).toBeNull();
    const units = screen.getByRole("group", { name: "Temperature" });
    expect(within(units).getByRole("radio", { name: "°C" })).toBeChecked();
    fireEvent.click(within(units).getByRole("radio", { name: "°F" }));
    expect(onChoose).toHaveBeenLastCalledWith({ ...lisbon, fahrenheit: true });

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    type("Somerville");
    submit();
    fireEvent.click(await screen.findByRole("button", { name: somerville.name }));
    expect(onChoose).toHaveBeenLastCalledWith(somerville);

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(onChoose).toHaveBeenLastCalledWith(null);
  });

  it("with a place, the forecast is private until the reader publishes it, and the panel says what is sent", () => {
    const onShowWeather = vi.fn();
    show({ place: lisbon, weatherShown: false, onShowWeather });
    const shown = screen.getByRole("switch", { name: "Show your weather in the paper you publish" });
    expect(shown).not.toBeChecked();
    expect(screen.getByTestId("front-page-yours-weather-shown")).toHaveTextContent("Private");
    expect(screen.getByTestId("front-page-where-effect")).toHaveTextContent(
      "its position, to about a kilometre, goes from your browser to Open-Meteo",
    );
    expect(screen.getByTestId("front-page-where-effect")).toHaveTextContent(
      "Private, the forecast is left out of the paper you publish",
    );
    fireEvent.click(shown);
    expect(onShowWeather).toHaveBeenCalledWith(true);
  });

  it("a published forecast says so, and can be made private again", () => {
    const onShowWeather = vi.fn();
    show({ place: lisbon, weatherShown: true, onShowWeather });
    const shown = screen.getByRole("switch", { name: "Show your weather in the paper you publish" });
    expect(shown).toBeChecked();
    expect(screen.getByTestId("front-page-yours-weather-shown")).toHaveTextContent("Published");
    fireEvent.click(shown);
    expect(onShowWeather).toHaveBeenCalledWith(false);
  });

  it("holds while a choice saves, and says when the schedule didn't take it", () => {
    const view = render(<Where place={lisbon} schedule="readable" saving error={null} onChoose={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Change" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "°F" })).toBeDisabled();
    view.rerender(
      <Where place={lisbon} schedule="readable" saving={false} error="No relay took it." onChoose={vi.fn()} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Not saved: No relay took it.");
  });

  it("with the schedule locked, unlocks from here and offers no field; unreadable, says nothing can be set", () => {
    const onUnlock = vi.fn();
    const view = render(
      <Where place={null} schedule="locked" saving={false} error={null} onChoose={vi.fn()} onUnlock={onUnlock} />,
    );
    expect(screen.getByTestId("front-page-where-locked")).toHaveTextContent(
      "Where you are is locked with your schedule.",
    );
    expect(screen.queryByRole("textbox", { name: "City" })).toBeNull();
    const unlock = screen.getByRole("button", { name: "Unlock to edit where you are" });
    expect(unlock).toHaveTextContent("Unlock to edit");
    fireEvent.click(unlock);
    expect(onUnlock).toHaveBeenCalledTimes(1);
    view.rerender(<Where place={null} schedule="unknown" saving={false} error={null} onChoose={vi.fn()} />);
    expect(screen.queryByRole("textbox", { name: "City" })).toBeNull();
    expect(screen.queryByTestId("front-page-where-locked")).toBeNull();
    expect(screen.getByTestId("front-page-where-unknown")).toBeInTheDocument();
  });
});
