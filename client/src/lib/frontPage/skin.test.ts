// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { PAPER_CSP, parsePage, withPaperCsp } from "./validate";
import { nip19 } from "nostr-tools";
import { FRAME_CSP, PAPER_GROUND, dressPaper, loadPaperFonts, quotedSources, skinCss } from "./skin";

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

/** A paper with the parts a printed one has: a front, a box beside it, a headed band, a band of pages, the small print. */
const sectioned = withPaperCsp(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>The Lisbon Morning</title></head>
<body>
<div class="sheet">
  <header class="masthead"><h1>The Lisbon Morning</h1></header>
  <div class="folio"><span>Vol. I</span><span>Wednesday</span></div>
  <div class="dateline">Lisbon</div>
  <section class="fold">
    <article class="col span-8"><div class="story"><h2>The relay held</h2><p>It did.</p></div></article>
    <aside class="col span-4"><div class="box"><div class="box-head">Your teams</div><p>Two results.</p></div></aside>
  </section>
  <section class="band" id="topics">
    <div class="band-head"><h2>Your topics</h2><p class="note">What you asked for</p></div>
    <div class="cols4"><div class="cell"><p class="kicker">Jazz</p><p>A set.</p></div></div>
  </section>
  <section class="fold"><article class="col span-6"><div class="story"><h2>Below the fold</h2></div></article></section>
  <section class="band">
    <div class="cols3">
      <div class="cell"><p class="kicker">The Workshop · Tools</p><p>A build.</p></div>
      <div class="cell"><p class="kicker">Long Reads</p><p>An essay.</p></div>
      <div class="cell"><p>No page name here.</p></div>
    </div>
  </section>
  <section class="agate">
    <div class="cell"><div class="box-head">Conditions</div><p>Fair.</p></div>
    <div class="cell"><div class="box-head">Your teams</div><p>Listed once above.</p></div>
  </section>
</div>
</body>
</html>`);

/** Every run of text on the page, wherever ./layout set it. */
const words = (doc: Document): string[] => {
  const runs = (el: Element): string[] =>
    Array.from(el.childNodes).flatMap((n) => (n instanceof Element ? runs(n) : [(n.textContent ?? "").trim()]));
  return runs(doc.body).filter(Boolean).sort();
};

describe("the section bar", () => {
  const bar = (html: string) => parsePage(html).querySelectorAll("nav.bs-sections");
  const dressed = () => parsePage(dressPaper(sectioned, { theme: "light", fonts: "" }));

  it("names the paper's sections in the order they are printed, each once", () => {
    const links = Array.from(dressed().querySelectorAll("nav.bs-sections a"));
    expect(links.map((a) => a.textContent)).toEqual([
      "Front page",
      "The Workshop",
      "Long Reads",
      "Your teams",
      "Your topics",
      "Conditions",
    ]);
  });

  it("leads each link to its section inside the frame's own document, never to a new tab", () => {
    const doc = dressed();
    const links = Array.from(doc.querySelectorAll("nav.bs-sections a"));
    for (const a of links) {
      const href = a.getAttribute("href") ?? "";
      expect(href).toMatch(/^about:srcdoc#[A-Za-z][\w-]*$/);
      expect(a.hasAttribute("target")).toBe(false);
      expect(doc.querySelectorAll(`[id="${href.split("#")[1]}"]`)).toHaveLength(1);
    }
    const target = (label: string) =>
      doc.getElementById((links.find((a) => a.textContent === label)?.getAttribute("href") ?? "").split("#")[1]);
    expect(target("Front page")?.matches("section.fold")).toBe(true);
    expect(target("Your teams")?.matches(".own-boxes > .box")).toBe(true);
    expect(target("The Workshop")?.matches(".band .cell")).toBe(true);
    expect(target("Conditions")?.matches(".agate .cell")).toBe(true);
    // A section that already has a name of its own keeps it.
    expect(target("Your topics")?.id).toBe("topics");
  });

  it("sits under the nameplate and its dateline, above the front page", () => {
    const nav = dressed().querySelector("nav.bs-sections");
    expect(nav?.getAttribute("aria-label")).toBe("Inside today");
    expect(nav?.previousElementSibling?.matches(".dateline")).toBe(true);
    expect(nav?.nextElementSibling?.matches("section.fold")).toBe(true);
  });

  it("changes no word of the paper", () => {
    const doc = dressed();
    doc.querySelector("nav.bs-sections")?.remove();
    expect(words(doc)).toEqual(words(parsePage(sectioned)));
  });

  it("is left off a paper with fewer than three sections, and off one with no nameplate", () => {
    expect(bar(dressPaper(edition, { theme: "light", fonts: "" }))).toHaveLength(0);
    const unnamed = sectioned.replace('<header class="masthead"><h1>The Lisbon Morning</h1></header>', "");
    expect(bar(dressPaper(unnamed, { theme: "light", fonts: "" }))).toHaveLength(0);
  });

  it("is set once, however often the paper is dressed", () => {
    const once = dressPaper(sectioned, { theme: "light", fonts: "" });
    expect(bar(once)).toHaveLength(1);
    expect(dressPaper(once, { theme: "light", fonts: "" })).toBe(once);
  });
});

const hex = (digit: string) => digit.repeat(64);
const ADA = hex("a");
const BOB = hex("b");
const CAL = hex("c");
const cite = (id: string) => `https://brainstorm.world/e/${nip19.neventEncode({ id })}`;
const person = (pubkey: string) => `https://brainstorm.world/p/${nip19.npubEncode(pubkey)}`;

/** Quotes as a printed paper carries them: a `<q>`, then the note it is from; sometimes the speaker's name too. */
const quoted = withPaperCsp(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>The Lisbon Morning</title></head>
<body>
<div class="sheet">
  <header class="masthead"><h1>The Lisbon Morning</h1></header>
  <section class="fold">
    <article class="col span-8"><div class="story">
      <p class="kicker">Relays <q>not a quote to picture</q> <a href="${cite(hex("9"))}">Source</a></p>
      <h2>The relay held</h2>
      <p class="first">Nothing is quoted in this one.</p>
      <p>Ada said <q>it held all night</q> <a href="${cite(hex("1"))}">Source</a></p>
      <p>She added <q>and the night before</q> <a href="${cite(hex("2"))}">Source</a></p>
    </div></article>
    <aside class="col span-4"><div class="story">
      <p><a href="${person(BOB)}">Bob</a> answered <q>we will see</q></p>
    </div></aside>
  </section>
  <section class="band"><div class="cols3">
    <div class="cell"><p>Ada again: <q>still holding</q> <a href="${cite(hex("3"))}">Source</a></p>
      <p>And Cal: <q>agreed</q> <a href="${cite(hex("4"))}">Source</a></p></div>
    <div class="cell"><figure><img src="https://example.com/a.jpg" alt=""><figcaption><p><q>a caption</q>
      <a href="${cite(hex("5"))}">Source</a></p></figcaption></figure></div>
  </div></section>
  <section class="agate"><div class="cell"><p>Small print: <q>for sale</q> <a href="${cite(hex("6"))}">Source</a></p></div></section>
</div>
</body>
</html>`);

const faces = {
  authors: { [hex("1")]: ADA, [hex("2")]: ADA, [hex("3")]: ADA, [hex("4")]: CAL, [hex("6")]: CAL },
  people: {
    [ADA]: { name: "Ada", picture: "https://pics.example/ada.jpg" },
    [BOB]: { name: "  Bob   of the\nRelays ", picture: "https://pics.example/bob.png" },
    [CAL]: { name: "Cal", picture: "https://pics.example/cal.webp" },
  },
};

describe("quotedSources", () => {
  it("lists the notes and the people a paper quotes in its stories, each once, in the order printed", () => {
    expect(quotedSources(quoted)).toEqual({
      events: [hex("1"), hex("2"), hex("3"), hex("4")],
      people: [BOB],
    });
  });

  it("finds none in a paper that quotes nobody", () => {
    expect(quotedSources(sectioned)).toEqual({ events: [], people: [] });
  });
});

describe("the faces", () => {
  const dressedWith = (given: typeof faces | undefined, html = quoted) =>
    parsePage(dressPaper(html, { theme: "light", fonts: "", faces: given }));
  const placed = (doc: Document) =>
    Array.from(doc.querySelectorAll("a.bs-face")).map((a) => ({
      name: a.querySelector(".bs-face-name")?.textContent,
      src: a.querySelector("img")?.getAttribute("src"),
      quote: a.closest("p")?.querySelector("q")?.textContent,
    }));

  it("sets a face into the paragraph that quotes them: one to a story, one per person on the page", () => {
    expect(placed(dressedWith(faces))).toEqual([
      { name: "Ada", src: "https://pics.example/ada.jpg", quote: "it held all night" },
      { name: "Bob of the Relays", src: "https://pics.example/bob.png", quote: "we will see" },
      // Ada has her picture above, so this story's face is the next person it quotes.
      { name: "Cal", src: "https://pics.example/cal.webp", quote: "agreed" },
    ]);
  });

  it("opens the person's page in a new tab, and asks the picture's host for nothing but the picture", () => {
    const face = dressedWith(faces).querySelector("a.bs-face");
    expect(face?.getAttribute("href")).toBe(person(ADA));
    expect(face?.getAttribute("target")).toBe("_blank");
    expect(face?.getAttribute("rel")).toBe("noopener noreferrer");
    const img = face?.querySelector("img");
    expect(img?.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(img?.getAttribute("loading")).toBe("lazy");
    // The name is printed beneath, so the picture itself says nothing twice.
    expect(img?.getAttribute("alt")).toBe("");
  });

  it("pictures nobody without a name, or whose picture is not served over https", () => {
    const some = {
      authors: faces.authors,
      people: {
        [ADA]: { name: " ", picture: "https://pics.example/ada.jpg" },
        [BOB]: { name: "Bob", picture: "http://pics.example/bob.png" },
        [CAL]: { name: "Cal", picture: "javascript:alert(1)" },
      },
    };
    expect(placed(dressedWith(some))).toEqual([]);
  });

  it("changes no word of the paper, and sets no faces when it is given none", () => {
    const doc = dressedWith(faces);
    doc.querySelectorAll(".bs-person, nav.bs-sections").forEach((el) => el.remove());
    expect(words(doc)).toEqual(words(parsePage(quoted)));
    expect(placed(dressedWith(undefined))).toEqual([]);
  });

  it("is the same paper when dressed twice", () => {
    const once = dressPaper(quoted, { theme: "light", fonts: "", faces });
    expect(dressPaper(once, { theme: "light", fonts: "", faces })).toBe(once);
  });

  describe("what is known of the person, behind their face", () => {
    const known = {
      authors: faces.authors,
      people: {
        ...faces.people,
        [ADA]: {
          name: "Ada",
          picture: "https://pics.example/ada.jpg",
          about: "  Runs relays.\n\nWrites about them <img src=x onerror=alert(1)> too. ",
          standing: ["You follow them", "Verified"],
        },
      },
    };
    const ada = (doc: Document) => doc.querySelector(".bs-person")!;

    it("shows a pointer a card under the face, which is still the link to their page", () => {
      const link = ada(dressedWith(known)).querySelector("a.bs-face")!;
      expect(link.getAttribute("href")).toBe(person(ADA));
      const card = link.querySelector(".bs-card")!;
      expect(card.querySelector(".bs-about-name")?.textContent).toBe("Ada");
      expect(card.querySelector(".bs-about-standing")?.textContent).toBe("You follow them · Verified");
      // Their own words, as words: one run of text, and nothing in it is markup.
      expect(card.querySelector(".bs-about-words")?.textContent).toBe(
        "Runs relays. Writes about them <img src=x onerror=alert(1)> too.",
      );
      expect(card.querySelectorAll("img")).toHaveLength(1);
      // The link is read out as the name it always was, not as the whole card.
      expect(card.getAttribute("aria-hidden")).toBe("true");
    });

    it("gives a finger a sheet instead of a new tab: opened by the face, shut from inside, with the way to their page", () => {
      const who = ada(dressedWith(known));
      const face = who.querySelector("button.bs-face")!;
      expect(face.getAttribute("type")).toBe("button");
      expect(face.getAttribute("aria-label")).toBe("About Ada");
      expect(face.querySelector(".bs-face-name")?.textContent).toBe("Ada");
      // The browser's own popover: nothing in the frame runs to open or shut it.
      const sheet = who.querySelector("[popover]")!;
      expect(sheet.id).toBe(face.getAttribute("popovertarget"));
      expect(sheet.getAttribute("role")).toBe("dialog");
      expect(sheet.getAttribute("aria-label")).toBe("Ada");
      expect(sheet.querySelector(".bs-about-standing")?.textContent).toBe("You follow them · Verified");
      const go = sheet.querySelector("a.bs-sheet-go")!;
      expect(go.textContent).toBe("Open profile");
      expect(go.getAttribute("href")).toBe(person(ADA));
      expect(go.getAttribute("target")).toBe("_blank");
      expect(go.getAttribute("rel")).toBe("noopener noreferrer");
      const shut = sheet.querySelector("button.bs-sheet-close")!;
      expect(shut.getAttribute("popovertarget")).toBe(sheet.id);
      expect(shut.getAttribute("popovertargetaction")).toBe("hide");
    });

    it("shuts when the paper behind it is touched: the dimmed page is itself a way out", () => {
      // A phone's Safari does not shut a popover for a touch on plain text beside it, so the
      // sheet covers the page and what is not the sheet is a button that shuts it.
      const sheet = ada(dressedWith(known)).querySelector("[popover]")!;
      const shade = sheet.querySelector("button.bs-sheet-shade")!;
      expect(shade.getAttribute("type")).toBe("button");
      expect(shade.getAttribute("popovertarget")).toBe(sheet.id);
      expect(shade.getAttribute("popovertargetaction")).toBe("hide");
      // One Close is read out and tabbed to, not two.
      expect(shade.getAttribute("aria-hidden")).toBe("true");
      expect(shade.getAttribute("tabindex")).toBe("-1");
      expect(shade.nextElementSibling?.className).toBe("bs-sheet-body");
      expect(sheet.querySelector(".bs-sheet-body .bs-about-name")?.textContent).toBe("Ada");
      expect(sheet.querySelector(".bs-sheet-body a.bs-sheet-go")).not.toBeNull();
    });

    it("gives each person a sheet of their own", () => {
      const ids = Array.from(dressedWith(known).querySelectorAll("[popover]")).map((el) => el.id);
      expect(ids).toEqual(["bs-person-1", "bs-person-2", "bs-person-3"]);
    });

    it("says only what it was told: a person with no more known of them has their name and the way to their page", () => {
      const bob = dressedWith(known).querySelectorAll(".bs-person")[1];
      expect(bob.querySelector(".bs-card .bs-about-name")?.textContent).toBe("Bob of the Relays");
      expect(bob.querySelector(".bs-about-standing")).toBeNull();
      expect(bob.querySelector(".bs-about-words")).toBeNull();
      expect(bob.querySelector("a.bs-sheet-go")).not.toBeNull();
    });

    it("keeps a long account of themselves to a few lines' worth", () => {
      const long = {
        ...known,
        people: { ...known.people, [ADA]: { ...known.people[ADA], about: "word ".repeat(200) } },
      };
      const words = ada(dressedWith(long)).querySelector(".bs-about-words")!.textContent!;
      expect(words.length).toBeLessThanOrEqual(281);
      expect(words.endsWith("…")).toBe(true);
    });

    it("sets nothing into a paragraph that a paragraph cannot hold, so the page reads back as it was written", () => {
      const html = dressPaper(quoted, { theme: "light", fonts: "", faces: known });
      expect(parsePage(html).querySelectorAll("p div, p p, p section").length).toBe(0);
      expect(dressPaper(html, { theme: "light", fonts: "", faces: known })).toBe(html);
    });
  });
});

describe("a post's marks in a quote", () => {
  it("are not shown in a paper printed with them", () => {
    const shown = dressPaper('<!doctype html><body><blockquote>"It is **open**"</blockquote>', {
      theme: "light",
      fonts: "",
    });
    expect(shown).toContain("<blockquote>It is open</blockquote>");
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

/** A paper as it is published: a person and a note on Brainstorm's production pages, and a link elsewhere. */
const linked = withPaperCsp(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>The Lisbon Morning</title></head>
<body>
<div class="sheet">
  <section class="fold"><article class="col span-8"><div class="story">
    <p><a id="bob" href="${person(BOB)}" target="_blank" rel="noopener noreferrer">Bob</a> said <q>we will see</q>
      <a id="source" href="${cite(hex("1"))}" target="_blank" rel="noopener noreferrer">Source</a></p>
    <p>Read <a id="out" href="https://example.com/story" target="_blank" rel="noopener noreferrer">the report</a>.</p>
  </div></article></section>
</div>
</body>
</html>`);

describe("the paper's links, read inside the app", () => {
  const HERE = "https://staging.example";
  const dressedIn = (app: { origin: string; installed: boolean } | undefined, html = linked) =>
    parsePage(dressPaper(html, { theme: "light", fonts: "", faces, app }));
  const link = (doc: Document, selector: string) => {
    const a = doc.querySelector(selector)!;
    return { href: a.getAttribute("href"), target: a.getAttribute("target") };
  };

  it("lead to this app's own page for a person and for a note, where the reader is signed in", () => {
    const doc = dressedIn({ origin: HERE, installed: false });
    // In a browser a new tab of the same site is still the reader's own session.
    expect(link(doc, "#bob")).toEqual({ href: `${HERE}/p/${nip19.npubEncode(BOB)}`, target: "_blank" });
    expect(link(doc, "#source")).toEqual({
      href: `${HERE}/e/${nip19.neventEncode({ id: hex("1") })}`,
      target: "_blank",
    });
    // The face is of whoever wrote the note quoted: Ada.
    expect(link(doc, "a.bs-face")).toEqual({ href: `${HERE}/p/${nip19.npubEncode(ADA)}`, target: "_blank" });
    // What is not Brainstorm's is left where it was.
    expect(link(doc, "#out")).toEqual({ href: "https://example.com/story", target: "_blank" });
  });

  it("open in the app's own window when it is installed, where a new tab would leave the app", () => {
    const doc = dressedIn({ origin: HERE, installed: true });
    expect(link(doc, "#bob")).toEqual({ href: `${HERE}/p/${nip19.npubEncode(BOB)}`, target: "_top" });
    expect(link(doc, "#source")).toEqual({ href: `${HERE}/e/${nip19.neventEncode({ id: hex("1") })}`, target: "_top" });
    expect(link(doc, "a.bs-face")).toEqual({ href: `${HERE}/p/${nip19.npubEncode(ADA)}`, target: "_top" });
    // Another site still opens outside the app.
    expect(link(doc, "#out")).toEqual({ href: "https://example.com/story", target: "_blank" });
  });

  it("let nothing but the app's own pages take its window", () => {
    // A paper printed elsewhere is not checked here, and the installed app's frame may be left by a link.
    const grabbing = linked
      .replace(
        'id="out" href="https://example.com/story" target="_blank"',
        'id="out" href="https://example.com/story" target="_top"',
      )
      .replace(
        "<p>Read ",
        '<p><a id="parent" href="https://example.com/a" target="_PARENT">a</a> <a id="named" href="https://example.com/b" target="app">b</a> <a id="place" href="#fold">c</a> Read ',
      );
    const doc = dressedIn({ origin: HERE, installed: true }, grabbing);
    expect(link(doc, "#out").target).toBe("_blank");
    expect(link(doc, "#parent").target).toBe("_blank");
    expect(link(doc, "#named").target).toBe("_blank");
    // A link to a place on the page stays in the frame.
    expect(link(doc, "#place")).toEqual({ href: "#fold", target: null });
    // Nor may a page say where its untargeted links open.
    const based = dressedIn({ origin: HERE, installed: true }, linked.replace("<head>", '<head><base target="_top">'));
    expect(based.querySelector("base")).toBeNull();
    // A look-alike address is not the app's page.
    const fake = dressedIn(
      { origin: HERE, installed: true },
      linked.replace(cite(hex("1")), "https://brainstorm.world.example/e/nevent1abc"),
    );
    expect(link(fake, "#source")).toEqual({ href: "https://brainstorm.world.example/e/nevent1abc", target: "_blank" });
  });

  it("is the same paper when dressed twice, and the published one again when dressed for nowhere", () => {
    const installed = { theme: "light", fonts: "", faces, app: { origin: HERE, installed: true } } as const;
    const once = dressPaper(linked, installed);
    // The face is found by the note its paragraph cites, which a second dressing must still read.
    expect(parsePage(once).querySelectorAll("a.bs-face")).toHaveLength(1);
    expect(dressPaper(once, installed)).toBe(once);
    // A browser tab after the installed app: a new tab again.
    const tab = parsePage(dressPaper(once, { ...installed, app: { origin: HERE, installed: false } }));
    expect(link(tab, "#bob")).toEqual({ href: `${HERE}/p/${nip19.npubEncode(BOB)}`, target: "_blank" });
    // And with no app named, the links the paper was published with.
    const published = parsePage(dressPaper(once, { theme: "light", fonts: "", faces }));
    expect(link(published, "#bob")).toEqual({ href: person(BOB), target: "_blank" });
    expect(link(published, "#source")).toEqual({ href: cite(hex("1")), target: "_blank" });
    expect(published.querySelectorAll("a.bs-face")).toHaveLength(1);
  });
});
