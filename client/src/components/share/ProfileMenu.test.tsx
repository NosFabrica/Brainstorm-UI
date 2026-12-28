/**
 * The profile's ⋯ menu, now for everyone: copies of the keys and "Open in"
 * for any visitor; Mute and Report lead it for a signed-in viewer on someone
 * else's page; the admin's Advanced view stays last. Before, a signed-out
 * visitor had no menu at all (team feedback, 2026-09-08).
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { nip19 } from "nostr-tools";
import sharePage from "../../pages/SharePage.tsx?raw";
import { useListEdits } from "@/lib/listEdits";
import { ProfileMenu } from "./ProfileMenu";

const copyMock = vi.fn(async (_text: string) => true);
const copyPromisedMock = vi.fn(async (_text: Promise<string>, _fallback: string) => true);
vi.mock("@/lib/clipboard", () => ({
  dialogOf: () => null,
  copyToClipboard: (text: string) => copyMock(text),
  copyPromisedText: (text: Promise<string>, fallback: string) => copyPromisedMock(text, fallback),
}));
const toast = vi.fn();
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/accounts/signing", () => ({ activeAccount: () => ({ pubkey: "e".repeat(64) }) }));
const muteUser = vi.fn(async (_pk: string) => ({ success: true }));
const unmuteUser = vi.fn(async (_pk: string) => ({ success: true }));
const reportUser = vi.fn(async (_pk: string, _reason: string) => ({ success: true }));
const unreportUser = vi.fn(async (_pk: string) => ({ success: true }));
vi.mock("@/services/socialActions", () => ({
  muteUser: (pk: string) => muteUser(pk),
  unmuteUser: (pk: string) => unmuteUser(pk),
  reportUser: (pk: string, reason: string) => reportUser(pk, reason),
  unreportUser: (pk: string) => unreportUser(pk),
}));

const PK = "a".repeat(64);
const npub = nip19.npubEncode(PK);
const RELAYS = ["wss://one.example", "wss://two.example"];
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/124.0 Safari/537.36";

const LONG = `https://brainstorm.world/p/${npub}`;
const SHORT = "https://brainstorm.world/s/AB3XK9QZ";
const onReview = vi.fn();
function menuFor(
  viewer: { loggedIn: boolean; isOwner: boolean; isAdmin: boolean },
  extra: Partial<{
    initialMuted: boolean;
    alreadyReported: boolean;
    review: "write" | "edit" | null;
    link: { url: string; mint?: () => Promise<string> };
  }> = {},
) {
  render(
    <ProfileMenu
      pubkey={PK}
      npub={npub}
      relays={RELAYS}
      viewer={viewer}
      initialMuted={extra.initialMuted ?? false}
      alreadyReported={extra.alreadyReported ?? false}
      searchHref={`/search?from=${npub}`}
      review={extra.review === undefined ? (viewer.loggedIn && !viewer.isOwner ? "write" : null) : extra.review}
      onReview={onReview}
      link={extra.link}
      ua={MAC}
    />,
  );
}
const open = async () => {
  fireEvent.pointerDown(screen.getByTestId("share-actions-menu"), { button: 0, ctrlKey: false });
  return screen.findByRole("menu");
};

beforeEach(() => {
  copyMock.mockClear();
  copyPromisedMock.mockClear();
  toast.mockClear();
  onReview.mockClear();
  muteUser.mockClear();
  muteUser.mockResolvedValue({ success: true });
});

describe("ProfileMenu", () => {
  it("signed out: the copies and Open in, and nothing to mute, report or administer", async () => {
    menuFor({ loggedIn: false, isOwner: false, isAdmin: false });
    const menu = await open();
    expect(within(menu).getByTestId("menu-copy-npub")).toBeInTheDocument();
    expect(within(menu).getByTestId("menu-copy-hex")).toBeInTheDocument();
    expect(within(menu).getByTestId("menu-copy-nprofile")).toBeInTheDocument();
    expect(within(menu).getByTestId("open-primal")).toBeInTheDocument();
    expect(within(menu).queryByTestId("share-mute")).toBeNull();
    expect(within(menu).queryByTestId("share-report")).toBeNull();
    expect(within(menu).queryByTestId("share-advanced-view")).toBeNull();
  });

  it("signed in on someone else's page, Mute and Report lead the menu", async () => {
    menuFor({ loggedIn: true, isOwner: false, isAdmin: false });
    const menu = await open();
    const mute = within(menu).getByTestId("share-mute");
    expect(within(menu).getByTestId("share-report")).toBeInTheDocument();
    expect(
      mute.compareDocumentPosition(within(menu).getByTestId("menu-copy-npub")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("the owner gets the copies and Open in, nothing to mute", async () => {
    menuFor({ loggedIn: true, isOwner: true, isAdmin: false });
    const menu = await open();
    expect(within(menu).getByTestId("menu-copy-npub")).toBeInTheDocument();
    expect(within(menu).queryByTestId("share-mute")).toBeNull();
    expect(within(menu).queryByTestId("share-report")).toBeNull();
  });

  it("an admin gets Advanced view last, into the deep-dive", async () => {
    menuFor({ loggedIn: true, isOwner: false, isAdmin: true });
    const menu = await open();
    const advanced = within(menu).getByTestId("share-advanced-view");
    expect(advanced).toHaveAttribute("href", `/profile/${npub}`);
    expect(
      within(menu).getByTestId("open-primal").compareDocumentPosition(advanced) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("Mute publishes and flips to Unmute; a refusal reverts with a toast", async () => {
    menuFor({ loggedIn: true, isOwner: false, isAdmin: false });
    let menu = await open();
    fireEvent.click(within(menu).getByTestId("share-mute"));
    await waitFor(() => expect(muteUser).toHaveBeenCalledWith(PK));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Muted" })));
    menu = await open();
    expect(within(menu).getByTestId("share-mute")).toHaveTextContent("Unmute");
    unmuteUser.mockResolvedValueOnce({ success: false, error: "relay refused" } as { success: boolean });
    fireEvent.click(within(menu).getByTestId("share-mute"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" })));
    menu = await open();
    expect(within(menu).getByTestId("share-mute")).toHaveTextContent("Unmute");
  });

  it("Mute shows at once, before a relay has answered, and comes back when it is refused", async () => {
    let land!: (res: { success: boolean }) => void;
    muteUser.mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    menuFor({ loggedIn: true, isOwner: false, isAdmin: false });
    fireEvent.click(within(await open()).getByTestId("share-mute"));
    expect(within(await open()).getByTestId("share-mute")).toHaveTextContent("Unmute");
    expect(toast).not.toHaveBeenCalled();
    land({ success: false });
    await waitFor(() => expect(screen.getByTestId("share-mute")).toHaveTextContent(/^Mute$/));
  });

  it("follows a relationship that arrives late, and waits for a mute that is on its way", async () => {
    // As the page draws it: what the reader mutes, edits still on their way applied, handed down as a prop.
    const ME = "e".repeat(64);
    function Page({ late = false }: { late?: boolean }) {
      const muted = useListEdits(10000, ME).add.has(PK);
      return (
        <ProfileMenu
          pubkey={PK}
          npub={npub}
          relays={RELAYS}
          viewer={{ loggedIn: true, isOwner: false, isAdmin: false }}
          initialMuted={muted}
          alreadyReported={late}
          searchHref="/search"
          review={null}
          ua={MAC}
        />
      );
    }
    let land!: (res: { success: boolean }) => void;
    muteUser.mockReturnValueOnce(new Promise((resolve) => (land = resolve)));
    const { rerender } = render(<Page />);
    rerender(<Page late />);
    let menu = await open();
    expect(within(menu).getByTestId("share-report")).toHaveTextContent("Undo report");
    fireEvent.click(within(menu).getByTestId("share-mute"));
    menu = await open();
    expect(within(menu).getByTestId("share-mute")).toHaveTextContent("Unmute");
    expect(within(menu).getByTestId("share-mute")).toHaveAttribute("aria-disabled", "true");
    land({ success: false });
    await waitFor(() => expect(screen.getByTestId("share-mute")).toHaveTextContent(/^Mute$/));
  });

  it("a report can be taken back: Undo report deletes it and offers Report again", async () => {
    menuFor({ loggedIn: true, isOwner: false, isAdmin: false }, { alreadyReported: true });
    const menu = await open();
    fireEvent.click(within(menu).getByText("Undo report"));
    await waitFor(() => expect(unreportUser).toHaveBeenCalledWith(PK));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Report removed" })));
    const again = await open();
    expect(within(again).getByTestId("share-report")).toHaveTextContent("Report");
  });

  it("Copy nprofile carries the person's relays; Copy public key copies the raw hex", async () => {
    menuFor({ loggedIn: false, isOwner: false, isAdmin: false });
    const menu = await open();
    fireEvent.click(within(menu).getByTestId("menu-copy-nprofile"));
    await waitFor(() => expect(copyMock).toHaveBeenCalled());
    const decoded = nip19.decode(copyMock.mock.calls[0][0]);
    expect(decoded.type).toBe("nprofile");
    expect(decoded.data).toMatchObject({ pubkey: PK, relays: RELAYS });
    fireEvent.click(within(menu).getByTestId("menu-copy-hex"));
    await waitFor(() => expect(copyMock).toHaveBeenLastCalledWith(PK));
  });

  it("the three copy rows say what each key is for", async () => {
    menuFor({ loggedIn: false, isOwner: false, isAdmin: false });
    const menu = await open();
    expect(within(menu).getByTestId("menu-copy-npub-hint")).toHaveTextContent(
      "Their public key, for Nostr apps and mentions",
    );
    expect(within(menu).getByTestId("menu-copy-hex-hint")).toHaveTextContent(
      "The raw key, for developers and relay tools",
    );
    expect(within(menu).getByTestId("menu-copy-nprofile-hint")).toHaveTextContent(
      "Their key plus the relays that have their posts",
    );
  });

  // The icon row above the profile (magnifier, pen, bubble) was three bare
  // glyphs nobody could read; those actions now live here, labelled, first.
  describe("the actions that used to be bare icons", () => {
    it("signed in on someone else's page: Write a review and Search their posts lead, before Mute", async () => {
      menuFor({ loggedIn: true, isOwner: false, isAdmin: false });
      const menu = await open();
      const review = within(menu).getByTestId("share-review");
      const search = within(menu).getByTestId("share-search-posts");
      expect(review).toHaveTextContent("Write a review");
      expect(search).toHaveTextContent("Search their posts");
      expect(search).toHaveAttribute("href", `/search?from=${npub}`);
      const mute = within(menu).getByTestId("share-mute");
      expect(review.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(search.compareDocumentPosition(mute) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.click(review);
      expect(onReview).toHaveBeenCalledTimes(1);
    });

    it("once you have reviewed them, the row reads Edit your review", async () => {
      menuFor({ loggedIn: true, isOwner: false, isAdmin: false }, { review: "edit" });
      const menu = await open();
      expect(within(menu).getByTestId("share-review")).toHaveTextContent("Edit your review");
    });

    it("signed out: search is public so it stays; there is nothing to review", async () => {
      menuFor({ loggedIn: false, isOwner: false, isAdmin: false });
      const menu = await open();
      expect(within(menu).getByTestId("share-search-posts")).toBeInTheDocument();
      expect(within(menu).queryByTestId("share-review")).toBeNull();
    });

    it("on your own page: search your posts, no review of yourself", async () => {
      menuFor({ loggedIn: true, isOwner: true, isAdmin: false });
      const menu = await open();
      expect(within(menu).getByTestId("share-search-posts")).toHaveTextContent("Search your posts");
      expect(within(menu).queryByTestId("share-review")).toBeNull();
    });
  });

  it("Copy link leads the copies and copies the short link, the long one standing by", async () => {
    menuFor({ loggedIn: false, isOwner: false, isAdmin: false }, { link: { url: LONG, mint: async () => SHORT } });
    const menu = await open();
    const link = within(menu).getByTestId("menu-copy-link");
    expect(link).toHaveTextContent("Copy link");
    expect(
      link.compareDocumentPosition(within(menu).getByTestId("menu-copy-npub")) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(link);
    await waitFor(() => expect(copyPromisedMock).toHaveBeenCalledTimes(1));
    const [text, fallback] = copyPromisedMock.mock.calls[0];
    expect(await text).toBe(SHORT);
    expect(fallback).toBe(LONG);
    expect(copyMock).not.toHaveBeenCalled();
  });

  it("Copy link without a shortener copies the long link", async () => {
    menuFor({ loggedIn: false, isOwner: false, isAdmin: false }, { link: { url: LONG } });
    fireEvent.click(within(await open()).getByTestId("menu-copy-link"));
    await waitFor(() => expect(copyMock).toHaveBeenCalledWith(LONG));
  });
});

it("is not remounted by the page when the relationship changes: the flip itself changes it", () => {
  const props = sharePage.match(/<ProfileMenu\s+key=\{([^}]*)\}/);
  expect(props?.[1]).toBe("pubkey");
});
