/**
 * The paper's four families, as `@font-face` rules with the files carried inside them.
 *
 * Carried, not linked: the paper's frame has no origin of its own (a sandbox without
 * allow-same-origin), so a font file at this app's address is a cross-origin fetch a
 * browser refuses, and one at anyone else's would tell that server who is reading. A
 * `data:` file is fetched from nowhere. That makes this module a few hundred kilobytes,
 * which is why `../skin.ts` loads it on its own, when a paper is about to be shown.
 *
 * Playfair Display and Source Serif 4 are the paper's serifs, bundled beside this file
 * with their licences (SIL OFL 1.1). IBM Plex Mono and Figtree are the app's own faces,
 * taken from the packages the app already installs. Latin only: a post in another script
 * falls back to the reader's own fonts, as it does everywhere else in the app.
 */
import figtree from "@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2?inline";
import plexMono500 from "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?inline";
import plexMono600 from "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2?inline";
import playfair700 from "./fonts/playfair-display-latin-700-normal.woff2?inline";
import playfair700Italic from "./fonts/playfair-display-latin-700-italic.woff2?inline";
import playfair900 from "./fonts/playfair-display-latin-900-normal.woff2?inline";
import sourceSerif400 from "./fonts/source-serif-4-latin-400-normal.woff2?inline";
import sourceSerif400Italic from "./fonts/source-serif-4-latin-400-italic.woff2?inline";
import sourceSerif600 from "./fonts/source-serif-4-latin-600-normal.woff2?inline";

// `block`, not `swap`: the file is already in the page, so the wait is a decode of a few
// milliseconds, and a paper drawn in Georgia and redrawn in its own type would jump under
// the reader's eye every time one is opened.
const face = (family: string, weight: string, style: "normal" | "italic", file: string) =>
  `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};font-display:block;src:url(${file}) format("woff2")}`;

export const paperFonts = [
  face("Playfair Display", "700", "normal", playfair700),
  // The pull quote's: a slanted bold is not an italic.
  face("Playfair Display", "700", "italic", playfair700Italic),
  face("Playfair Display", "900", "normal", playfair900),
  face("Source Serif 4", "400", "normal", sourceSerif400),
  face("Source Serif 4", "400", "italic", sourceSerif400Italic),
  face("Source Serif 4", "600", "normal", sourceSerif600),
  face("IBM Plex Mono", "500", "normal", plexMono500),
  face("IBM Plex Mono", "600", "normal", plexMono600),
  // One variable file covers every weight the look asks of it.
  face("Figtree", "100 900", "normal", figtree),
].join("\n");
