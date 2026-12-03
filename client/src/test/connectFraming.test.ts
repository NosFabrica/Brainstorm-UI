// @vitest-environment node
/**
 * `/connect`, the MCP consent page, can't be framed (docs/adr/0012): a site
 * that frames it could lay its own page over Allow and steer a click onto it.
 * The headers are scoped to that page alone — nothing else is known to be
 * safe to forbid — so the location must exist, match what the SPA routes as
 * `/connect`, and send both headers on every answer.
 */
import { describe, expect, it } from "vitest";
import { locationBody, nginxConf } from "./nginxConf";

const MATCHER = "~* ^/connect/?$";

describe("nginx /connect", () => {
  const body = locationBody(MATCHER);

  it("forbids every frame, with the header old browsers read too", () => {
    expect(body).toContain(`add_header Content-Security-Policy "frame-ancestors 'none'" always;`);
    expect(body).toContain('add_header X-Frame-Options "DENY" always;');
  });

  it("serves the SPA from this location, revalidated like index.html", () => {
    // A fallback URI would redirect to `location = /index.html` and lose the headers.
    expect(body).toContain("try_files /index.html =404;");
    expect(body).toContain('add_header Cache-Control "no-cache";');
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
