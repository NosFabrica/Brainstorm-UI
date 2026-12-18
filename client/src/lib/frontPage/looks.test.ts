// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { loadLook, wearLook } from "./looks";
import { LOOKS } from "./readerSettings";
import { dressPaper, skinCss } from "./skin";
import { parsePage, withPaperCsp } from "./validate";

const PAPER = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>The Lisbon Morning</title><style id="house">body { color: #111; }</style><style>.lead { color: red; }</style></head><body>
<header class="masthead"><h1>The Lisbon Morning</h1></header><h2>The relay held</h2><p>All night.</p></body></html>`;
const NEW = LOOKS.filter((id) => id !== "newsprint");

describe("the looks a published paper can wear", () => {
  it("newsprint is the paper as it was printed, byte for byte", async () => {
    expect(await wearLook(PAPER, "newsprint")).toBe(PAPER);
  });

  it.each(NEW)("%s is set after the paper's own styles, and changes none of its words", async (id) => {
    const worn = parsePage(await wearLook(PAPER, id));
    const styles = [...worn.querySelectorAll("style")];
    expect(styles).toHaveLength(3);
    expect(styles[2].textContent).toContain(".masthead");
    expect(worn.body.innerHTML).toBe(parsePage(PAPER).body.innerHTML);
  });

  it("a paper changes looks: it never wears two", async () => {
    const twice = parsePage(await wearLook(await wearLook(PAPER, "metro"), "velvet"));
    expect(twice.querySelectorAll("style")).toHaveLength(3);
    expect(await wearLook(await wearLook(PAPER, "metro"), "newsprint")).not.toContain("data-paper-look");
  });

  // The published page's policy lets nothing in but pictures over https: no fonts, no files.
  it.each(NEW)("%s asks the network for nothing", async (id) => {
    const css = await loadLook(id);
    expect(css).not.toMatch(/url\(|@import|@font-face|image-set\(/i);
    expect(css).not.toMatch(/<\/style/i);
  });

  it("read back here, the paper is in Brainstorm's look alone", async () => {
    const fromSite = withPaperCsp(await wearLook(PAPER, "metro"));
    const shown = parsePage(dressPaper(fromSite, { theme: "light", fonts: "" }));
    const styles = [...shown.querySelectorAll("style")].map((s) => s.textContent);
    expect(styles).toHaveLength(3);
    expect(styles[2]).toContain(skinCss);
    expect(shown.querySelector("[data-paper-look]")).toBeNull();
  });
});
