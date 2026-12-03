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

/** A scheme no app may claim: the server refuses these, and the page does too (the contract's list). */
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
]);

const PRIVATE_SCHEME = /^[a-z][a-z0-9+.-]{1,63}$/;

/**
 * The scheme an app on this device registered (`cursor` for
 * `cursor://anysphere.cursor-retrieval/oauth/callback`, `com.example.app` for
 * `com.example.app:/oauth2redirect`), or null when the URI doesn't start with
 * one an app may claim.
 */
export function appScheme(uri: string | null | undefined): string | null {
  const scheme = /^([^:/?#]+):/.exec(uri ?? "")?.[1];
  return scheme && PRIVATE_SCHEME.test(scheme) && !RESERVED_SCHEMES.has(scheme) ? scheme : null;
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

/** Whitespace or a control character: nothing the server builds has one, and an OS handler may read it oddly. */
const unprintable = (s: string): boolean => [...s].some((c) => /\s/.test(c) || c.charCodeAt(0) < 0x20 || c === "\x7f");

/**
 * Where to send the browser once the person has answered, or null when it
 * isn't somewhere the page should go. The server built `redirect_to`; this is
 * the last look before leaving.
 *
 * With the request's kind and exact URI (the server's newer answer), it must be
 * that URI followed by `?`, `&` or nothing; a website or loopback address must
 * also be http(s) on the host the person was shown, and an app's must carry a
 * scheme an app may claim. Without them (an older server), only an http(s) URL
 * on the host shown is followed. A `javascript:` URL is never one: it would run
 * here, on brainstorm.world.
 */
export function followUrl(redirectTo: string, address: ReturnAddress): string | null {
  const to = redirectTo.trim();
  if (!to || unprintable(to)) return null;
  const kind = address.redirect_kind;
  const uri = address.redirect_uri?.trim();
  if (!kind || !uri) return returnUrl(to, address.redirect_host);
  if (!extendsUri(to, uri)) return null;
  if (kind === "app") return appScheme(uri) ? to : null;
  return returnUrl(to, address.redirect_host);
}

/**
 * An http(s) URL on the host the person was shown, or null. `redirectHost`
 * matches with or without a port, as the server may send either.
 */
export function returnUrl(redirectTo: string, redirectHost: string): string | null {
  const href = httpUrl(redirectTo);
  if (!href) return null;
  const url = new URL(href);
  const shown = bareHost(redirectHost);
  if (!shown) return null;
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

/** The app's home page as a link and the host to print for it, or null when it isn't a web address. */
export function appWebsite(clientUri: string | null | undefined): { href: string; host: string } | null {
  const href = httpUrl(clientUri);
  if (!href) return null;
  const url = new URL(href);
  return { href: url.href, host: url.host };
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
