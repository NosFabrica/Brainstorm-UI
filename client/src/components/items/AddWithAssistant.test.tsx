/**
 * The way in to the Brainstorm Assistant from where something wasn't found: a
 * search that came back empty offers to add what was searched for.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { there } = vi.hoisted(() => ({
  there: { assistant: null as null | { open: (say?: string) => void; setPageList: () => void } },
}));
vi.mock("@/components/items/assistant/AssistantProvider", () => ({ useAssistant: () => there.assistant }));

import { AddWithAssistant } from "./AddWithAssistant";

beforeEach(() => {
  there.assistant = null;
});

describe("AddWithAssistant", () => {
  it("offers to add what was searched for, and opens the assistant with it ready to send", async () => {
    const open = vi.fn();
    there.assistant = { open, setPageList: vi.fn() };
    render(<AddWithAssistant words="  the sovereign   individual " />);

    const way = screen.getByTestId("add-with-assistant");
    expect(way).toHaveTextContent("Add “the sovereign individual” to a list with your assistant");
    await userEvent.setup().click(way);
    expect(open).toHaveBeenCalledWith("Add the sovereign individual");
  });

  it("shows nothing to someone with no assistant, or where nothing was searched for", () => {
    const { rerender } = render(<AddWithAssistant words="dune" />);
    expect(screen.queryByTestId("add-with-assistant")).toBeNull();

    there.assistant = { open: vi.fn(), setPageList: vi.fn() };
    rerender(<AddWithAssistant words="   " />);
    expect(screen.queryByTestId("add-with-assistant")).toBeNull();
  });
});
