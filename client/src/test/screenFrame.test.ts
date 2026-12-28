// @vitest-environment node
/**
 * The page a screen's program runs in (public/screen-frame.html, docs/adr/0016) is what stands between
 * code a model wrote and the person's session and keys. Its walls are said in three places (the page's
 * own policy, nginx's header, the app's sandbox attribute), and one that goes missing fails nothing
 * else: they are held together here. That they hold in a browser is e2e/screen-sandbox.spec.ts.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { strategyFor } from "@/sw/sw";
import { locationBody } from "./nginxConf";

const CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const page = fs.readFileSync(path.join(CLIENT, "public/screen-frame.html"), "utf8");
const app = fs.readFileSync(path.join(CLIENT, "src/services/assistant/screenFrame.ts"), "utf8");
const header = locationBody("= /screen-frame.html");

const own = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(page)![1];
const sent = /add_header Content-Security-Policy "([^"]+)" always;/.exec(header)![1];
const directives = (csp: string) => csp.split(";").map((d) => d.trim());

describe("the page a screen's program runs in", () => {
  it("runs its own script, by hash, and the program's worker, and nothing else", () => {
    const scripts = [...page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(1);
    const hash = crypto.createHash("sha256").update(scripts[0][1], "utf8").digest("base64");
    for (const csp of [own, sent]) expect(directives(csp)).toContain(`script-src 'sha256-${hash}' blob:`);
  });

  it("lets nothing out, by its own policy and by nginx's", () => {
    for (const csp of [own, sent]) {
      expect(directives(csp)).toEqual(
        expect.arrayContaining(["default-src 'none'", "worker-src blob:", "base-uri 'none'", "form-action 'none'"]),
      );
      expect(csp).not.toMatch(/connect-src|img-src|frame-src|unsafe|https?:|'self'(?<!frame-ancestors 'self')/);
    }
  });

  it("never shares the app's origin, framed or opened on its own", () => {
    expect(directives(sent)).toContain("sandbox allow-scripts");
    expect(app).toContain('frame.setAttribute("sandbox", "allow-scripts")');
    expect(`${sent}${app.replace(/\/\/.*$/gm, "")}`).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
  });

  it("is framed by the app alone, and is nginx's answer, never the kept shell", () => {
    expect(directives(sent)).toContain("frame-ancestors 'self'");
    expect(header).toContain('add_header X-Frame-Options "SAMEORIGIN" always;');
    expect(header).not.toContain("security-headers.conf");
    const at = new URL("https://brainstorm.test/screen-frame.html");
    expect(strategyFor(at, { method: "GET", mode: "navigate" }, at.origin)).toBeNull();
  });
});
