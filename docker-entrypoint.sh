#!/bin/sh
set -e

# Overridable only so the test (client/src/test/dockerEntrypoint.test.ts) can run
# this against a scratch copy; the image always uses the defaults.
UI_HTML_ROOT="${UI_HTML_ROOT:-/usr/share/nginx/html}"
UI_NGINX_ETC="${UI_NGINX_ETC:-/etc/nginx}"

CONFIG_FILE="$UI_HTML_ROOT/config.js"

# sed's in-place flag isn't one flag: GNU and BusyBox (the image) take `-i` bare,
# BSD (a Mac, where the tests run this script) reads the next word as a backup
# suffix. So an edit is written beside the file and moved over it, which every
# sed does the same way, and which the inline config below already does.
sed_in_place() {
  target=$1
  shift
  sed "$@" "$target" > "$target.tmp"
  mv "$target.tmp" "$target"
}

if [ -f "$CONFIG_FILE" ]; then
  for var in VITE_API_URL VITE_NIP85_RELAY_URL VITE_NIP46_RELAY_URL VITE_SEARCH_RELAY_URL VITE_TAG_RELAY_URLS VITE_FEATURE_AGENT_SUITE VITE_FEATURE_ASSISTANTS_ADMIN VITE_FEATURE_OBSERVER_FALLBACK VITE_FEATURE_ASSISTANT_FOR_ALL VITE_IMG_PROXY VITE_PUBLIC_ORIGIN VITE_HOUSE_OBSERVER VITE_MCP_URL VITE_PHOTO_SERVER; do
    eval value=\"\$$var\"
    # Escape sed delimiters in value
    escaped=$(printf '%s' "$value" | sed -e 's/[\/&|]/\\&/g')
    sed_in_place "$CONFIG_FILE" "s|__${var}__|${escaped}|g"
  done
fi

# --- Preconnect hints --------------------------------------------------------
# The app talks to the API and the relays on origins only known at deploy time,
# so index.html carries a marker the build cannot fill. Same env as config.js;
# wss:// origins preconnect over https:// — same host, same TCP + TLS.
PRECONNECT=""
for url in "$VITE_API_URL" "$VITE_SEARCH_RELAY_URL" "$VITE_NIP85_RELAY_URL"; do
  [ -n "$url" ] || continue
  origin=$(printf '%s' "$url" | sed -e 's|^ws|http|' -e 's|\(https\{0,1\}://[^/]*\).*|\1|')
  case "$PRECONNECT" in *"\"$origin\""*) continue ;; esac
  PRECONNECT="${PRECONNECT}<link rel=\"preconnect\" href=\"$origin\" crossorigin>"
done

if [ -n "$PRECONNECT" ]; then
  escaped=$(printf '%s' "$PRECONNECT" | sed -e 's/[\/&|]/\\&/g')
  for page in index 200 404; do
    file="$UI_HTML_ROOT/${page}.html"
    [ -f "$file" ] && sed_in_place "$file" "s|<!--PRECONNECT-->|${escaped}|"
  done
fi

# --- Inline config -----------------------------------------------------------
# <script src="/config.js"> is parser-blocking: every page load paid a round trip
# for it before anything else in <head> ran (and up to the worker's 4s slow-
# network wait on a flaky link). So the pages carry config.js's contents inline,
# between markers index.html keeps for it; config.js itself stays, for the APK
# (which has no entrypoint and loads it from the tag the markers hold), the
# service worker's install list, and anything else that reads it.
#
# The inline copy IS config.js as substituted above, so the two can't disagree
# and no value is re-quoted here. Only `<` is rewritten, to `\x3C`: every value
# sits inside a JS string, where that escape reads back as `<`, and without it a
# value containing `</script>` or `<!--` would end the script early in HTML.
#
# The markers stay around the inline copy, so a container restart replaces it
# again rather than finding nothing to replace.
if [ -f "$CONFIG_FILE" ]; then
  INLINE_CONFIG=$(mktemp)
  sed -e 's/</\\x3C/g' "$CONFIG_FILE" > "$INLINE_CONFIG"
  for page in index 200 404; do
    file="$UI_HTML_ROOT/${page}.html"
    [ -f "$file" ] && grep -q '<!--CONFIG-START-->' "$file" || continue
    awk -v config="$INLINE_CONFIG" '
      /<!--CONFIG-START-->/ {
        print "<!--CONFIG-START--><script>"
        while ((getline line < config) > 0) print line
        close(config)
        print "</script><!--CONFIG-END-->"
        skip = 1
      }
      skip && /<!--CONFIG-END-->/ { skip = 0; next }
      !skip { print }
    ' "$file" > "$file.tmp"
    mv "$file.tmp" "$file"
  done
  rm -f "$INLINE_CONFIG"
fi

# --- Security headers --------------------------------------------------------
# Every response carries these (nginx.conf includes the file at server level and
# in each location with an add_header of its own, since a location that adds
# any header inherits none). Written here rather than in nginx.conf because the
# policy names the page's inline scripts by their SHA-256, and one of them, the
# inline config above, is only known now.
#
# CSP_MODE: `report-only` (the default: the browser reports a violation in the
# console and blocks nothing), `enforce`, or `off`. Report-only first, so what the
# paths no test reaches (scores, the network pages, a live Treasure Map publish, a
# Flash payment, real devices) shows in the console before anything is refused;
# a deploy sets CSP_MODE=enforce once that console is quiet.
#
# HSTS_MAX_AGE: seconds a browser keeps Strict-Transport-Security, a day by
# default. A browser keeps HSTS for that long even after a revert, so it starts
# short; raise it (31536000 is a year) once every host serving this image is
# known to be https only. Anything but a plain number of seconds keeps the day.
#
# What the app reaches, and why each source list is what it is:
#   script-src   our own files, the inline scripts by hash, and wasm (the
#                signature verifier compiles nostr-wasm from bytes).
#   style-src    'unsafe-inline': Radix and the toast/charts libraries set
#                style attributes and inject <style>; CSS can't run script.
#   connect-src  https: and wss:. Relays, NIP-05, LNURL, Blossom servers and
#                link previews are wherever their owners put them.
#   img/media    any web address, data: and blob: (pictures and voice notes
#                come from anyone's host; DM attachments are blob: URLs).
#   frame-src    https: (YouTube, Twitch, zap.stream, OpenStreetMap players).
#   frame-ancestors 'none': nobody frames the page that holds a reader's keys.
HEADERS_FILE="$UI_NGINX_ETC/security-headers.conf"
CSP_MODE="${CSP_MODE:-report-only}"
HSTS_MAX_AGE="${HSTS_MAX_AGE:-86400}"
case "$HSTS_MAX_AGE" in
  '' | *[!0-9]*) HSTS_MAX_AGE=86400 ;;
esac

# The base64 SHA-256 of every inline <script> in the pages, one per line: the
# CSP's 'sha256-…' sources. Byte-exact (LC_ALL=C): the hash is of the text
# between <script …> and </script>, as the browser sees it. Comments are
# skipped, so a `<script` written in one is not taken for a script; a script
# with a src, or a data block (a type that isn't JavaScript), needs no hash.
inline_script_hashes() {
  scratch=$(mktemp -d)
  n=0
  for page in index 200 404; do
    file="$UI_HTML_ROOT/${page}.html"
    [ -f "$file" ] || continue
    n=$((n + 1))
    LC_ALL=C awk -v out="$scratch/$n" '
      { doc = doc $0 "\n" }
      END {
        count = 0
        rest = doc
        for (;;) {
          s = index(rest, "<script")
          c = index(rest, "<!--")
          if (c > 0 && (s == 0 || c < s)) {
            rest = substr(rest, c + 4)
            e = index(rest, "-->")
            if (e == 0) break
            rest = substr(rest, e + 3)
            continue
          }
          if (s == 0) break
          rest = substr(rest, s)
          t = index(rest, ">")
          if (t == 0) break
          tag = tolower(substr(rest, 1, t))
          rest = substr(rest, t + 1)
          k = index(rest, "</script>")
          if (k == 0) break
          body = substr(rest, 1, k - 1)
          rest = substr(rest, k + 9)
          if (tag ~ /[ \t\n]src[ \t\n]*=/) continue
          if (tag ~ /[ \t\n]type[ \t\n]*=/ && tag !~ /type[ \t\n]*=[ \t\n]*"?(text\/javascript|module|application\/javascript)"?[ \t\n>]/) continue
          count++
          f = out "." count
          printf "%s", body > f
          close(f)
        }
      }
    ' "$file"
  done
  for f in "$scratch"/*; do
    [ -f "$f" ] || continue
    sha256sum "$f" | LC_ALL=C awk '
      BEGIN { H = "0123456789abcdef"; B = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/" }
      {
        hex = tolower($1); out = ""
        for (i = 1; i <= length(hex); i += 6) {
          chunk = substr(hex, i, 6); bytes = length(chunk) / 2; v = 0
          for (j = 1; j <= length(chunk); j++) v = v * 16 + index(H, substr(chunk, j, 1)) - 1
          for (j = bytes; j < 3; j++) v = v * 256
          out = out substr(B, int(v / 262144) % 64 + 1, 1) substr(B, int(v / 4096) % 64 + 1, 1)
          out = out (bytes > 1 ? substr(B, int(v / 64) % 64 + 1, 1) : "=") (bytes > 2 ? substr(B, v % 64 + 1, 1) : "=")
        }
        print out
      }'
  done | sort -u
  rm -rf "$scratch"
}

SCRIPT_SOURCES="'self' 'wasm-unsafe-eval'"
for hash in $(inline_script_hashes); do
  SCRIPT_SOURCES="$SCRIPT_SOURCES 'sha256-$hash'"
done
CSP="default-src 'self'; script-src $SCRIPT_SOURCES; style-src 'self' 'unsafe-inline'; img-src 'self' https: http: data: blob:; media-src 'self' https: http: data: blob:; font-src 'self' data:; connect-src 'self' https: wss: data: blob:; frame-src 'self' https:; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"

{
  case "$CSP_MODE" in
    off) ;;
    enforce) echo "add_header Content-Security-Policy \"$CSP\" always;" ;;
    *) echo "add_header Content-Security-Policy-Report-Only \"$CSP\" always;" ;;
  esac
  echo 'add_header X-Content-Type-Options "nosniff" always;'
  echo 'add_header X-Frame-Options "DENY" always;'
  echo 'add_header Referrer-Policy "strict-origin-when-cross-origin" always;'
  echo 'add_header Permissions-Policy "camera=(), microphone=(self), geolocation=(self), payment=(), usb=(), serial=(), hid=(), midi=(), display-capture=()" always;'
  echo "add_header Strict-Transport-Security \"max-age=$HSTS_MAX_AGE\" always;"
} > "$HEADERS_FILE"
# -----------------------------------------------------------------------------

# --- Site trust signals ------------------------------------------------------
# robots.txt and the Canonical line of security.txt are per-deployment, but the
# image is shared across production, the production alias, and staging. Both are
# therefore written here at container start rather than baked into the build.

# robots.txt — fails CLOSED. Only a deployment that explicitly sets
# ALLOW_INDEXING=true is indexable; everything else disallows crawling, so a
# staging deployment can never compete with production in search results.
ROBOTS_FILE="$UI_HTML_ROOT/robots.txt"
if [ "${ALLOW_INDEXING}" = "true" ]; then
  printf 'User-agent: *\nAllow: /\n' > "$ROBOTS_FILE"
else
  printf 'User-agent: *\nDisallow: /\n' > "$ROBOTS_FILE"
fi

# security.txt Canonical — RFC 9116 §2.5.2: if the URL the file was retrieved
# from matches none of its Canonical fields, the contents SHOULD NOT be trusted.
# So the field is appended only when a public hostname is configured, and
# OMITTED otherwise — the field is optional, which makes absence safe and a
# wrong value actively harmful.
#
# CANONICAL_HOSTS accepts a comma- or space-separated LIST, and emits one
# Canonical line per host. This is required, not a convenience: a single
# deployment serves more than one hostname (prod-values.yaml lists both
# brainstorm.nosfabrica.com and brainstorm.world under domains.ui), and a
# document naming only one of them is invalid on the other. RFC 9116 permits
# repeated Canonical fields for exactly this case.
#
# Each host is validated as a bare hostname. A typo that produced a malformed
# URI would invalidate the whole document, so a bad entry is dropped with a
# warning rather than emitted.
SECURITY_FILE="$UI_HTML_ROOT/.well-known/security.txt"
if [ -f "$SECURITY_FILE" ]; then
  # Strip first, then append. A container RESTART re-runs this entrypoint
  # against the same writable layer, so appending unconditionally would add a
  # duplicate set of Canonical lines on every restart.
  sed_in_place "$SECURITY_FILE" '/^Canonical: /d'
fi
if [ -f "$SECURITY_FILE" ] && [ -n "${CANONICAL_HOSTS}" ]; then
  for host in $(printf '%s' "${CANONICAL_HOSTS}" | tr ',' ' '); do
    if printf '%s' "$host" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$'; then
      printf 'Canonical: https://%s/.well-known/security.txt\n' "$host" >> "$SECURITY_FILE"
    else
      echo "[entrypoint] WARN: CANONICAL_HOSTS entry '$host' is not a bare hostname; omitting it from security.txt" >&2
    fi
  done
fi
# -----------------------------------------------------------------------------

# --- Agent discovery: /llms.txt and /.well-known/ai-catalog.json ---------------
# Where an AI agent finds this deployment's two MCP servers (pages/DeveloperMcpPage
# says the same to people). Per-deployment like robots.txt, so written here, from
# the same config the app reads (lib/mcpAddresses.ts derives them the same way):
#   Brainstorm MCP  VITE_MCP_URL when it is an https:// address, else production's
#   Relay MCP       https://<VITE_SEARCH_RELAY_URL's host>/mcp when that is wss://
#   this site       VITE_PUBLIC_ORIGIN, else the first CANONICAL_HOSTS host
# Each value is checked against a strict pattern before it is written into JSON
# and text, so a malformed one falls back to production's instead of breaking
# (or injecting into) either document. Rewritten whole on every start.
HTTPS_URL='^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._~/-]*)?$'
MCP_URL=$(printf '%s' "${VITE_MCP_URL}" | tr -d '[:space:]' | sed -e 's|/*$||')
printf '%s' "$MCP_URL" | grep -Eq "$HTTPS_URL" || MCP_URL="https://brainstorm.world/mcp"
RELAY_HOST=$(printf '%s' "${VITE_SEARCH_RELAY_URL}" | tr -d '[:space:]' | sed -n -e 's|^wss://\([A-Za-z0-9.-]*\(:[0-9]*\)\{0,1\}\)\(/.*\)\{0,1\}$|\1|p')
if [ -n "$RELAY_HOST" ] && printf 'https://%s' "$RELAY_HOST" | grep -Eq "$HTTPS_URL"; then
  RELAY_MCP_URL="https://$RELAY_HOST/mcp"
else
  RELAY_MCP_URL="https://search.brainstorm.world/mcp"
fi
SITE_ORIGIN=$(printf '%s' "${VITE_PUBLIC_ORIGIN}" | tr -d '[:space:]' | sed -e 's|/*$||')
if ! printf '%s' "$SITE_ORIGIN" | grep -Eq '^https://[A-Za-z0-9.-]+(:[0-9]+)?$'; then
  SITE_ORIGIN=""
  for host in $(printf '%s' "${CANONICAL_HOSTS}" | tr ',' ' '); do
    if printf 'https://%s' "$host" | grep -Eq '^https://[A-Za-z0-9.-]+$'; then
      SITE_ORIGIN="https://$host"
      break
    fi
  done
  [ -n "$SITE_ORIGIN" ] || SITE_ORIGIN="https://brainstorm.world"
fi

cat > "$UI_HTML_ROOT/llms.txt" <<LLMS
# Brainstorm

> Brainstorm ranks nostr through each person's web of trust (GrapeRank). AI agents use it through two MCP servers (Streamable HTTP; protocol versions 2026-07-28, 2025-11-25, 2025-06-18, 2025-03-26).

## MCP servers

- [Brainstorm MCP]($MCP_URL): people, trust scores, follow paths, alerts, merchants and the signed-in person's own account, ranked through their web of trust. Sign-in with any nostr key over OAuth 2.1 (client ID metadata documents, PKCE). Tools: brainstorm_trust, brainstorm_profile, brainstorm_connections, brainstorm_path, brainstorm_alerts, brainstorm_merchants, my_graperank, my_preset (the only one that changes anything), my_subscription, my_support, my_assistant. Server card: $MCP_URL/server-card
- [Relay MCP]($RELAY_MCP_URL): read-only search over the nostr events Brainstorm's search relay holds, no sign-in. Connect to $RELAY_MCP_URL/<npub> to rank through that npub's web of trust; every search needs a lens: that npub, observer:<npub> in the query, or include:spam for every event unranked. Tools: events_search (NIP-50 search, up to 20,000 events a call, larger answers as an NDJSON export) and events_count (NIP-45 COUNT, by kind, day, author or hashtag). Server card: $RELAY_MCP_URL/server-card

The Brainstorm MCP tells a signed-in agent its own Relay MCP address and Brainstorm's (the House view).

## Docs

- [MCP for AI agents]($SITE_ORIGIN/developers/mcp): both servers, how to connect, every tool
- [AI catalog]($SITE_ORIGIN/.well-known/ai-catalog.json): both server cards
- [Developers]($SITE_ORIGIN/developers): NIP-50 relay search, Open Ranking, Trusted Assertions
LLMS

mkdir -p "$UI_HTML_ROOT/.well-known"
cat > "$UI_HTML_ROOT/.well-known/ai-catalog.json" <<CATALOG
{
  "specVersion": "0.9",
  "host": {
    "displayName": "Brainstorm",
    "documentationUrl": "$SITE_ORIGIN/developers/mcp",
    "logoUrl": "$SITE_ORIGIN/favicon-192.png"
  },
  "entries": [
    {
      "identifier": "urn:air:brainstorm.world:mcp:brainstorm",
      "type": "application/mcp-server-card+json",
      "url": "$MCP_URL/server-card"
    },
    {
      "identifier": "urn:air:brainstorm.world:mcp:relay",
      "type": "application/mcp-server-card+json",
      "url": "$RELAY_MCP_URL/server-card"
    }
  ]
}
CATALOG
# -----------------------------------------------------------------------------

# nginx does not read /etc/resolv.conf, but it needs a resolver to look up the
# brainstorm-og upstream lazily (which is what lets nginx boot when that service
# is absent). The first nameserver here is 127.0.0.11 under compose and the
# kube-dns ClusterIP in k8s, so one line covers both.
: "${OG_RESOLVER:=$(awk '/^nameserver/ {print $2; exit}' /etc/resolv.conf)}"
: "${OG_RESOLVER:=127.0.0.11}"

# Defaults to the compose service name. Kubernetes MUST override it: the chart
# names the Service `<release>-brainstorm-og`, so the bare name does not resolve
# there — and because an unresolvable upstream falls back to the SPA, getting
# this wrong fails silently as "unfurls don't work".
: "${OG_UPSTREAM:=brainstorm-og:8080}"
# Same rules as OG_UPSTREAM: FQDN under Kubernetes. Unreachable → /img/ redirects to the original.
: "${IMG_UPSTREAM:=imgproxy:8080}"

# Trusted proxy hops for /img/'s per-IP rate limit. Always written, empty when
# unset, because nginx cannot conditionally include a file that may not exist.
REALIP_FILE="$UI_NGINX_ETC/img-realip.conf"
: > "$REALIP_FILE"
if [ -n "${IMG_TRUSTED_CIDR}" ]; then
  for cidr in $(printf '%s' "${IMG_TRUSTED_CIDR}" | tr ',' ' '); do
    echo "set_real_ip_from ${cidr};" >> "$REALIP_FILE"
  done
  {
    echo "real_ip_header X-Forwarded-For;"
    echo "real_ip_recursive on;"
  } >> "$REALIP_FILE"
fi
export OG_RESOLVER OG_UPSTREAM IMG_UPSTREAM IMG_REFERER_HOSTS

TEMPLATE="$UI_NGINX_ETC/templates/default.conf.template"
if [ -f "$TEMPLATE" ]; then
  envsubst '${OG_RESOLVER} ${OG_UPSTREAM} ${IMG_UPSTREAM} ${IMG_REFERER_HOSTS}' < "$TEMPLATE" > "$UI_NGINX_ETC/conf.d/default.conf"
fi

exec "$@"
