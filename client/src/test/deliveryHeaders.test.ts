// @vitest-environment node
/**
 * How nginx hands the app's files out: compression, and how long a browser may
 * keep each kind. Every one of these fails silently — a page still loads, just
 * slower or staler — so the properties are held here.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";
import { SCORED_LEAGUES } from "@/config/scores";
import { locationBody, nginxConf } from "./nginxConf";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const dockerfile = fs.readFileSync(path.join(ROOT, "Dockerfile"), "utf8");

const PUBLIC_ART = 'add_header Cache-Control "public, max-age=86400, stale-while-revalidate=604800";';

describe("nginx /assets/", () => {
  const body = locationBody("^~ /assets/");

  it("sends one Cache-Control, immutable for a year", () => {
    expect(body).toContain('add_header Cache-Control "public, max-age=31536000, immutable";');
    expect(body).not.toMatch(/\bexpires\b/);
  });

  it("never marks a 404 immutable: a rolling deploy can 404 a chunk for a moment", () => {
    expect(body).not.toMatch(/immutable"\s+always/);
  });

  it("sends the .gz the image build wrote, and only here", () => {
    expect(body).toContain("gzip_static on;");
    expect(nginxConf.match(/gzip_static on;/g)).toHaveLength(1);
    // The Dockerfile compresses dist/assets alone: the HTML and config.js are rewritten at start.
    expect(dockerfile).toContain("readdirSync('dist/assets'");
  });
});

describe("nginx public/ art", () => {
  it.each(["/brand/", "/icons/", "/splash/", "/screenshots/"])("%s is cached a day and 404s when missing", (dir) => {
    const body = locationBody(`^~ ${dir}`);
    expect(body).toContain(PUBLIC_ART);
    expect(body).toContain("try_files $uri =404;");
  });

  it("caches images at the root the same way, below the dotfile rule", () => {
    const matcher = "~* ^/[^/]+\\.(?:png|webp|jpe?g|gif|svg|ico|avif)$";
    expect(locationBody(matcher)).toContain(PUBLIC_ART);
    expect(nginxConf.indexOf(`location ${matcher} {`)).toBeGreaterThan(nginxConf.indexOf("location ~ /\\. {"));
  });

  it("gives every file a content-derived mtime, so an unchanged file keeps its ETag across deploys", () => {
    expect(dockerfile).toMatch(/createHash\('sha256'\)[\s\S]*utimesSync/);
  });
});

describe("nginx HTML", () => {
  it("is revalidated, never no-store (which bars the back/forward cache and 304s)", () => {
    expect(nginxConf).not.toMatch(/Cache-Control "[^"]*no-store/);
    expect(locationBody("= /index.html")).toContain('add_header Cache-Control "no-cache";');
  });
});

describe("nginx compression", () => {
  it("compresses well, for proxied clients too, and says it varies", () => {
    expect(nginxConf).toContain("gzip_comp_level 6;");
    expect(nginxConf).toContain("gzip_vary on;");
    expect(nginxConf).toContain("gzip_proxied any;");
    for (const type of ["text/css", "application/javascript", "application/json", "application/manifest+json"])
      expect(nginxConf).toMatch(new RegExp(`gzip_types[^;]*${type.replace("+", "\\+")}`));
  });
});

describe("nginx /github/ and /openlibrary/", () => {
  const PROXIES = [
    { prefix: "/github/", upstream: "$github_upstream", host: "api.github.com" },
    { prefix: "/openlibrary/", upstream: "$openlibrary_upstream", host: "openlibrary.org" },
  ];

  it.each(PROXIES)("$prefix proxies to $host, resolved per request", ({ prefix, upstream, host }) => {
    const body = locationBody(`^~ ${prefix}`);
    expect(body).toContain(`set ${upstream} ${host};`);
    expect(body).toContain(`proxy_pass https://${upstream};`);
    // `set` is a rewrite-module directive: after `rewrite … break` it would never run.
    expect(body.indexOf(`set ${upstream}`)).toBeLessThan(body.indexOf("rewrite "));
    expect(body).toContain("proxy_ssl_server_name on;");
    expect(body).toMatch(/proxy_set_header User-Agent "[^"]+";/);
  });

  it.each(PROXIES)("$prefix caches, and serves the last copy when the upstream refuses", ({ prefix }) => {
    const body = locationBody(`^~ ${prefix}`);
    expect(body).toContain("proxy_cache lookups;");
    expect(body).toContain("proxy_ignore_headers Cache-Control Expires Set-Cookie Vary;");
    expect(body).toMatch(/proxy_cache_valid 200[^;]* 1d;/);
    expect(body).toMatch(/proxy_cache_use_stale [^;]*updating[^;]*http_403[^;]*http_429/);
    expect(nginxConf).toMatch(/proxy_cache_path \S+ [^;]*keys_zone=lookups:/);
  });

  it.each(PROXIES)("$prefix is GET only, rate-limited, and sends no cookie either way", ({ prefix }) => {
    const body = locationBody(`^~ ${prefix}`);
    expect(body).toContain("limit_except GET { deny all; }");
    expect(body).toContain("limit_req zone=lookup");
    expect(body).toContain('proxy_set_header Cookie "";');
    expect(body).toContain("proxy_hide_header Set-Cookie;");
  });

  it("brings Open Library's ISBN redirect back through this proxy, as a relative URL", () => {
    const body = locationBody("^~ /openlibrary/");
    expect(body).toContain("proxy_redirect https://openlibrary.org/ /openlibrary/;");
    expect(body).toContain("absolute_redirect off;");
  });
});

describe("nginx /openlibrary/search.json", () => {
  const body = () => locationBody("= /openlibrary/search.json");
  const FIELDS =
    "key,title,author_name,first_publish_year,cover_i,number_of_pages_median,editions,editions.key,editions.isbn,editions.language,editions.cover_i";

  it("proxies a book search to Open Library's, apart from the pages a book's own page asks", () => {
    expect(body()).toContain("set $openlibrary_upstream openlibrary.org;");
    expect(body()).toContain("proxy_pass https://$openlibrary_upstream;");
    expect(body().indexOf("set $openlibrary_upstream")).toBeLessThan(body().indexOf("rewrite "));
    expect(body()).toContain("limit_except GET { deny all; }");
    expect(body()).toMatch(/proxy_set_header User-Agent "BrainstormBot[^"]+";/);
  });

  it("passes on the question and nothing else of the query: what is read of an answer is ours to say", () => {
    // The trailing `?` drops what the caller sent: no other `fields` (every ISBN of every edition is
    // megabytes), no `limit` of their own, no stray parameter to make a new cache entry of every request.
    expect(body()).toContain(`rewrite ^ /search.json?q=$arg_q&fields=${FIELDS}&limit=8? break;`);
    expect(body()).toContain('proxy_cache_key "openlibrary$uri$is_args$args";');
    expect(body()).not.toContain("$request_uri");
  });

  it("holds the whole app to the one request a second Open Library allows a caller it can't write to", () => {
    expect(nginxConf).toMatch(/limit_req_zone \$server_name zone=booksearch:\S+ rate=1r\/s;/);
    expect(nginxConf).toMatch(/limit_req_zone \$binary_remote_addr zone=booksearch_client:\S+ rate=1r\/s;/);
    expect(body()).toContain("include /etc/nginx/img-realip.conf;");
    expect(body()).toMatch(/limit_req zone=booksearch_client burst=10 nodelay;/);
    expect(body()).toMatch(/limit_req zone=booksearch burst=\d+;/);
    expect(body()).not.toMatch(/limit_req zone=booksearch [^;]*nodelay/);
  });

  it("caches an answer for a day, and asks again once that day is up before it answers", () => {
    expect(body()).toContain("proxy_cache lookups;");
    expect(body()).toMatch(/proxy_cache_valid 200 1d;/);
    expect(body()).toMatch(/proxy_cache_use_stale error timeout http_403 http_429[^;]*;/);
    expect(body()).not.toMatch(/proxy_cache_use_stale [^;]*updating/);
    expect(body()).toContain('add_header Cache-Control "private, max-age=300";');
  });
});

describe("nginx /wikidata/", () => {
  const body = () => locationBody("^~ /wikidata/");

  it("proxies four questions to Wikidata, and nothing else", () => {
    expect(body()).toContain('if ($uri !~ "^/wikidata/(?:search|things|names|picture)$") { return 404; }');
    expect(body()).toContain("set $wikidata_upstream www.wikidata.org;");
    expect(body().indexOf("set $wikidata_upstream")).toBeLessThan(body().indexOf("rewrite "));
    expect(body()).toContain("limit_except GET { deny all; }");
    expect(body()).toContain('proxy_set_header Cookie "";');
  });

  it("fixes what is asked: a caller gives words, ids or a file's name, and no other part of the question", () => {
    const asked = [...body().matchAll(/rewrite \^\/wikidata\/(\w+)\$ \/w\/api\.php\?(\S+)\? break;/g)];
    expect(asked.map(([, which]) => which)).toEqual(["search", "things", "names", "picture"]);
    for (const [, , query] of asked) {
      expect(query).toContain("format=json&formatversion=2");
      expect(query.match(/\$\w+/g)).toHaveLength(1);
    }
    expect(body()).toContain('proxy_cache_key "wikidata$uri$is_args$args";');
    expect(body()).not.toContain("$request_uri");
  });

  it("is held under Wikimedia's 200 requests a minute for a caller that says who it is, and keeps an answer for a day", () => {
    const [, aSecond] = /limit_req_zone \$server_name zone=wikidata:\S+ rate=(\d+)r\/s;/.exec(nginxConf)!;
    expect(Number(aSecond) * 60).toBeLessThan(200);
    // Saying who it is takes a page or an address in the name; without one the limit is 10.
    expect(body()).toMatch(/User-Agent "BrainstormBot\/1\.0 \(\+https:\S+\)"/);
    expect(body()).toMatch(/limit_req zone=wikidata burst=\d+;/);
    expect(body()).toMatch(/proxy_cache_valid 200 1d;/);
  });
});

describe("nginx /openligadb/", () => {
  const body = () => locationBody("^~ /openligadb/");
  const allowed = () => new RegExp(/if \(\$uri !~ "([^"]+)"\) \{ return 404; \}/.exec(body())![1]);

  it("proxies one league's season from OpenLigaDB, and nothing else of its API", () => {
    expect(allowed().test("/openligadb/pl/2026")).toBe(true);
    for (const other of [
      "/openligadb/pl/2025",
      "/openligadb/bl1/2026",
      "/openligadb/pl/2026/3",
      "/openligadb/getavailableleagues",
    ])
      expect(allowed().test(other)).toBe(false);
    expect(body()).toContain("set $scores_upstream api.openligadb.de;");
    expect(body()).toContain("rewrite ^/openligadb/(.+)$ /getmatchdata/$1? break;");
    expect(body().indexOf("set $scores_upstream")).toBeLessThan(body().indexOf("rewrite "));
    expect(body()).toContain("proxy_pass https://$scores_upstream;");
    expect(body()).toContain("limit_except GET { deny all; }");
    expect(body()).toContain('proxy_set_header Cookie "";');
    expect(body()).toContain('proxy_set_header Authorization "";');
  });

  it("covers every league the app shows scores for", () => {
    for (const { source } of SCORED_LEAGUES) expect(allowed().test(`/openligadb/${source}/2026`)).toBe(true);
  });

  it("asks once in five minutes however many read it, and says who it is", () => {
    expect(body()).toMatch(/User-Agent "BrainstormBot\/1\.0 \(\+https:\S+\)"/);
    expect(body()).toContain("proxy_cache lookups;");
    expect(body()).toContain("proxy_cache_valid 200 5m;");
    expect(body()).toContain("proxy_cache_lock on;");
    expect(body()).toContain("proxy_cache_background_update on;");
    expect(body()).toMatch(/proxy_cache_use_stale error timeout updating http_\S+/);
    // What a caller adds to the address asks for no other copy.
    expect(body()).toContain('proxy_cache_key "openligadb$uri";');
    // A limit is counted before the cache is looked in, so one for the whole app would refuse readers a kept copy.
    expect(body().match(/limit_req zone=(\w+)/g)).toEqual(["limit_req zone=scores_client"]);
    expect(nginxConf).toMatch(/limit_req_zone \$binary_remote_addr zone=scores_client:/);
  });

  it("says when the source was asked, so an old copy never passes for a new one", () => {
    expect(body()).toContain("add_header X-Asked-At $upstream_http_date;");
  });
});

describe("nginx /applepodcasts/", () => {
  const body = () => locationBody("^~ /applepodcasts/");

  it("proxies a search and a lookup by id to Apple's podcast directory, and nothing else", () => {
    expect(body()).toContain('if ($uri !~ "^/applepodcasts/(?:search|lookup)$") { return 404; }');
    expect(body()).toContain("set $podcasts_upstream itunes.apple.com;");
    expect(body()).toContain("proxy_pass https://$podcasts_upstream;");
    expect(body().indexOf("set $podcasts_upstream")).toBeLessThan(body().indexOf("rewrite "));
    expect(body()).toContain("limit_except GET { deny all; }");
    expect(body()).toContain('proxy_set_header Cookie "";');
  });

  it("passes on the question and nothing else of the query: no callback, no other shape of answer", () => {
    expect(body()).toContain(
      "rewrite ^/applepodcasts/search$ /search?term=$arg_term&media=podcast&entity=podcast&limit=10? break;",
    );
    expect(body()).toContain("rewrite ^/applepodcasts/lookup$ /lookup?id=$arg_id&entity=podcast? break;");
    expect(body()).toContain('proxy_cache_key "applepodcasts$uri$is_args$args";');
    expect(body()).not.toContain("$request_uri");
  });

  it("holds the whole app to what Apple allows one address, and keeps an answer for a day", () => {
    expect(nginxConf).toMatch(/limit_req_zone \$server_name zone=podcasts:\S+ rate=20r\/m;/);
    expect(body()).toMatch(/limit_req zone=podcasts burst=\d+;/);
    expect(body()).toContain("proxy_cache lookups;");
    expect(body()).toMatch(/proxy_cache_valid 200 1d;/);
  });
});

describe("nginx /osm/", () => {
  const body = () => locationBody("^~ /osm/");

  it("proxies a place search and a lookup by map id to OpenStreetMap's search, and nothing else", () => {
    expect(body()).toContain('if ($uri !~ "^/osm/(?:search|lookup)$") { return 404; }');
    expect(body()).toContain("set $osm_upstream nominatim.openstreetmap.org;");
    expect(body()).toContain("proxy_pass https://$osm_upstream;");
    expect(body().indexOf("set $osm_upstream")).toBeLessThan(body().indexOf("rewrite "));
    expect(body()).toContain("proxy_ssl_server_name on;");
    // The search's usage policy asks an application to say who it is.
    expect(body()).toMatch(/proxy_set_header User-Agent "BrainstormBot[^"]+";/);
  });

  it("passes on the question and nothing else of the query: the answer's shape is ours to say", () => {
    // The trailing `?` drops what the caller sent: no `json_callback` (script from our origin), no
    // other `format` (a redirect to OpenStreetMap's own pages), no stray parameter to make a new
    // cache entry of every request.
    expect(body()).toContain(
      "rewrite ^/osm/search$ /search?q=$arg_q&format=jsonv2&addressdetails=1&extratags=1&limit=8? break;",
    );
    expect(body()).toContain(
      "rewrite ^/osm/lookup$ /lookup?osm_ids=$arg_osm_ids&format=jsonv2&addressdetails=1&extratags=1? break;",
    );
    // Cached by what was asked of the map, not by how the caller spelled it.
    expect(body()).toContain('proxy_cache_key "osm$uri$is_args$args";');
    expect(body()).not.toContain("$request_uri");
  });

  it("holds the whole app to one request a second, and no one caller to a flood of them", () => {
    // Keyed on the server, not the client: every reader's request leaves from the one address.
    expect(nginxConf).toMatch(/limit_req_zone \$server_name zone=osm:\S+ rate=1r\/s;/);
    // A caller's own limit is never tighter than the app's: where every caller arrives as one
    // address (no trusted proxy set), a tighter one would be the whole app's limit.
    expect(nginxConf).toMatch(/limit_req_zone \$binary_remote_addr zone=osm_client:\S+ rate=1r\/s;/);
    expect(body()).toContain("include /etc/nginx/img-realip.conf;");
    expect(body()).toMatch(/limit_req zone=osm_client burst=10 nodelay;/);
    expect(body()).toMatch(/limit_req zone=osm burst=\d+;/);
    expect(body()).not.toMatch(/limit_req zone=osm [^;]*nodelay/);
  });

  it("caches what the map said for a day, and asks again once that day is up before it answers", () => {
    expect(body()).toContain("proxy_cache lookups;");
    expect(body()).toContain("proxy_ignore_headers Cache-Control Expires Set-Cookie Vary;");
    expect(body()).toMatch(/proxy_cache_valid 200 1d;/);
    // The old answer is for when the map can't be asked, never in place of asking it: someone who
    // added a place to the map is not told "no such place" from yesterday's copy.
    expect(body()).toMatch(/proxy_cache_use_stale error timeout http_403 http_429[^;]*;/);
    expect(body()).not.toMatch(/proxy_cache_use_stale [^;]*updating/);
    expect(body()).not.toContain("proxy_cache_background_update");
    // The browser keeps it briefly and no shared cache does; nothing says whether it was asked before.
    expect(body()).toContain('add_header Cache-Control "private, max-age=300";');
    expect(body()).not.toContain("X-Cache-Status");
  });

  it("is GET only, and sends no cookie either way", () => {
    expect(body()).toContain("limit_except GET { deny all; }");
    expect(body()).toContain('proxy_set_header Cookie "";');
    expect(body()).toContain("proxy_hide_header Set-Cookie;");
  });
});
