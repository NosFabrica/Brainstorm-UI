/**
 * The checks the `/connect` consent page makes on what the server hands it
 * (pages/ConnectPage, docs/adr/0012). Pure, so they're tested on their own.
 */
import { httpUrl } from "@/lib/dlistFields";

/** A host as both sides write it: lower case, an IPv6 literal without its brackets. */
function bareHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1");
}

/**
 * The three kinds of return address the server registers (RFC 8252): a website
 * (`https://…`), an app listening on this device (`http://127.0.0.1:port/…`),
 * and an app on this device that registered a scheme of its own (`cursor://…`).
 */
export type RedirectKind = "web" | "loopback" | "app";

export const REDIRECT_KINDS: readonly RedirectKind[] = ["web", "loopback", "app"];

/** What the server said about where the answer goes: the kind and exact URI are newer, and may be missing. */
export interface ReturnAddress {
  redirect_host: string;
  redirect_kind?: RedirectKind | null;
  redirect_uri?: string | null;
}

/**
 * A scheme no app may claim: the server refuses these, and the page does too
 * (the contract's list, kept in step with brainstorm_server). Past the browser's
 * own, they are the schemes the OS hands to one of its programs — Office, the
 * Windows shell and search, the App Store, file shares, calls — which would
 * fetch or run whatever the address tells them to.
 */
const RESERVED_SCHEMES = new Set([
  "http",
  "https",
  "javascript",
  "data",
  "file",
  "vbscript",
  "about",
  "blob",
  "filesystem",
  "ftp",
  "ws",
  "wss",
  "mailto",
  "tel",
  "sms",
  "intent",
  "content",
  "view-source",
  "chrome",
  "chrome-extension",
  "moz-extension",
  "ms-browser-extension",
  "search",
  "search-ms",
  "shell",
  "jar",
  "res",
  "facetime",
  "facetime-audio",
  "skype",
  "steam",
  "smb",
  "nfs",
  "afp",
  "ldap",
  "telnet",
  "ssh",
  "callto",
  "sip",
  "sips",
  "vnc",
  "rdp",
  "webcal",
  "irc",
  "magnet",
  "market",
  "itunes",
]);

/** Whole families of OS handlers: `ms-word:`, `ms-settings:`, `itms-services:`, `x-apple-reminderkit:`. */
const RESERVED_PREFIXES = ["ms-", "itms", "x-apple"];

const PRIVATE_SCHEME = /^[a-z][a-z0-9+.-]{1,63}$/;

/**
 * The scheme an app on this device registered (`cursor` for
 * `cursor://anysphere.cursor-retrieval/oauth/callback`, `com.example.app` for
 * `com.example.app:/oauth2redirect`), or null when the URI doesn't start with
 * one an app may claim.
 */
export function appScheme(uri: string | null | undefined): string | null {
  const scheme = /^([^:/?#]+):/.exec(uri ?? "")?.[1];
  if (!scheme || !PRIVATE_SCHEME.test(scheme) || RESERVED_SCHEMES.has(scheme)) return null;
  return RESERVED_PREFIXES.some((p) => scheme.startsWith(p)) ? null : scheme;
}

/**
 * The server's `redirect_to` is the registered URI with the answer appended:
 * the URI itself, then `?` or `&` and the parameters, or nothing. A different
 * character after it would be another address that only starts the same way
 * (`cursor://x.evil` after `cursor://x`).
 */
function extendsUri(redirectTo: string, redirectUri: string): boolean {
  if (!redirectUri || !redirectTo.startsWith(redirectUri)) return false;
  const next = redirectTo.charAt(redirectUri.length);
  return next === "" || next === "?" || next === "&";
}

/**
 * Printable ASCII only. Nothing the server builds has anything else (a URI's
 * own non-ASCII arrives percent-encoded), and whitespace, a control character
 * (C0 or C1) or a bidi override is something an OS handler, or a person reading
 * it, may take for something else.
 */
const printableAscii = (s: string): boolean => /^[\x21-\x7e]*$/.test(s);

/** An app's registered URI sits under the address shown for it: that address, then `/`, `?` or nothing. */
function underShownApp(uri: string, shown: string): boolean {
  if (!shown || !uri.startsWith(shown)) return false;
  const next = uri.charAt(shown.length);
  return next === "" || next === "/" || next === "?" || shown.endsWith(":");
}

/** A website's registered URI: https, on exactly the host shown. */
function onShownSite(uri: string, shown: string): boolean {
  const href = httpUrl(uri);
  if (!href) return false;
  const url = new URL(href);
  return url.protocol === "https:" && bareHost(url.host) === bareHost(shown);
}

/**
 * Where to send the browser once the person has answered, or null when it
 * isn't somewhere the page should go. The server built `redirect_to`; this is
 * the last look before leaving.
 *
 * With the request's kind and exact URI (the server's newer answer), it must be
 * that URI followed by `?`, `&` or nothing. A website's URI must be https on
 * the host the person was shown; a loopback address http(s) on it; an app's
 * must carry a scheme an app may claim and sit under the address shown. Without
 * them (an older server), only an https URL on the host shown is followed, or
 * http(s) for this device. A `javascript:` URL is never one: it would run here,
 * on brainstorm.world. Anything but printable ASCII is refused outright.
 */
export function followUrl(redirectTo: string, address: ReturnAddress): string | null {
  const to = redirectTo.trim();
  if (!to || !printableAscii(to)) return null;
  const kind = address.redirect_kind;
  const uri = address.redirect_uri?.trim();
  if (!kind || !uri) return returnUrl(to, address.redirect_host);
  if (!printableAscii(uri) || !extendsUri(to, uri)) return null;
  if (kind === "app") return appScheme(uri) && underShownApp(uri, address.redirect_host.trim()) ? to : null;
  if (kind === "web" && !onShownSite(uri, address.redirect_host)) return null;
  return returnUrl(to, address.redirect_host);
}

/**
 * An http(s) URL on the host the person was shown, or null: https for a
 * website, either for an app listening on this device. `redirectHost`
 * matches with or without a port, as the server may send either.
 */
export function returnUrl(redirectTo: string, redirectHost: string): string | null {
  const href = httpUrl(redirectTo);
  if (!href || !printableAscii(href.trim())) return null;
  const url = new URL(href);
  const shown = bareHost(redirectHost);
  if (!shown) return null;
  if (url.protocol !== "https:" && !isLoopbackHost(url.host)) return null;
  return shown === bareHost(url.host) || shown === bareHost(url.hostname) ? url.href : null;
}

/** The kind of return address, read from the host when an older server doesn't say. */
export function redirectKind(address: ReturnAddress): RedirectKind {
  if (address.redirect_kind) return address.redirect_kind;
  return isLoopbackHost(address.redirect_host) ? "loopback" : "web";
}

/** The scheme an `app` return address registered, for saying so: from the exact URI, else the shown host. */
export function shownScheme(address: ReturnAddress): string | null {
  return appScheme(address.redirect_uri) ?? appScheme(address.redirect_host);
}

/** An app that listens on this device itself (a desktop or command-line app), not a website. */
export function isLoopbackHost(host: string): boolean {
  const name = host
    .trim()
    .toLowerCase()
    .replace(/^\[([^\]]*)\](:\d+)?$/, "$1")
    .replace(/^([^:]+):\d+$/, "$1");
  return name === "localhost" || name.endsWith(".localhost") || name === "::1" || /^127(\.\d{1,3}){3}$/.test(name);
}

/**
 * The app's home page, if it gave a web address: its host to print, and
 * whether to link it. It is linked only when it is the return address's own
 * site — the same host or a parent domain of a website's — so an app that
 * calls itself Claude can't borrow claude.ai's weight; otherwise the page only
 * says what the app claims.
 */
export function appWebsite(
  clientUri: string | null | undefined,
  address: ReturnAddress,
): { href: string; host: string; linked: boolean } | null {
  const href = httpUrl(clientUri);
  if (!href) return null;
  const url = new URL(href);
  return { href: url.href, host: url.host, linked: sameSite(url.hostname, address) };
}

function sameSite(siteHost: string, address: ReturnAddress): boolean {
  if (redirectKind(address) !== "web") return false;
  const site = bareHost(siteHost);
  const shown = bareHost(address.redirect_host).replace(/:\d+$/, "");
  if (!site.includes(".") || !shown) return false;
  return shown === site || shown.endsWith(`.${site}`);
}

/**
 * What an app says about itself (its name, a host), ready to print: without
 * Unicode's invisible format characters (category Cf: bidi overrides and
 * isolates, zero-width spaces, soft hyphens), which can reverse or hide what
 * the person reads. Print it inside `<bdi>` too, so right-to-left text in it
 * can't reorder the sentence around it.
 */
export function shownText(value: string): string {
  return value.replace(/\p{Cf}/gu, "");
}

/**
 * A server timestamp as epoch milliseconds, or null. FastAPI writes naive UTC
 * (`2026-12-03T04:46:20`) as often as it writes an offset, and `Date` would read
 * a naive one as local time, so one without a zone is taken as UTC.
 */
export function serverTime(value: string | null | undefined): number | null {
  const s = value?.trim();
  if (!s) return null;
  const zoned = /(Z|[+-]\d{2}:?\d{2})$/i.test(s) || !s.includes("T") ? s : `${s}Z`;
  const ms = Date.parse(zoned);
  return Number.isFinite(ms) ? ms : null;
}

/** `npub1abcdefgh…wxyz`: enough to tell two keys apart at a glance. */
export function shortNpub(npub: string): string {
  return npub.length > 20 ? `${npub.slice(0, 12)}…${npub.slice(-6)}` : npub;
}

/**
 * The request is unknown, expired, or already answered (the server's 404, or a
 * 410): nothing on this page can help, and the app has to start again.
 */
export function isRequestGone(err: unknown): boolean {
  const status = (err as { status?: unknown } | null)?.status;
  return status === 404 || status === 410;
}

/** Leave the app for the app that asked: a full page load, as OAuth's return is. */
export function leaveTo(url: string): void {
  window.location.assign(url);
}

/**
 * This page is inside another site's frame. A site that frames `/connect` could
 * lay its own page over Allow and steer a click onto it (clickjacking); nginx
 * forbids the framing too, and this is the page's own check for wherever it
 * isn't served by that nginx. A browser that won't say is taken as framed.
 */
export function isFramed(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}
