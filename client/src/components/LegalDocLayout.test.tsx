// @vitest-environment jsdom
/** The Privacy and Terms pages: how they read may change, what they say may not. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderWithProviders } from "@/test/utils";
import PrivacyPage from "@/pages/PrivacyPage";
import TermsPage from "@/pages/TermsPage";

vi.mock("@/components/InfoPageLayout", () => ({
  InfoPageLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const approved = import.meta.glob("../../../attached_assets/Pasted-BRAINSTORM-*.txt", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const words = (text: string) => text.replace(/\s+/g, " ").trim();
const paragraphs = (doc: string) =>
  Object.entries(approved)
    .find(([path]) => path.includes(doc))![1]
    .split("\n")
    .map(words)
    .filter(Boolean);
/** A heading is shown in ordinary capitals; everything else must match letter for letter. */
const isHeading = (p: string) => p === p.toUpperCase() && (/^\d+\. /.test(p) || /^BRAINSTORM /.test(p));

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

describe.each([
  ["PRIVACY-NOTICE", PrivacyPage],
  ["TERMS-OF-USE", TermsPage],
])("%s", (doc, Page) => {
  it("shows every approved paragraph, word for word and in order", () => {
    renderWithProviders(<Page />);
    const page = words(screen.getByTestId("legal-document").textContent ?? "");
    let from = 0;
    for (const p of paragraphs(doc)) {
      const at = isHeading(p) ? page.toLowerCase().indexOf(p.toLowerCase(), from) : page.indexOf(p, from);
      expect(at, p.slice(0, 90)).toBeGreaterThanOrEqual(from);
      from = at + p.length;
    }
  });
});

describe("the legal pages", () => {
  it("writes headings in ordinary capitals, and keeps names", () => {
    renderWithProviders(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Brainstorm Privacy Notice");
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toContain("1. What information do we collect?");
    expect(headings).toContain("7. Publicly available Nostr data and third-party data");
    expect(headings).toContain("10. Controls for Do-Not-Track features");
    expect(headings).toContain("12. Your privacy rights (California and other states)");
  });

  it("shows what we collect as a list", () => {
    renderWithProviders(<PrivacyPage />);
    const section = within(screen.getByTestId("section-privacy-what-information"));
    expect(section.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Your email address (if you register with an email)",
      "Your Nostr public key (npub) if you authenticate via the Nostr protocol",
      "Payment and billing information (processed by our third-party payment processors; we may not store your full payment card details)",
      "Any other information you choose to provide to us",
    ]);
    expect(section.getByRole("heading", { name: "Where you are" })).toBeInTheDocument();
  });

  it("sets a paragraph's own title apart from its text", () => {
    renderWithProviders(<TermsPage />);
    expect(screen.getByText("Trust Score Disclaimers.").tagName).toBe("STRONG");
    expect(screen.getByText("30-Day Right to Opt Out.").tagName).toBe("STRONG");
  });

  it("jumps to a section from the phone's menu, then puts the menu away", async () => {
    renderWithProviders(<PrivacyPage />);
    const toggle = screen.getByTestId("button-toc-toggle-privacy");
    await userEvent.click(toggle);
    const menu = within(screen.getByTestId("toc-panel-privacy"));
    await userEvent.click(menu.getByRole("button", { name: /how long do we keep your information/i }));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveTextContent("How long do we keep your information?");
  });
});
