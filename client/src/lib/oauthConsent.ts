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
 * Where to send the browser once the person has answered, or null when it
 * isn't somewhere the page should go: not an http(s) URL (a `javascript:` URL
 * would run here, on brainstorm.world), or not the host the person was shown
 * and agreed to. The server built it; this is the last look before leaving.
 * `redirectHost` matches with or without a port, as the server may send either.
 */
export function returnUrl(redirectTo: string, redirectHost: string): string | null {
  const href = httpUrl(redirectTo);
  if (!href) return null;
  const url = new URL(href);
  const shown = bareHost(redirectHost);
  if (!shown) return null;
  return shown === bareHost(url.host) || shown === bareHost(url.hostname) ? url.href : null;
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
