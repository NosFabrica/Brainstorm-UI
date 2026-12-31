import { beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const setup = vi.hoisted(() => ({ remaining: 0, optionalRemaining: 0 }));
vi.mock("@/hooks/useFinishSetup", () => ({ useFinishSetup: () => setup }));

import { SetupLeftCard } from "./SetupLeftCard";

beforeEach(() => Object.assign(setup, { remaining: 0, optionalRemaining: 0 }));

it("is the way to the optional steps, which nothing else counts", () => {
  setup.optionalRemaining = 1;
  render(<SetupLeftCard />);
  expect(screen.getByRole("link", { name: /Account setup.*1 optional step/ })).toHaveAttribute("href", "/setup");
});

it("counts the steps they need first", () => {
  Object.assign(setup, { remaining: 2, optionalRemaining: 1 });
  render(<SetupLeftCard />);
  expect(screen.getByRole("link", { name: /2 steps left/ })).toBeInTheDocument();
});

it("isn't there with nothing left to do", () => {
  const { container } = render(<SetupLeftCard />);
  expect(container).toBeEmptyDOMElement();
});
