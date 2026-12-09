// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PAPER_CSP, parsePage, withPaperCsp } from "./validate";
import { FRAME_CSP, PAPER_GROUND, dressPaper, loadPaperFonts, skinCss } from "./skin";

const edition = withPaperCsp(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>The Lisbon Morning</title>
<style>.sheet { max-width: 1240px; }</style>
</head>
<body>
<div class="sheet">
  <div class="folio"><span>Vol. I · No. 48</span><span>Wednesday, December 9, 2026</span><span>24h to 18:32 UTC</span></div>
  <header class="masthead"><h1><span class="the">The</span>Lisbon Morning</h1></header>
  <p class="first">She said <q>the relay held</q> <a href="https://brainstorm.world/e/nevent1abc">Source</a></p>
</div>
</body>
</html>`);

const policies = (html: string) =>
  Array.from(parsePage(html).querySelectorAll('meta[http-equiv="Content-Security-Policy" i]')).map((m) =>
    m.getAttribute("content"),
  );

describe("dressPaper", () => {
  it("keeps every word and link of the edition, and sets the look after the paper's own styles", () => {
    const dressed = parsePage(dressPaper(edition, { theme: "light", fonts: "" }));
    expect(dressed.body.innerHTML).toBe(parsePage(edition).body.innerHTML);
    const styles = Array.from(dressed.head.querySelectorAll("style"));
    expect(styles).toHaveLength(2);
    expect(styles[0].textContent).toContain("max-width: 1240px");
    expect(styles[1].hasAttribute("data-brainstorm-look")).toBe(true);
    expect(styles[1].textContent).toContain(skinCss);
    expect(dressed.head.lastElementChild).toBe(styles[1]);
  });

  it("leads with one policy: the paper's own, plus fonts carried in the page", () => {
    expect(FRAME_CSP).toBe(
      PAPER_CSP.replace("style-src 'unsafe-inline';", "style-src 'unsafe-inline'; font-src data:;"),
    );
    const dressed = dressPaper(edition, { theme: "light", fonts: "" });
    expect(policies(dressed)).toEqual([FRAME_CSP]);
    expect(parsePage(dressed).head.firstElementChild?.getAttribute("content")).toBe(FRAME_CSP);
  });

  it("gives a paper that arrived without a policy the same one", () => {
    const bare =
      "<!doctype html><html><head><title>Elsewhere</title></head><body><p>Printed elsewhere.</p></body></html>";
    const dressed = dressPaper(bare, { theme: "light", fonts: "" });
    expect(policies(dressed)).toEqual([FRAME_CSP]);
    expect(parsePage(dressed).head.firstElementChild?.getAttribute("content")).toBe(FRAME_CSP);
  });

  it("keeps a policy the paper brought that is not this app's, so nothing it forbade is let back in", () => {
    const strict = edition.replace(PAPER_CSP, "default-src 'none'");
    expect(policies(dressPaper(strict, { theme: "light", fonts: "" }))).toEqual([FRAME_CSP, "default-src 'none'"]);
  });

  it("wears the theme the app is in", () => {
    const root = (theme: "light" | "dark") =>
      parsePage(dressPaper(edition, { theme, fonts: "" })).documentElement.getAttribute("data-theme");
    expect(root("light")).toBe("light");
    expect(root("dark")).toBe("dark");
  });

  it("carries the fonts it is given ahead of the look, and is the same paper when dressed twice", () => {
    const fonts = '@font-face{font-family:"Playfair Display";src:url(data:font/woff2;base64,AAAA) format("woff2")}';
    const once = dressPaper(edition, { theme: "dark", fonts });
    const look = parsePage(once).head.querySelector("style[data-brainstorm-look]")?.textContent ?? "";
    expect(look.indexOf(fonts)).toBeGreaterThanOrEqual(0);
    expect(look.indexOf(fonts)).toBeLessThan(look.indexOf(skinCss));
    expect(dressPaper(once, { theme: "dark", fonts })).toBe(once);
  });
});

describe("the look", () => {
  it("fetches nothing: no url(), no @import, no @font-face of its own", () => {
    expect(skinCss).not.toMatch(/url\s*\(/i);
    expect(skinCss).not.toMatch(/@import/i);
    expect(skinCss).not.toMatch(/@font-face/i);
  });

  it("names its ground for both themes, the colours the frame is set on", () => {
    expect(skinCss).toContain(`--paper: ${PAPER_GROUND.light};`);
    expect(skinCss).toContain(`--paper: ${PAPER_GROUND.dark};`);
  });

  it("decides dark by the app's choice alone, never by the device's", () => {
    expect(skinCss).not.toMatch(/prefers-color-scheme/);
    expect(skinCss).toContain(':root[data-theme="dark"]');
  });
});

describe("loadPaperFonts", () => {
  it("gives the four families as files carried in the page, never as addresses to fetch", async () => {
    const fonts = await loadPaperFonts();
    for (const family of ["Playfair Display", "Source Serif 4", "IBM Plex Mono", "Figtree"]) {
      expect(fonts).toContain(`font-family:"${family}"`);
    }
    const sources = fonts.match(/url\(([^)]*)\)/g) ?? [];
    expect(sources.length).toBeGreaterThanOrEqual(7);
    for (const src of sources) expect(src).toMatch(/^url\(data:font\/woff2;base64,[A-Za-z0-9+/=]+\)$/);
  });
});
