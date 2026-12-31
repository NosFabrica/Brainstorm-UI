/** The card of an event or a poll the chat drafted: as it will look, changed by hand, and what stands in the way of it. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import { MadeCard } from "./MadeCard";
import type { MadeDraft } from "@/lib/assistant";

vi.mock("@/lib/making", async (original) => ({
  ...(await original<typeof import("@/lib/making")>()),
  myZone: () => "America/Denver",
}));

const YEAR = new Date().getFullYear() + 1;
const event = (makes: object = {}, text = "Tram night"): MadeDraft => ({
  key: "event-1",
  text,
  makes: { what: "event", date: `${YEAR}-06-12`, time: "19:00", zone: "America/Denver", place: "Café Tejo", ...makes },
});
const poll = (makes: object = {}): MadeDraft => ({
  key: "poll-1",
  text: "Best line?",
  makes: { what: "poll", options: ["The 28", "The 15"], ...makes },
});
const does = { publish: vi.fn(), discard: vi.fn() };
let now: MadeDraft;

function Card({ draft, publishing = null }: { draft: MadeDraft; publishing?: string | null }) {
  const [held, setHeld] = useState(draft);
  now = held;
  return (
    <MadeCard
      draft={held}
      publishing={publishing}
      onPublish={does.publish}
      onDiscard={does.discard}
      onChange={(change) => setHeld((was) => ({ ...was, ...change }))}
    />
  );
}
const show = (draft: MadeDraft) => {
  renderWithProviders(<Card draft={draft} />);
  return userEvent.setup();
};
const card = () => screen.getByTestId("assistant-made-draft");
const press = (user: ReturnType<typeof userEvent.setup>, name: string | RegExp) =>
  user.click(within(card()).getByRole("button", { name }));

beforeEach(() => vi.clearAllMocks());

describe("a drafted event", () => {
  it("shows what it is, when and where, and says who can see that", async () => {
    const user = show(event());
    expect(card()).toHaveTextContent("Event, not published yet");
    expect(card()).toHaveTextContent("Tram night");
    expect(card()).toHaveTextContent(`Jun 12, ${YEAR}, 7:00 PM`);
    expect(card()).toHaveTextContent("Café Tejo");
    expect(card()).toHaveTextContent("Anyone can see the time and place.");
    await press(user, "Publish");
    expect(does.publish).toHaveBeenCalledOnce();
  });

  it("says when it was written from how they write", () => {
    show({ ...event(), voiced: true });
    expect(card()).toHaveTextContent("From what you said and how you write");
  });

  it("says whose clock the time is on wherever it is held, so a wrong one is seen", () => {
    // With no place yet as well: a town may only be in its title.
    show(event({ place: undefined }));
    expect(card()).toHaveTextContent("7:00 PM, Denver time");
  });

  it("says a time that is on another clock in both", () => {
    show(event({ zone: "Europe/Lisbon" }));
    expect(card()).toHaveTextContent("7:00 PM, Lisbon time");
    expect(card()).toHaveTextContent("12:00 PM your time");
  });

  it("is changed by hand, and all day has no times", async () => {
    const user = show(event());
    await press(user, "Edit");
    await user.clear(screen.getByLabelText("Title"));
    await user.type(screen.getByLabelText("Title"), "Tram morning");
    await user.clear(screen.getByLabelText("Starts"));
    await user.type(screen.getByLabelText("Starts"), "09:30");
    expect(now).toMatchObject({ text: "Tram morning", makes: { time: "09:30" } });
    await user.click(screen.getByLabelText("All day"));
    expect(now.makes).not.toHaveProperty("time");
    expect(screen.queryByLabelText("Starts")).toBeNull();
    // Changed back, it is at a time again.
    await user.click(screen.getByLabelText("All day"));
    expect(now.makes).toMatchObject({ time: "09:30" });
    await press(user, "Done");
    expect(card()).toHaveTextContent("Tram morning");
  });

  it("can't be published while something is missing, and says what", async () => {
    const user = show(event({}, ""));
    expect(within(card()).getByRole("button", { name: "Publish" })).toBeDisabled();
    expect(card()).toHaveTextContent("Give it a title.");
    await press(user, "Edit");
    await user.type(screen.getByLabelText("Title"), "Tram night");
    expect(within(card()).getByRole("button", { name: "Publish" })).toBeEnabled();
  });
});

describe("a drafted poll", () => {
  it("shows its answers, how many may be picked and until when, and that votes are public", () => {
    show(poll({ many: true, closes: { date: `${YEAR}-06-12`, time: "18:00", zone: "America/Denver" } }));
    expect(card()).toHaveTextContent("Poll, not published yet");
    expect(
      within(card())
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["The 28", "The 15"]);
    expect(card()).toHaveTextContent(`Pick any · Closes`);
    expect(card()).toHaveTextContent(`Jun 12, ${YEAR}, 6:00 PM`);
    expect(card()).toHaveTextContent("Anyone can also see who voted for what.");
  });

  it("is changed by hand: an answer added and one taken out, and left open", async () => {
    const user = show(poll({ closes: { date: `${YEAR}-06-12`, time: "18:00", zone: "America/Denver" } }));
    await press(user, "Edit");
    await press(user, "Add an answer");
    await user.type(screen.getByLabelText("Answer 3"), "The 12");
    await press(user, "Take out answer 1");
    await user.click(screen.getByLabelText("People can pick more than one"));
    await user.click(screen.getByLabelText("Stays open"));
    expect(now.makes).toEqual({ what: "poll", options: ["The 15", "The 12"], many: true });
  });

  it("puts the cursor in an answer just added, and leaves it alone until then", async () => {
    const user = show(poll());
    await press(user, "Edit");
    expect(screen.getByLabelText("Answer 2")).not.toHaveFocus();
    await press(user, "Add an answer");
    expect(screen.getByLabelText("Answer 3")).toHaveFocus();
    await user.keyboard("A draw");
    expect(now.makes).toMatchObject({ options: ["The 28", "The 15", "A draw"] });
  });

  it("can't lose its last two answers", async () => {
    const user = show(poll());
    await press(user, "Edit");
    expect(screen.queryByRole("button", { name: /Take out answer/ })).toBeNull();
  });
});
