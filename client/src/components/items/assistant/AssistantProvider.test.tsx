import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { AssistantProvider, useAssistant } from "./AssistantProvider";

const me = vi.hoisted(() => ({ value: null as { pubkey: string; isAdmin?: boolean } | null }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({ useActiveAccountDisplay: () => me.value }));
// The Assistant's chat for every signed-in reader, on or off for this deployment (VITE_FEATURE_ASSISTANT_FOR_ALL).
const features = vi.hoisted(() => ({ assistantForAll: false }));
vi.mock("@/config/featureFlags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/config/featureFlags")>()),
  FEATURES: features,
}));
vi.mock("@/components/items/assistant/AssistantDrawer", () => ({
  AssistantDrawer: () => <div data-testid="assistant-drawer" />,
}));

function Probe() {
  return <span data-testid="has-assistant">{useAssistant() ? "yes" : "no"}</span>;
}

function show() {
  return render(
    <AssistantProvider>
      <Probe />
    </AssistantProvider>,
  );
}

const READER = "a".repeat(64);

describe("who has the Assistant", () => {
  beforeEach(() => {
    me.value = null;
    features.assistantForAll = false;
  });

  it("is an admin's only, where it isn't open to all", async () => {
    me.value = { pubkey: READER, isAdmin: false };
    const reader = show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("no");
    expect(screen.queryByTestId("assistant-drawer")).toBeNull();
    reader.unmount();

    me.value = { pubkey: READER, isAdmin: true };
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("yes");
    expect(await screen.findByTestId("assistant-drawer")).toBeTruthy();
  });

  it("is every signed-in reader's where it is open to all", async () => {
    features.assistantForAll = true;
    me.value = { pubkey: READER, isAdmin: false };
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("yes");
    expect(await screen.findByTestId("assistant-drawer")).toBeTruthy();
  });

  it("is nobody's signed out, open to all or not", () => {
    features.assistantForAll = true;
    show();
    expect(screen.getByTestId("has-assistant")).toHaveTextContent("no");
    expect(screen.queryByTestId("assistant-drawer")).toBeNull();
  });
});
