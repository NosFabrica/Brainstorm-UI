/**
 * A page's address as a list keeps one: the page's own, with what a link picks up on its way
 * taken off (where it was shared from, where on the page someone was), so two people who add
 * the same page add the same address.
 */
import { isLocalNetworkHost } from "@/lib/localNetwork";

/** What says who shared a link or which advert it was, never which page it is. */
const TRACKING =
  /^(?:utm_.+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|igshid|igsh|si|mc_cid|mc_eid|_hsenc|_hsmi|mkt_tok|ref_src|ref_url|cmpid)$/i;
/** A route of a page drawn in the browser: the page itself, not a place on it. */
const ROUTE = /^#[!/]/;

const WRITTEN = /https?:\/\/[^\s<>"'`]+/i;
const BARE = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/?#]\S*)?$/i;

/** The address in what someone said, or null: there is none, or none that anyone else could open. */
export function webAddress(said: string | null | undefined): string | null {
  const text = said?.trim() ?? "";
  const written = text.match(WRITTEN)?.[0].replace(/[.,;:!?)\]]+$/, "") ?? (BARE.test(text) ? `https://${text}` : null);
  if (!written) return null;
  let url: URL;
  try {
    url = new URL(written);
  } catch {
    return null;
  }
  if (isLocalNetworkHost(url.hostname)) return null;
  url.username = "";
  url.password = "";
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  if (!ROUTE.test(url.hash)) url.hash = "";
  const whole = url.toString();
  return url.pathname === "/" && !url.search && !url.hash ? whole.replace(/\/$/, "") : whole;
}

const bare = (said: string | null | undefined) => {
  const url = webAddress(said);
  return url && new URL(url).href.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
};

/** Whether two addresses are one page's: whichever of http and https, with `www.` or without. */
export function sameAddress(a: string | null | undefined, b: string | null | undefined): boolean {
  const one = bare(a);
  return !!one && one === bare(b);
}

/** The ways one address may have been written on an item, for asking a relay, which matches the letter. */
export function waysWritten(url: string): string[] {
  const rest = bare(url);
  if (!rest) return [];
  const [host, ...path] = [rest, `${rest}/`];
  return [
    ...new Set([url, ...["https://", "http://", "https://www."].flatMap((s) => [s + host, ...path.map((p) => s + p)])]),
  ];
}
