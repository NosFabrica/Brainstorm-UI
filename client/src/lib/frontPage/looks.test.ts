// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { toNevent } from "./desks";
import { BRAINSTORM_LINKS } from "./links";
import houseCss from "./house.css?raw";
import layoutCss from "./layout.css?raw";
import { LOOK_GROUND, loadLook, wearLook } from "./looks";
import { LOOKS, type LookId } from "./readerSettings";
import { dressPaper, skinCss } from "./skin";
import { PAPER_CSP, PAPER_FONTS_CSP, parsePage, withPaperCsp } from "./validate";
import { STRIP_CSS } from "./weather";

const PAPER = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>The Lisbon Morning</title><style id="house">body { color: #111; }</style><style>.lead { color: red; }</style></head><body>
<header class="masthead"><h1>The Lisbon Morning</h1></header><h2>The relay held</h2><p>All night.</p></body></html>`;
/** The looks that are a stylesheet alone. */
const NEW = LOOKS.filter((id) => id !== "newsprint" && id !== "brainstorm");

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

  // Some writers put the lead in a section of its own; the room over a section is for the ones below it.
  // jsdom doesn't weigh one rule against another, so this reads which sections the rule is for.
  it.each(NEW)("%s leaves no room over a lead that has a section of its own, and only there", async (id) => {
    const sheet = document.head.appendChild(document.createElement("style"));
    sheet.textContent = await loadLook(id);
    const bare = [...sheet.sheet!.cssRules].filter(
      (rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.style.paddingTop === "0px",
    );
    sheet.remove();
    const fold = (head: string) => `<div class="fold"><div class="col span-8">${head}</div></div>`;
    const lead = fold('<h2 class="lead-head">The relay held</h2>');
    // As a paper set before the lead's headline was always the lead's own still has it.
    const main = fold('<h2 class="main-head">The relay held</h2>');
    const page = parsePage(
      `<section class="band">${lead}</section><section class="band">${main}</section>
       <section class="band"><div class="band-head"><h2>Today</h2></div>${lead}</section>
       <section class="band">${fold("<h3>Radio</h3>")}</section>`,
    );
    const bands = [...page.querySelectorAll(".band")];
    expect(bands.map((band) => bare.some((rule) => band.matches(rule.selectorText)))).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  // 11px is about the smallest a label can be and still be read at arm's length.
  it("sets nothing smaller than 11px but the name under a small portrait", async () => {
    const small = (css: string) =>
      Array.from(css.replace(/\/\*[^]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*?font-size:\s*([\d.]+)rem/g))
        .filter(([, , rem]) => Number(rem) * 16 < 11)
        .map(([, selector, rem]) => `${selector.trim()} ${rem}`);
    const looks = await Promise.all(NEW.map((id) => loadLook(id)));
    expect([layoutCss, STRIP_CSS, skinCss, ...looks].flatMap((css) => small(css ?? ""))).toEqual([
      ".bs-face-name 0.56",
    ]);
    // The house's own one is raised by the layout: that sheet is not this app's to change.
    const raised = small(houseCss).map((rule) => rule.replace(/ [\d.]+$/, ""));
    expect(raised).toEqual([".agate .box-head"]);
    expect(layoutCss).toMatch(/\.agate \.box-head \{\s*font-size: 0\.7rem;/);
  });

  // The published page's policy lets nothing in but pictures over https: no fonts, no files.
  it.each(NEW)("%s asks the network for nothing", async (id) => {
    const css = await loadLook(id);
    expect(css).not.toMatch(/url\(|@import|@font-face|image-set\(/i);
    expect(css).not.toMatch(/<\/style/i);
  });

  it("read back here, the paper is in the look its reader has now, whichever it was published in", async () => {
    const fromSite = withPaperCsp(await wearLook(PAPER, "metro"));
    const shown = (id: LookId, css: string) =>
      parsePage(dressPaper(fromSite, { theme: "dark", fonts: "", look: { id, css } }));

    const own = shown("brainstorm", "");
    expect(own.querySelector("[data-paper-look]")).toBeNull();
    expect([...own.querySelectorAll("style")].at(-1)!.textContent).toContain(skinCss);

    const velvet = shown("velvet", await loadLook("velvet"));
    expect([...velvet.querySelectorAll("[data-paper-look]")].map((el) => el.getAttribute("data-paper-look"))).toEqual([
      "velvet",
    ]);
    expect(velvet.documentElement.outerHTML).not.toContain(skinCss);
    // Its colours are its own: the app's dark theme is Brainstorm's look's alone.
    expect(velvet.documentElement.hasAttribute("data-theme")).toBe(false);

    const house = shown("newsprint", "");
    expect(house.querySelector("[data-paper-look]")).toBeNull();
    expect(house.documentElement.outerHTML).not.toContain(skinCss);
  });

  it.each(LOOKS.filter((id) => id !== "brainstorm"))("the frame's margin is %s's own ground", async (id) => {
    const css = id === "newsprint" ? houseCss : await loadLook(id);
    const token = /--ground:\s*(#\w+)/.exec(css) ?? /--paper:\s*(#\w+)/.exec(css);
    expect(LOOK_GROUND[id]).toBe(token![1]);
  });
});

describe("Brainstorm's look on a published paper", () => {
  const ADA = "a".repeat(64);
  const NOTE = "1".repeat(64);
  const quoted =
    withPaperCsp(`<!doctype html><html lang="en"><head><meta charset="utf-8"><style id="house"></style></head><body><div class="sheet">
<header class="masthead"><h1>The Lisbon Morning</h1></header>
<section class="fold"><div class="story"><h2 class="lead-head">The relay held</h2><p>Ada: <q>It held.</q> <a href="${BRAINSTORM_LINKS.citeBase}${toNevent(NOTE)}">Source</a></p></div></section>
<section class="band" id="diary"><div class="band-head"><h2>The Diary</h2></div><p>Quiet.</p></section>
<section class="band"><div class="band-head"><h2>The Wire</h2></div><p>Busy.</p></section></div></body></html>`);
  const faces = {
    authors: { [NOTE]: ADA },
    people: {
      [ADA]: {
        name: "Ada",
        picture: `${window.location.origin}/img/insecure/avatar_lg/plain/ada`,
        about: "Runs relays.",
        standing: ["You follow them"],
      },
    },
  };

  it("carries its own fonts, under a policy that lets in those and no address", async () => {
    const worn = parsePage(await wearLook(quoted, "brainstorm"));
    const look = worn.querySelector('style[data-paper-look="brainstorm"]')!.textContent!;
    expect(look).toContain(skinCss);
    expect(look).toContain('@font-face{font-family:"Playfair Display"');
    expect(look).not.toMatch(/url\((?!data:)|@import/i);
    const policies = [...worn.querySelectorAll("meta[http-equiv]")].map((el) => el.getAttribute("content"));
    expect(policies).toEqual([PAPER_FONTS_CSP]);
    expect(PAPER_FONTS_CSP).toContain("font-src data:;");
    // Publishing adds the page's policy again: it knows this one, and adds no stricter one before it.
    expect(withPaperCsp(await wearLook(quoted, "brainstorm"))).not.toContain(PAPER_CSP);
  });

  it("lists the page's sections, each a link on the page itself", async () => {
    const bar = parsePage(await wearLook(quoted, "brainstorm")).querySelectorAll("nav.bs-sections a");
    expect([...bar].map((a) => a.textContent)).toEqual(["Front page", "The Diary", "The Wire"]);
    expect(bar[1].getAttribute("href")).toBe("#diary");
  });

  it("shows who is quoted, and nothing of how the reader knows them", async () => {
    const html = await wearLook(quoted, "brainstorm", { faces });
    const page = parsePage(html);
    expect(page.querySelector(".bs-face-name")?.textContent).toBe("Ada");
    expect(html).toContain("Runs relays.");
    expect(html).not.toContain("You follow them");
    // A smaller copy made by the app it was printed in is asked of Brainstorm's own site.
    expect(page.querySelector(".bs-face img")?.getAttribute("src")).toBe(
      "https://brainstorm.world/img/insecure/avatar_lg/plain/ada",
    );
  });

  it("comes off whole: the next look is on the paper as it was printed", async () => {
    const worn = await wearLook(quoted, "brainstorm", { faces });
    expect(await wearLook(worn, "metro")).toBe(await wearLook(quoted, "metro"));
    expect(await wearLook(worn, "newsprint")).toBe(await wearLook(quoted, "newsprint"));
  });
});
