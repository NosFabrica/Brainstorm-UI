// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { nip19 } from "nostr-tools";

vi.unmock("@/services/accountLabels");

const appealLabel = vi.fn<(text: string) => Promise<void>>();
vi.mock("@/services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/services/api")>();
  return { ...actual, apiClient: { ...actual.apiClient, appealLabel: (t: string) => appealLabel(t) } };
});

import { __resetLabels } from "@/services/accountLabels";
import { CompromisedMark } from "@/components/compromised/CompromisedMark";
import { LabelBanner } from "./LabelBanner";

const SCAM = "1".repeat(64);
const COPY = "2".repeat(64);
const REAL = "3".repeat(64);
const BOT = "4".repeat(64);
const PLAIN = "5".repeat(64);

const LABELS: Record<string, object> = {
  [SCAM]: { label: "scam", copies: null, bot: true },
  [COPY]: { label: "impersonation", copies: REAL, bot: false },
  [BOT]: { label: null, copies: null, bot: true },
};
let asked: string[][];
let status: number;

beforeEach(() => {
  __resetLabels();
  asked = [];
  status = 200;
  appealLabel.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const { pubkeys } = JSON.parse(String(init?.body ?? "{}")) as { pubkeys: string[] };
      if (!String(url).endsWith("/labels")) return Response.json({ data: { results: [] } });
      asked.push(pubkeys);
      if (status !== 200) return new Response("", { status });
      return Response.json({
        data: {
          results: pubkeys.map((pubkey) => ({ pubkey, label: null, copies: null, bot: false, ...LABELS[pubkey] })),
        },
      });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

it("marks a scam, an impostor and a bot in any name row, and nobody else", async () => {
  render(
    <>
      {[SCAM, COPY, BOT, PLAIN].map((pk) => (
        <div key={pk} data-testid={pk}>
          <CompromisedMark pubkey={pk} />
        </div>
      ))}
    </>,
  );
  await waitFor(() => expect(screen.getByTestId(SCAM)).toHaveTextContent("Scam"));
  expect(screen.getByTestId(COPY)).toHaveTextContent("Impostor");
  expect(screen.getByTestId(BOT)).toHaveTextContent("Bot");
  expect(screen.getByTestId(PLAIN)).toBeEmptyDOMElement();
  expect(asked).toEqual([[SCAM, COPY, BOT, PLAIN]]);
});

it("points from an impostor to the real account", async () => {
  render(<LabelBanner pubkey={COPY} own={false} />);
  expect(await screen.findByTestId("label-real-account")).toHaveAttribute("href", `/p/${nip19.npubEncode(REAL)}`);
  expect(screen.queryByTestId("button-appeal-open")).toBeNull();
});

it("never warns about a bot", async () => {
  render(<LabelBanner pubkey={BOT} own />);
  await waitFor(() => expect(asked).toHaveLength(1));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByTestId("label-banner")).toBeNull();
});

it("lets the owner appeal, and keeps their words when sending fails", async () => {
  appealLabel.mockRejectedValueOnce(new Error("down"));
  render(<LabelBanner pubkey={SCAM} own />);
  fireEvent.click(await screen.findByTestId("button-appeal-open"));
  expect(screen.getByTestId("button-appeal-send")).toBeDisabled();
  fireEvent.change(screen.getByTestId("input-appeal"), { target: { value: " it isn't " } });
  fireEvent.click(screen.getByTestId("button-appeal-send"));
  await screen.findByText(/didn't go through/);
  expect(screen.getByTestId("input-appeal")).toHaveValue(" it isn't ");
  fireEvent.click(screen.getByTestId("button-appeal-send"));
  await screen.findByTestId("appeal-sent");
  expect(appealLabel).toHaveBeenLastCalledWith("it isn't");
});

it("asks a server that publishes no labels only once, and one that failed again", async () => {
  status = 500;
  const { unmount } = render(<CompromisedMark pubkey={SCAM} />);
  await waitFor(() => expect(asked).toHaveLength(1));
  await new Promise((r) => setTimeout(r, 20));
  unmount();
  status = 404;
  render(<CompromisedMark pubkey={SCAM} />);
  await waitFor(() => expect(asked).toHaveLength(2));
  await new Promise((r) => setTimeout(r, 20));
  render(<CompromisedMark pubkey={COPY} />);
  await new Promise((r) => setTimeout(r, 100));
  expect(asked).toHaveLength(2);
  expect(screen.queryByTestId("label-mark")).toBeNull();
});
