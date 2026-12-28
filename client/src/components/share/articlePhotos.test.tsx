// @vitest-environment jsdom
/** An article's photos as they are read: in their place before they load, described, and captioned. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ArticleBody, ArticleCover } from "./ArticleScreen";

vi.mock("@/components/share/NostrRef", () => ({ NostrRef: () => null }));
afterEach(cleanup);

const tram = "https://photos.test/a.jpg";
const tags = [["imeta", `url ${tram}`, "dim 2048x1024", "alt The depot"]];

it("a photo on its own line has its caption under it, and its place before it loads", () => {
  const { container } = render(
    <ArticleBody markdown fromHtml={false} body={`One.\n\n![A yellow tram](${tram} "The last one")`} tags={tags} />,
  );
  const photo = screen.getByRole("img", { name: "A yellow tram" });
  expect(photo.getAttribute("width")).toBe("2048");
  expect(photo.getAttribute("height")).toBe("1024");
  expect(photo.closest("figure")!.querySelector("figcaption")!.textContent).toBe("The last one");
  expect(container.querySelector("p figure")).toBeNull();
});

it("one among words stays among them, and one with no size is still shown", () => {
  const { container } = render(<ArticleBody markdown fromHtml={false} body={`See ![x](${tram}) there.`} />);
  expect(container.querySelector("p img")!.getAttribute("src")).toBe(tram);
  expect(container.querySelector("figure")).toBeNull();
});

it("a cover is shown whole in the shape its writer cut, and any other is trimmed to a band", () => {
  const shown = (dim?: string) => {
    cleanup();
    render(
      <ArticleCover
        tags={[["image", tram], ...(dim ? [["imeta", `url ${tram}`, `dim ${dim}`, "alt The depot"]] : [])]}
      />,
    );
    return document.querySelector("img")!;
  };
  expect(shown("1600x900").className).not.toContain("object-cover");
  expect(shown("1600x900").alt).toBe("The depot");
  expect(shown("900x1600").className).toContain("object-cover");
  expect(shown().className).toContain("object-cover");
});
