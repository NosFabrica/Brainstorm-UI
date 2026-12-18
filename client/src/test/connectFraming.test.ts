// @vitest-environment node
/**
 * `/connect`, the MCP consent page, can't be framed (docs/adr/0012): a site
 * that frames it could lay its own page over Allow and steer a click onto it.
 * The headers are scoped to that page alone — nothing else is known to be
 * safe to forbid — so the location must exist, match what the SPA routes as
 * `/connect`, keep the site-wide security headers (X-Frame-Options DENY among
 * them) and enforce `frame-ancestors 'none'` on every answer.
 */
import { describe, expect, it } from "vitest";
import { locationBody, nginxConf } from "./nginxConf";

const MATCHER = "~* ^/connect/?$";

describe("nginx /connect", () => {
  const body = locationBody(MATCHER);

  it("forbids every frame, enforced even while the site-wide CSP only reports", () => {
    expect(body).toContain(`add_header Content-Security-Policy "frame-ancestors 'none'" always;`);
  });

  it("keeps the site-wide security headers, X-Frame-Options DENY and HSTS among them", () => {
    // A location's own add_header drops every inherited one, so the set is included again.
    expect(body).toContain("include /etc/nginx/security-headers.conf;");
    expect(body).not.toMatch(/add_header X-Frame-Options/); // sent once, by the include
  });

  it("serves the SPA from this location, revalidated like index.html", () => {
    // A fallback URI would redirect to `location = /index.html` and lose the headers.
    expect(body).toContain("try_files /index.html =404;");
    expect(body).toContain('add_header Cache-Control "no-cache";');
  });

  // The server sends the browser to /connect?request=<id>; that id is the request's
  // only secret until it is answered, so it stays out of the access log.
  it("keeps the request id out of the access log", () => {
    expect(body).toMatch(/^\s*access_log off;$/m);
  });

  // The page's own asset requests would carry /connect?request=<id> as their Referer, and
  // nginx's log format records referers: the page sends none. The include's
  // strict-origin-when-cross-origin comes first, and the last policy a browser recognises wins.
  it("sends no Referer from the consent page, so the id doesn't reach a log that way", () => {
    const include = body.indexOf("include /etc/nginx/security-headers.conf;");
    const noReferrer = body.indexOf('add_header Referrer-Policy "no-referrer" always;');
    expect(noReferrer).toBeGreaterThan(include);
  });

  it("matches the paths the SPA routes as /connect (wouter: any case, one optional trailing slash)", () => {
    const re = /^\/connect\/?$/i;
    for (const path of ["/connect", "/connect/", "/Connect"]) expect(re.test(path)).toBe(true);
    for (const path of ["/connections", "/connect/x", "/x/connect"]) expect(re.test(path)).toBe(false);
  });

  it("sits among the regex locations, below the dotfile rule", () => {
    expect(nginxConf.indexOf(`location ${MATCHER} {`)).toBeGreaterThan(nginxConf.indexOf("location ~ /\\. {"));
  });
});
