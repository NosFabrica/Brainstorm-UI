// @vitest-environment jsdom
/** What a list's page gets from tier three arrives on its own, after the page is drawn. */
import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { HeaderEvent } from "@/lib/conceptResolution";
import { ListAddOn } from "./listAddOn";

vi.mock("@/components/items/AddByAsking", () => ({
  AddByAsking: ({ header }: { header: HeaderEvent }) => <button>Add to {header.id}</button>,
}));

it("draws nothing until the way in to asking has loaded, then offers it for this list", async () => {
  const { container } = render(<ListAddOn header={{ id: "books" } as HeaderEvent} />);
  expect(container).toBeEmptyDOMElement();
  expect(await screen.findByRole("button", { name: "Add to books" })).toBeInTheDocument();
});
