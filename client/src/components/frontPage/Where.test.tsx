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
  render(<Where place={null} onChoose={onChoose} {...props} />);
  return onChoose;
};
const type = (text: string) =>
  fireEvent.change(screen.getByRole("textbox", { name: "City" }), { target: { value: text } });
const submit = () => fireEvent.click(screen.getByRole("button", { name: "Search" }));

describe("Where (the weather's place)", () => {
  beforeEach(() => {
    search.mockReset().mockResolvedValue([]);
  });

  it("with no place, asks for a city, and says where what is typed goes", () => {
    show();
    expect(screen.getByRole("textbox", { name: "City" })).toHaveValue("");
    expect(screen.getByTestId("front-page-where-sent")).toHaveTextContent(
      "Searching sends the city you type to Open-Meteo, a weather service.",
    );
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
    const units = screen.getByRole("radiogroup", { name: "Temperature" });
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

  it("holds while what it is part of saves", () => {
    show({ place: lisbon, disabled: true });
    expect(screen.getByRole("button", { name: "Change" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove" })).toBeDisabled();
    expect(screen.getByRole("radio", { name: "°F" })).toBeDisabled();
  });
});
