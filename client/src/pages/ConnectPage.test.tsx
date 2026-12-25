import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ConnectPage, { APP_OPEN_GRACE_MS } from "./ConnectPage";
import { oauthApi, OAuthRequestError } from "@/services/api/oauth";

const who = vi.hoisted(() => ({ session: true, account: true }));
vi.mock("@/hooks/useHasSession", () => ({ useHasSession: () => who.session }));
vi.mock("@/hooks/useHasAccount", () => ({ useHasAccount: () => who.account }));
vi.mock("@/hooks/useActiveAccountDisplay", () => ({
  useActiveAccountDisplay: () =>
    who.account
      ? {
          pubkey: "f".repeat(64),
          npub: "npub17ngcvm59n9trc5kwam03rs5ts4n7gewxax53m7f2m4f464ls92cqr5qjta",
          displayName: "Ana",
          isAdmin: false,
        }
      : null,
}));
const resume = vi.fn(async () => {});
vi.mock("@/hooks/useResumeSession", () => ({ useResumeSession: () => ({ resume, busy: false }) }));
vi.mock("@/services/api/oauth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/api/oauth")>()),
  oauthApi: { getOAuthRequest: vi.fn(), decideOAuthRequest: vi.fn() },
}));

const api = oauthApi as unknown as {
  getOAuthRequest: ReturnType<typeof vi.fn>;
  decideOAuthRequest: ReturnType<typeof vi.fn>;
};

const ID = "Zk3v9QpL0mXa_7-bYc2dEfGhIjKlMnOpQrStUvWxYz0";
const CLAUDE = {
  client_name: "Claude",
  client_uri: "https://claude.ai",
  logo_uri: "https://evil.example/logo.png",
  redirect_host: "claude.ai",
  resource: "https://brainstorm.world/mcp",
  expires_at: "2026-12-03T12:10:00Z",
};

function status(code: number, message = "nope") {
  return Object.assign(new Error(message), { status: code });
}

const assign = vi.hoisted(() => vi.fn());
vi.mock("@/lib/oauthConsent", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/oauthConsent")>()),
  leaveTo: assign,
}));

function renderAt(query: string) {
  window.history.pushState({}, "", `/connect${query}`);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <ConnectPage />
    </QueryClientProvider>,
  );
  return { ...view, qc };
}

/** Back to a page the browser kept whole (the back/forward cache), as `pageshow` says. */
function restoreFromBackForwardCache() {
  const event = new Event("pageshow") as Event & { persisted: boolean };
  Object.defineProperty(event, "persisted", { value: true });
  act(() => void window.dispatchEvent(event));
}

beforeEach(() => {
  vi.resetAllMocks();
  who.session = true;
  who.account = true;
  api.getOAuthRequest.mockResolvedValue(CLAUDE);
});
afterEach(() => {
  who.session = true;
  who.account = true;
  vi.useRealTimers();
});

describe("ConnectPage: the request", () => {
  it("asks for the request named in the link and shows the app and where its access goes", async () => {
    renderAt(`?request=${ID}`);
    expect(await screen.findByTestId("connect-redirect-host")).toHaveTextContent("claude.ai");
    expect(api.getOAuthRequest).toHaveBeenCalledWith(ID);
    expect(screen.getByTestId("page-connect")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Claude wants to use Brainstorm as you");
    expect(screen.getByText(/Read your trust graph and Brainstorm account as you/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is published or signed with your keys/)).toBeInTheDocument();
    const site = screen.getByRole("link", { name: /claude\.ai/ });
    expect(site).toHaveAttribute("href", "https://claude.ai/");
    expect(site).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  // A picture from the app could be anyone's logo; the address is what to check.
  it("never draws the app's logo", async () => {
    const { container } = renderAt(`?request=${ID}`);
    await screen.findByTestId("connect-allow");
    expect(container.querySelector('img[src*="evil.example"]')).toBeNull();
  });

  // Anyone can call their app Claude and name claude.ai as its website: only the return address vouches for it.
  it("names, without linking, a website on another site than where the access goes", async () => {
    api.getOAuthRequest.mockResolvedValue({ ...CLAUDE, redirect_host: "evil.example" });
    renderAt(`?request=${ID}`);
    const site = await screen.findByTestId("connect-app-website");
    expect(site).toHaveTextContent("Says its website is claude.ai");
    expect(within(site).queryByRole("link")).toBeNull();
    expect(screen.getByText(/The name above is what the app calls itself/)).toBeInTheDocument();
  });

  it("says the name is the app's own for every kind of address", async () => {
    api.getOAuthRequest.mockResolvedValue({ ...CLAUDE, client_name: "Claude Code", redirect_host: "127.0.0.1:33418" });
    renderAt(`?request=${ID}`);
    expect(await screen.findByText(/The name above is what the app calls itself/)).toBeInTheDocument();
    expect(within(screen.getByTestId("connect-app-website")).queryByRole("link")).toBeNull();
  });

  // A right-to-left override in the name would reverse the heading around it.
  it("prints an app's name and address isolated, without invisible format characters", async () => {
    api.getOAuthRequest.mockResolvedValue({
      ...CLAUDE,
      client_name: "\u202eedualC\u200b",
      redirect_host: "claude.ai\u2066",
    });
    renderAt(`?request=${ID}`);
    const name = await screen.findByTestId("connect-app-name");
    expect(name.tagName).toBe("BDI");
    expect(name.textContent).toBe("edualC");
    expect(screen.getByTestId("connect-redirect-host").textContent).toBe("claude.ai");
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass("break-words");
  });

  it("leaves out a website that isn't a web address", async () => {
    api.getOAuthRequest.mockResolvedValue({ ...CLAUDE, client_uri: "javascript:alert(1)" });
    renderAt(`?request=${ID}`);
    await screen.findByTestId("connect-allow");
    expect(screen.queryByTestId("connect-app-website")).toBeNull();
  });

  it("says an app on this device is one", async () => {
    api.getOAuthRequest.mockResolvedValue({ ...CLAUDE, client_name: "Claude Code", redirect_host: "127.0.0.1:33418" });
    renderAt(`?request=${ID}`);
    await screen.findByTestId("connect-allow");
    expect(screen.getByText(/An app running on this device/)).toBeInTheDocument();
  });

  it("a link without a request asks nothing and says to start again", () => {
    renderAt("");
    expect(screen.getByTestId("connect-error")).toHaveTextContent(/start connecting again/);
    // The whole problem is the alert, its title included.
    expect(screen.getByRole("alert")).toHaveTextContent(/This link is incomplete/);
    expect(api.getOAuthRequest).not.toHaveBeenCalled();
  });

  it("a request id that isn't one of the server's is treated the same way", () => {
    renderAt("?request=%3Cscript%3E");
    expect(screen.getByTestId("connect-error")).toBeInTheDocument();
    expect(api.getOAuthRequest).not.toHaveBeenCalled();
  });

  it("an unknown or expired request says so", async () => {
    api.getOAuthRequest.mockRejectedValue(status(404));
    renderAt(`?request=${ID}`);
    expect(await screen.findByTestId("connect-expired")).toHaveTextContent(/start connecting again/);
    expect(screen.queryByTestId("connect-allow")).toBeNull();
  });

  it("any other failure to load offers to try again", async () => {
    api.getOAuthRequest.mockRejectedValueOnce(new OAuthRequestError("Bad gateway", 502));
    renderAt(`?request=${ID}`);
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(
      "Bad gateway. Check your connection and try again.",
    );
    fireEvent.click(screen.getByTestId("connect-retry"));
    expect(await screen.findByTestId("connect-allow")).toBeInTheDocument();
    expect(api.getOAuthRequest).toHaveBeenCalledTimes(2);
  });
});

describe("ConnectPage: what a failure says", () => {
  // The browser's own words ("signal timed out", "Failed to fetch") aren't sentences for people.
  it("a load that timed out says Brainstorm didn't answer", async () => {
    api.getOAuthRequest.mockRejectedValue(new DOMException("signal timed out", "TimeoutError"));
    renderAt(`?request=${ID}`);
    const error = await screen.findByTestId("connect-error");
    expect(error).toHaveTextContent("Brainstorm didn't answer. Check your connection and try again.");
    expect(error).not.toHaveTextContent("signal timed out");
  });

  it("a refusal without a reason says the same, not the status", async () => {
    api.getOAuthRequest.mockRejectedValue(new OAuthRequestError("Couldn't load the request (502)", 502, true));
    renderAt(`?request=${ID}`);
    const error = await screen.findByTestId("connect-error");
    expect(error).toHaveTextContent("Brainstorm didn't answer. Check your connection and try again.");
    expect(error).not.toHaveTextContent("(502)");
  });

  it("an answer lost on the way says it didn't reach Brainstorm", async () => {
    api.decideOAuthRequest.mockRejectedValue(new TypeError("Failed to fetch"));
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    const error = await screen.findByTestId("connect-error");
    expect(error).toHaveTextContent("Your answer didn't reach Brainstorm. Nothing was sent to the app; try again.");
    expect(error).not.toHaveTextContent("Failed to fetch");
  });
});

describe("ConnectPage: who answers", () => {
  it("someone with no account sees the app and a sign-in that comes back here", async () => {
    who.account = false;
    who.session = false;
    renderAt(`?request=${ID}`);
    const signIn = await screen.findByTestId("connect-signin");
    expect(signIn).toHaveAttribute("href", `/login?next=${encodeURIComponent(`/connect?request=${ID}`)}`);
    expect(screen.getByTestId("connect-redirect-host")).toHaveTextContent("claude.ai");
    expect(screen.queryByTestId("connect-allow")).toBeNull();
    expect(screen.queryByTestId("connect-account")).toBeNull();
  });

  it("an account whose Session lapsed is offered Reconnect, not a sign-in", async () => {
    who.session = false;
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-reconnect"));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("connect-signin")).toBeNull();
    expect(screen.queryByTestId("connect-allow")).toBeNull();
  });

  it("shows who is signed in, with a way to answer as someone else", async () => {
    renderAt(`?request=${ID}`);
    const account = await screen.findByTestId("connect-account");
    expect(account).toHaveTextContent("Ana");
    expect(account).toHaveTextContent("npub17ngcvm5…r5qjta");
    expect(screen.getByTestId("connect-revoke-hint")).toHaveAttribute("href", "/settings?focus=connected-apps");
    expect(screen.getByTestId("connect-revoke-hint")).toHaveTextContent("Settings › Connected apps");
    expect(screen.getByTestId("connect-switch-account")).toHaveAttribute(
      "href",
      `/login?add=1&next=${encodeURIComponent(`/connect?request=${ID}`)}`,
    );
  });
});

describe("ConnectPage: the answer", () => {
  it("Allow sends the answer and follows the server back to the app", async () => {
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "https://claude.ai/api/mcp/auth_callback?code=c&state=s" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=c&state=s"));
    expect(api.decideOAuthRequest).toHaveBeenCalledWith(ID, true);
    expect(screen.getByTestId("connect-redirecting")).toHaveTextContent("Taking you back to Claude");
  });

  it("Deny sends the refusal and follows the server back too", async () => {
    api.decideOAuthRequest.mockResolvedValue({
      redirect_to: "https://claude.ai/api/mcp/auth_callback?error=access_denied&state=s",
    });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-deny"));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(api.decideOAuthRequest).toHaveBeenCalledWith(ID, false);
    expect(screen.getByTestId("connect-redirecting")).toHaveTextContent(/wasn't given access/);
  });

  it("an app on this device is followed back to its own port", async () => {
    api.getOAuthRequest.mockResolvedValue({ ...CLAUDE, redirect_host: "127.0.0.1" });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "http://127.0.0.1:33418/callback?code=c" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("http://127.0.0.1:33418/callback?code=c"));
  });

  it("both buttons wait while the answer is on its way", async () => {
    let answer: (v: { redirect_to: string }) => void = () => {};
    api.decideOAuthRequest.mockReturnValue(new Promise((r) => (answer = r)));
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(screen.getByTestId("connect-allow")).toBeDisabled());
    expect(screen.getByTestId("connect-deny")).toBeDisabled();
    fireEvent.click(screen.getByTestId("connect-deny"));
    expect(api.decideOAuthRequest).toHaveBeenCalledTimes(1);
    answer({ redirect_to: "https://claude.ai/cb?code=c" });
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
  });

  it.each([
    ["a script", "javascript:alert(document.cookie)"],
    ["another host", "https://evil.example/cb?code=c"],
    ["a look-alike host", "https://claude.ai.evil.example/cb?code=c"],
    ["not a URL", "not a url"],
  ])("refuses to follow %s", async (_what, redirect_to) => {
    api.decideOAuthRequest.mockResolvedValue({ redirect_to });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(/didn't follow it/);
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByTestId("connect-allow")).toBeNull();
  });

  it("a request that expired while open says so", async () => {
    api.decideOAuthRequest.mockRejectedValue(status(404));
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-expired")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("any other failure keeps the choice open to try again", async () => {
    api.decideOAuthRequest.mockRejectedValueOnce(new OAuthRequestError("Something broke", 500));
    api.decideOAuthRequest.mockResolvedValueOnce({ redirect_to: "https://claude.ai/cb?code=c" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(
      "Something broke. Nothing was sent to the app; try again.",
    );
    expect(screen.getByTestId("connect-allow")).toBeEnabled();
    fireEvent.click(screen.getByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=c"));
  });

  // Another tab switching account clears the query cache (CrossTabIdentity) while the answer is on its way:
  // the server has issued the code by then, so the page still follows it.
  it("an account switch in another tab during the answer still sends the browser back", async () => {
    let answer: (v: { redirect_to: string }) => void = () => {};
    api.decideOAuthRequest.mockReturnValue(new Promise((r) => (answer = r)));
    const { qc } = renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    api.getOAuthRequest.mockRejectedValue(status(404)); // used up, if asked again
    act(() => qc.clear());
    await act(async () => answer({ redirect_to: "https://claude.ai/cb?code=c" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/cb?code=c"));
    expect(screen.getByTestId("connect-redirecting")).toHaveTextContent("Taking you back to Claude");
    expect(screen.queryByTestId("connect-error")).toBeNull();
    expect(screen.queryByTestId("connect-expired")).toBeNull();
  });

  // Back from the app, the browser may show this page as it was left, spinning for good.
  it("restored from the back/forward cache after leaving, says the request is used up", async () => {
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "https://claude.ai/cb?code=c" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    restoreFromBackForwardCache();
    expect(screen.getByTestId("connect-expired")).toBeInTheDocument();
    expect(screen.queryByTestId("connect-redirecting")).toBeNull();
  });

  it("a page restored before any answer is left as it was", async () => {
    renderAt(`?request=${ID}`);
    await screen.findByTestId("connect-allow");
    restoreFromBackForwardCache();
    expect(screen.getByTestId("connect-allow")).toBeInTheDocument();
  });

  // The key needs unlocking to renew the Session: the account is fine, it has to be asked.
  it("a Session that needs the person to renew it offers Reconnect, then the choice again", async () => {
    api.decideOAuthRequest.mockRejectedValue(Object.assign(new Error("deferred"), { name: "SessionDeferredError" }));
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    fireEvent.click(await screen.findByTestId("connect-reconnect"));
    expect(resume).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId("connect-allow")).toBeEnabled();
    expect(screen.queryByTestId("connect-error")).toBeNull();
  });

  // A 401 the silent renewal couldn't heal clears the Session (services/api/core); the page follows.
  it("a Session lost on the way offers Reconnect", async () => {
    api.decideOAuthRequest.mockImplementation(async () => {
      who.session = false;
      throw new Error("Session expired. Please log in again.");
    });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-reconnect")).toBeInTheDocument();
    expect(screen.queryByTestId("connect-allow")).toBeNull();
  });
});

const CURSOR_CB = "cursor://anysphere.cursor-retrieval/oauth/callback";
const CURSOR = {
  client_name: "Cursor",
  client_uri: "https://cursor.com",
  redirect_kind: "app",
  redirect_uri: CURSOR_CB,
  redirect_host: "cursor://anysphere.cursor-retrieval",
  resource: "https://brainstorm.world/mcp",
  expires_at: "2026-12-03T12:10:00Z",
};

describe("ConnectPage: an app on this device with a scheme of its own", () => {
  it("warns, with the scheme, that access goes to an app on this device", async () => {
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    renderAt(`?request=${ID}`);
    const warning = await screen.findByTestId("connect-app-warning");
    expect(warning).toHaveTextContent(
      "This hands access to an app on this device that registered cursor:. Only allow it if you just started connecting from that app.",
    );
    expect(screen.getByTestId("connect-redirect-host")).toHaveTextContent("cursor://anysphere.cursor-retrieval");
    expect(screen.queryByText(/Continue only if you recognise this address/)).toBeNull();
  });

  it("signed out, the warning is there before signing in", async () => {
    who.account = false;
    who.session = false;
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    renderAt(`?request=${ID}`);
    expect(await screen.findByTestId("connect-app-warning")).toHaveTextContent("cursor:");
    expect(screen.getByTestId("connect-signin")).toBeInTheDocument();
  });

  it("Allow hands the answer to the app, says so, and after a moment what to do if it didn't open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: `${CURSOR_CB}?code=c&state=s` });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`${CURSOR_CB}?code=c&state=s`));
    const leaving = screen.getByTestId("connect-redirecting");
    expect(leaving).toHaveTextContent("Opening cursor on this device…");
    expect(leaving).toHaveTextContent("Cursor can now use Brainstorm as you.");
    expect(screen.queryByTestId("connect-app-fallback")).toBeNull();

    act(() => vi.advanceTimersByTime(APP_OPEN_GRACE_MS - 1000));
    expect(screen.queryByTestId("connect-app-fallback")).toBeNull();
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByTestId("connect-app-fallback")).toHaveTextContent(
      "If the app didn't open, open it again. If it still doesn't, return to it and start connecting again.",
    );
  });

  // The browser's "Open Cursor?" prompt dismissed: the code is still unredeemed, so try once more.
  it("offers to open the app again with the same answer once it may not have opened", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: `${CURSOR_CB}?code=c&state=s` });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("connect-app-reopen")).toBeNull();
    act(() => vi.advanceTimersByTime(APP_OPEN_GRACE_MS));
    fireEvent.click(screen.getByTestId("connect-app-reopen"));
    expect(assign).toHaveBeenCalledTimes(2);
    expect(assign).toHaveBeenLastCalledWith(`${CURSOR_CB}?code=c&state=s`);
    expect(api.decideOAuthRequest).toHaveBeenCalledTimes(1);
  });

  it("an account switch in another tab while handing it to the app still says it opened", async () => {
    let answer: (v: { redirect_to: string }) => void = () => {};
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockReturnValue(new Promise((r) => (answer = r)));
    const { qc } = renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    api.getOAuthRequest.mockRejectedValue(status(404));
    act(() => qc.clear());
    await act(async () => answer({ redirect_to: `${CURSOR_CB}?code=c` }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`${CURSOR_CB}?code=c`));
    await act(async () => {});
    expect(screen.getByTestId("connect-redirecting")).toHaveTextContent("Opening cursor on this device…");
  });

  // A refusal is no reason to open whatever app holds the scheme: the page just says no, here.
  it("Deny tells the server and opens nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: `${CURSOR_CB}?error=access_denied&state=s` });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-deny"));
    const denied = await screen.findByTestId("connect-denied");
    expect(api.decideOAuthRequest).toHaveBeenCalledWith(ID, false);
    expect(denied).toHaveTextContent("You said no. You can close this page.");
    expect(denied).toHaveTextContent("Cursor wasn't given access.");
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByTestId("connect-redirecting")).toBeNull();
    act(() => vi.advanceTimersByTime(APP_OPEN_GRACE_MS));
    expect(screen.queryByTestId("connect-app-fallback")).toBeNull();
  });

  it("Deny says no without following even an address it couldn't have followed", async () => {
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "ms-word:ofe|u|https://evil.example/a.docx?error=x" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-deny"));
    expect(await screen.findByTestId("connect-denied")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it("a reverse-domain scheme without an authority works too", async () => {
    api.getOAuthRequest.mockResolvedValue({
      ...CURSOR,
      client_name: "Example",
      redirect_uri: "com.example.app:/oauth2redirect",
      redirect_host: "com.example.app:",
    });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "com.example.app:/oauth2redirect?code=c" });
    renderAt(`?request=${ID}`);
    expect(await screen.findByTestId("connect-app-warning")).toHaveTextContent("registered com.example.app:.");
    fireEvent.click(screen.getByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("com.example.app:/oauth2redirect?code=c"));
    expect(screen.getByTestId("connect-redirecting")).toHaveTextContent("Opening com.example.app on this device…");
  });

  it.each([
    ["another scheme", "vscode://anysphere.cursor-retrieval/oauth/callback?code=c"],
    ["a look-alike authority", "cursor://anysphere.cursor-retrieval.evil/oauth/callback?code=c"],
    ["a script", "javascript:alert(document.cookie)"],
    ["a website", "https://evil.example/cb?code=c"],
  ])("refuses to follow %s", async (_what, redirect_to) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(/didn't follow it/);
    expect(assign).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(APP_OPEN_GRACE_MS));
    expect(screen.queryByTestId("connect-app-fallback")).toBeNull();
  });

  // The review's probes: an OS handler's scheme, and a URI that isn't under the address shown.
  it.each([
    ["an Office handler", "ms-word:ofe|u|https://evil.example/a.docx", "ms-word:"],
    ["a Windows search handler", "search-ms:query=a&crumb=location:%5C%5Cevil%5Cs", "search-ms:"],
    [
      "the App Store's installer",
      "itms-services://?action=download-manifest&url=https://evil.example/m",
      "itms-services:",
    ],
    ["a scheme other than the one shown", "evil://y", "cursor://x"],
  ])("refuses to hand the code to %s", async (_what, uri, host) => {
    api.getOAuthRequest.mockResolvedValue({ ...CURSOR, redirect_uri: uri, redirect_host: host });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: `${uri}?code=1` });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(/didn't follow it/);
    expect(assign).not.toHaveBeenCalled();
  });

  it("the prefix trick on a short authority is refused", async () => {
    api.getOAuthRequest.mockResolvedValue({ ...CURSOR, redirect_uri: "cursor://x", redirect_host: "cursor://x" });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "cursor://x.evil?code=c" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("ConnectPage: a website or an app listening on this device, from a server that says the kind", () => {
  it("follows the registered URI and shows no app warning", async () => {
    api.getOAuthRequest.mockResolvedValue({
      ...CLAUDE,
      redirect_kind: "web",
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "https://claude.ai/api/mcp/auth_callback?code=c&state=s" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(screen.queryByTestId("connect-app-warning")).toBeNull();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://claude.ai/api/mcp/auth_callback?code=c&state=s"));
    expect(screen.getByTestId("connect-redirecting")).toHaveTextContent("Taking you back to Claude");
  });

  it("refuses a website over plain http", async () => {
    api.getOAuthRequest.mockResolvedValue({
      ...CLAUDE,
      redirect_kind: "web",
      redirect_uri: "http://claude.ai/api/mcp/auth_callback",
    });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "http://claude.ai/api/mcp/auth_callback?code=c" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(/didn't follow it/);
    expect(assign).not.toHaveBeenCalled();
  });

  it("refuses another path on the same host", async () => {
    api.getOAuthRequest.mockResolvedValue({
      ...CLAUDE,
      redirect_kind: "web",
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "https://claude.ai/somewhere-else?code=c" });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    expect(await screen.findByTestId("connect-error")).toHaveTextContent(/didn't follow it/);
    expect(assign).not.toHaveBeenCalled();
  });

  it("says a loopback address is an app on this device, from the kind", async () => {
    api.getOAuthRequest.mockResolvedValue({
      ...CLAUDE,
      client_name: "Claude Code",
      redirect_kind: "loopback",
      redirect_uri: "http://localhost:33418/callback",
      redirect_host: "localhost:33418",
    });
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "http://localhost:33418/callback?code=c" });
    renderAt(`?request=${ID}`);
    expect(await screen.findByText(/An app running on this device/)).toBeInTheDocument();
    expect(screen.queryByTestId("connect-app-warning")).toBeNull();
    fireEvent.click(screen.getByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("http://localhost:33418/callback?code=c"));
  });
});

describe("ConnectPage: inside another site's frame", () => {
  // Clickjacking: a site that frames /connect could steer a click onto Allow.
  it("shows no request and no Allow, and offers the page on its own", async () => {
    const top = vi.spyOn(window, "top", "get").mockReturnValue({} as Window);
    try {
      renderAt(`?request=${ID}`);
      const framed = screen.getByTestId("connect-framed");
      expect(framed).toHaveTextContent(/can't be answered inside another site/);
      expect(within(framed).getByRole("link")).toHaveAttribute("href", `/connect?request=${ID}`);
      expect(within(framed).getByRole("link")).toHaveAttribute("target", "_blank");
      expect(screen.queryByTestId("connect-allow")).toBeNull();
      expect(api.getOAuthRequest).not.toHaveBeenCalled();
    } finally {
      top.mockRestore();
    }
  });
});

describe("ConnectPage: what a screen reader hears", () => {
  it("after Allow, focus moves to the new heading and the outcome is announced in a region that was there all along", async () => {
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: "https://claude.ai/cb?code=c" });
    renderAt(`?request=${ID}`);
    const announcer = await screen.findByTestId("connect-announce");
    expect(announcer).toHaveAttribute("role", "status");
    expect(announcer).toBeEmptyDOMElement();
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(screen.getByTestId("connect-announce")).toBe(announcer);
    expect(announcer).toHaveTextContent("It can now use Brainstorm as you.");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    expect(document.activeElement).toHaveTextContent("Taking you back to Claude");
  });

  it("an app that doesn't open is announced too, after the wait", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: `${CURSOR_CB}?code=c` });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-allow"));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(document.activeElement).toHaveTextContent("Opening cursor on this device…");
    act(() => vi.advanceTimersByTime(APP_OPEN_GRACE_MS));
    expect(screen.getByTestId("connect-announce")).toHaveTextContent(
      "If the app didn't open, open it again. If it still doesn't, return to it and start connecting again.",
    );
  });

  it("an app's Deny moves focus to what happened", async () => {
    api.getOAuthRequest.mockResolvedValue(CURSOR);
    api.decideOAuthRequest.mockResolvedValue({ redirect_to: `${CURSOR_CB}?error=access_denied` });
    renderAt(`?request=${ID}`);
    fireEvent.click(await screen.findByTestId("connect-deny"));
    await screen.findByTestId("connect-denied");
    expect(document.activeElement).toHaveTextContent("You said no. You can close this page.");
  });
});
