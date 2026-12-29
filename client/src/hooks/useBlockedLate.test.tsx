// @vitest-environment jsdom
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { __resetBlockedAccounts, showable, startBlockedAccounts } from "@/lib/blockedAccounts";
import { eventStore } from "@/lib/eventStore";
import { queryClient } from "@/lib/queryClient";
import { blockedServer } from "@/test/blockedServer";
import { useBlockedLate } from "./useBlockedLate";

const secret = generateSecretKey();
const author = getPublicKey(secret);
const note = finalizeEvent({ kind: 1, created_at: 1_700_000_000, tags: [], content: "their post" }, secret);

/** Copies what it read into its own state, as the search results do. */
function Results() {
  const [posts] = useState(() => [...eventStore.getByFilters({ authors: [author] })]);
  return <p>{posts.map((post) => post.content).join() || "nothing"}</p>;
}
const App = () => <Results key={useBlockedLate()} />;

beforeEach(() => {
  localStorage.clear();
  __resetBlockedAccounts();
});
afterEach(() => {
  __resetBlockedAccounts();
  vi.unstubAllGlobals();
});

it("takes a post off a page that kept its own copy, and out of the query cache", async () => {
  eventStore.add(note);
  queryClient.setQueryData(["posts"], [note]);
  render(<App />);
  expect(screen.getByText("their post")).toBeInTheDocument();

  blockedServer([author]);
  startBlockedAccounts();
  expect(await screen.findByText("nothing")).toBeInTheDocument();
  expect(queryClient.getQueryData(["posts"])).toBeUndefined();
});

it("leaves the page alone when the blocked account never got in", async () => {
  blockedServer([author]);
  queryClient.setQueryData(["posts"], ["someone else's"]);
  render(<App />);
  startBlockedAccounts();
  expect(await showable(author)).toBe(false);
  expect(queryClient.getQueryData(["posts"])).toBeDefined();
});
