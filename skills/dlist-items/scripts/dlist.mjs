#!/usr/bin/env node
/**
 * dlist: a Decentralized List (DCoSL) header and its items, from a list file
 * and a file of records, checked by Brainstorm's own list rules (./lib/lists.js,
 * built from Brainstorm-UI's client/src/lib/listTools.ts) and written as
 * unsigned events for nak to sign and publish. Nothing here signs, publishes
 * or reads a relay: nak does those.
 *
 *   dlist.mjs prompt   [--templates T]                          the tag grammar, with today's URL templates
 *   dlist.mjs find     HEADERS WORDS…                           headers already published that match the words
 *   dlist.mjs check    LIST [--items I] [--repeat F] [--templates T]  what's wrong, and how each item reads
 *   dlist.mjs build    LIST --author KEY --out DIR [--items I] [--repeat F] [--templates T]
 *                      [--signed-templates S] [--concept | --version-of ADDR --headers H]
 *                      [--relay R]… [--app URL]
 *   dlist.mjs brief    HEADER [--existing E] [--signer KEY] [--repeat F]  what an item of a published list must carry
 *   dlist.mjs fit      HEADER I [--existing E] [--signer KEY] [--repeat F] [--templates T] [--out DIR] [--relay R]…
 *                                                               fitted items checked, matched and ordered for review
 *
 * LIST is the JSON Brainstorm's List Management imports (Settings › Dictionary ›
 * List Management › New list › Import from JSON…): { d, tags, templates, example, notes }.
 * HEADER is a published header as `nak req` prints it (with --list ADDR when the file holds
 * several, and the list a version points at beside it or in --headers H), or a LIST with --author.
 * I is JSON Lines, one record per line: { "d": "<stable id>", "values": { field: value },
 * "tags": [[…]], "at": { "lat": …, "lon": … }, "fit": { … }, "leave": "<why>" } (the items file in
 * dlist-builder's references/publishing.md or dlist-items' references/fitting.md); "fit" is the
 * fitter's notes on the record, read here and never published; a line with "leave" is reported, not built.
 * F names fields the list repeats, comma-separated: an array there becomes one tag per value
 * instead of one joined value. brief and fit also take the fields the list's items already repeat.
 * T, S and E are JSON Lines of events, as `nak req` and `nak event` print them.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import * as L from "./lib/lists.js";

const TAG_HUB = "wss://dcosl.brainstorm.world";
const BRAINSTORM_DEFAULT = "https://brainstorm.world";
const NOBODY = "0".repeat(64);
// A place's spot and the wider cells a map asking by area finds it by, as Brainstorm writes them.
const SPOT = 9;
const WIDER = [6, 5, 4];
const ROLES = ["title", "summary", "image", "link", "media", "location"];

// ── arguments ──────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const out = { _: [], relay: [], repeat: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const name = a.slice(2);
    if (["concept", "json"].includes(name)) out[name] = true;
    else if (name === "relay") out.relay.push(argv[++i]);
    else if (name === "repeat") out.repeat.push(...(argv[++i] ?? "").split(",").filter(Boolean));
    else out[name] = argv[++i];
  }
  return out;
}

const fail = (message) => {
  console.error(`dlist: ${message}`);
  process.exit(1);
};

const readText = (file) => {
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    fail(`can't read ${file}: ${e.message}`);
  }
};

/** JSON Lines, leniently: blank lines and anything that isn't a JSON object (a prompt nak printed) are skipped. */
function readJsonl(file) {
  const out = [];
  for (const [n, line] of readText(file).split("\n").entries()) {
    const s = line.trim();
    if (!s.startsWith("{")) continue;
    try {
      out.push(JSON.parse(s));
    } catch (e) {
      fail(`${file}, line ${n + 1}: ${e.message}`);
    }
  }
  return out;
}

// ── bech32 (npub in, naddr out) ───────────────────────────────────────────

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i];
  }
  return chk;
}
const hrpExpand = (hrp) => [
  ...[...hrp].map((c) => c.charCodeAt(0) >> 5),
  0,
  ...[...hrp].map((c) => c.charCodeAt(0) & 31),
];

function convertBits(data, from, to, pad) {
  let acc = 0;
  let bits = 0;
  const out = [];
  const max = (1 << to) - 1;
  for (const v of data) {
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & max);
    }
  }
  if (pad && bits > 0) out.push((acc << (to - bits)) & max);
  return out;
}

function bech32Decode(s) {
  const lower = s.toLowerCase();
  const at = lower.lastIndexOf("1");
  const hrp = lower.slice(0, at);
  const data = [...lower.slice(at + 1)].map((c) => CHARSET.indexOf(c));
  if (at < 1 || data.some((d) => d < 0) || polymod([...hrpExpand(hrp), ...data]) !== 1) return null;
  return { hrp, bytes: convertBits(data.slice(0, -6), 5, 8, false) };
}

function bech32Encode(hrp, bytes) {
  const data = convertBits(bytes, 8, 5, true);
  const mod = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ 1;
  const checksum = [0, 1, 2, 3, 4, 5].map((i) => (mod >> (5 * (5 - i))) & 31);
  return hrp + "1" + [...data, ...checksum].map((d) => CHARSET[d]).join("");
}

const hex = (bytes) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
const bytesOf = (h) => h.match(/../g).map((x) => parseInt(x, 16));

/** A pubkey as 64 hex characters, from hex or an npub. */
function pubkeyOf(key) {
  if (!key) return null;
  if (/^[0-9a-f]{64}$/i.test(key)) return key.toLowerCase();
  if (key.startsWith("nsec")) fail("that's a secret key. Give the npub: nak signs, dlist never sees a secret.");
  const decoded = key.startsWith("npub1") ? bech32Decode(key) : null;
  if (!decoded || decoded.bytes.length !== 32) fail(`"${key}" isn't an npub or a 64-character hex pubkey.`);
  return hex(decoded.bytes);
}

/** NIP-19 naddr for a kind:pubkey:d address, with a relay hint. */
function naddrOf(kind, pubkey, d, relay) {
  const tlv = (type, bytes) => [type, bytes.length, ...bytes];
  const utf8 = (s) => [...new TextEncoder().encode(s)];
  const k = [(kind >>> 24) & 255, (kind >>> 16) & 255, (kind >>> 8) & 255, kind & 255];
  return bech32Encode("naddr", [...tlv(0, utf8(d)), ...tlv(1, utf8(relay)), ...tlv(2, bytesOf(pubkey)), ...tlv(3, k)]);
}

// ── the list ───────────────────────────────────────────────────────────────

/** URL templates from events (`nak req` output), as the renderers read them. */
const templatesFrom = (file) =>
  file
    ? readJsonl(file)
        .map((ev) => L.templateOf(ev))
        .filter(Boolean)
    : [];

/**
 * The list file read as List Management's import reads it, and the header it
 * would publish: new URL templates still named by their stand-in ids unless
 * `signed` gives the events they were published as.
 */
function prepareList(file, { author, templates, signed, concept, versionOf }) {
  const parsed = L.parseListImport(readText(file));
  if (!parsed.ok) fail(`${file}: ${parsed.error}`);
  const value = parsed.value;
  if (!value.d) fail(`${file}: the list has no "d" (its identifier).`);
  const imported = L.importIntoDraft(value, author, templates);
  let draft = imported.draft;
  // New templates, once published: their real ids replace the stand-ins in the links.
  const pending = L.templatesToPublish(draft);
  const ids = new Map();
  for (const t of pending) {
    const ev = signed.find((e) => e.tags?.some((x) => x[0] === "url-template" && x[1] === t.template.trim()));
    if (ev) ids.set(t.id, ev.id);
  }
  if (ids.size) draft = L.resolveDraftTemplates(draft, ids);
  const published = new Map(pending.filter((t) => ids.has(t.id)).map((t) => [t.template.trim(), ids.get(t.id)]));
  const header = L.listHeaderTemplate(draft, {
    d: value.d,
    author,
    // A version of another list points at it; it never puts itself forward as well.
    previous: { tags: versionOf ? [...imported.kept, ["b", versionOf, "pointer"]] : imported.kept },
    selfPointer: !versionOf && (concept || imported.selfPointer === true),
  });
  const usable = [...templates, ...signed.map((ev) => L.templateOf(ev)).filter(Boolean)];
  return {
    value,
    imported,
    header,
    published,
    unsigned: L.templatesToPublish(draft).map((t) => ({ draft: t, event: L.templateItem(t) })),
    templateProblems: L.draftTemplateProblems(draft, templates),
    templates: new Map(
      [...usable, ...draft.templates.map((t) => ({ id: t.id, pubkey: "", name: t.name, template: t.template }))].map(
        (t) => [t.id, t],
      ),
    ),
  };
}

const headerEvent = (header, author) => ({
  id: NOBODY,
  pubkey: author,
  kind: 39998,
  created_at: Math.floor(Date.now() / 1000),
  tags: header.tags,
});

/**
 * A record's values as one string per field, and the tags for a list of values. At a field the
 * list repeats (its items carry one tag per value), the first value is the field's and each other
 * one its own tag; anywhere else a list of values reads as one, joined.
 */
function valuesOf(record, n, repeats) {
  const raw = record.values ?? {};
  if (typeof raw !== "object" || Array.isArray(raw)) fail(`item ${n}: "values" must be an object of field: value.`);
  const values = {};
  const more = [];
  for (const [field, v] of Object.entries(raw)) {
    if (v == null || v === "") continue;
    if (!Array.isArray(v)) {
      values[field] = String(v);
      continue;
    }
    const each = v.filter((x) => x != null && x !== "").map(String);
    if (!each.length) continue;
    if (!repeats.has(field)) {
      values[field] = each.join(", ");
      continue;
    }
    const [first, ...rest] = [...new Set(each)];
    values[field] = first;
    for (const value of rest) more.push([field, value]);
  }
  return { values, more };
}

/**
 * The fields a list repeats: those its items already carry more than once (the location's prefixes
 * aside), with how many items do, and those the person names with --repeat.
 */
function repeatsOf(def, existing, named = []) {
  const counts = new Map();
  for (const ev of existing)
    for (const f of def.fields) {
      if (f.name === def.display.location) continue;
      if (ev.tags.filter((t) => t[0] === f.name && t[1]).length > 1) counts.set(f.name, (counts.get(f.name) ?? 0) + 1);
    }
  for (const name of named) {
    if (!def.fields.some((f) => f.name === name)) fail(`--repeat ${name}: the list doesn't declare "${name}".`);
    if (!counts.has(name)) counts.set(name, 0);
  }
  return counts;
}

/** The geohash a record's `at` puts it at, and the wider cells beside it, in the list's location field. */
function placeOf(record, def, n) {
  if (!record.at) return { values: {}, tags: [] };
  const field = def.display.location;
  if (!field) fail(`item ${n} has "at", but the list names no location field (["display", "location", "g"]).`);
  const { lat, lon } = record.at;
  if (typeof lat !== "number" || typeof lon !== "number" || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    fail(`item ${n}: "at" needs numeric "lat" and "lon".`);
  const spot = L.encodeGeohash(lat, lon, SPOT);
  return { values: { [field]: spot }, tags: WIDER.map((len) => [field, spot.slice(0, len)]) };
}

/** The newest header at a list address, among events `nak req` printed. */
function headerAt(events, coordinate) {
  const [kind, pubkey, ...rest] = coordinate.split(":");
  const d = rest.join(":");
  return events
    .filter((e) => e.kind === Number(kind) && e.pubkey === pubkey && e.tags?.some((t) => t[0] === "d" && t[1] === d))
    .sort((a, b) => b.created_at - a.created_at)[0];
}

const HOW = ["copied", "converted", "inferred"];

/**
 * A record's fit notes, as the fitter wrote them: where in the material the thing was, how each
 * value got there, what had no field to go in, and any doubt. Read for review; never published.
 */
function fitOf(record, def, n) {
  const fit = record.fit;
  if (fit == null) return { note: null, problems: [] };
  if (typeof fit !== "object" || Array.isArray(fit)) fail(`item ${n}: "fit" must be an object.`);
  const problems = [];
  const fields = {};
  for (const [field, v] of Object.entries(fit.fields ?? {})) {
    const how = typeof v === "string" ? v : v?.how;
    const note = typeof v === "object" ? (v?.note ?? null) : null;
    if (!def.fields.some((f) => f.name === field) && !(field in (record.values ?? {})))
      problems.push({
        code: "fit-unknown-field",
        field,
        message: `the fit notes name "${field}", which the list doesn't declare.`,
        blocking: false,
      });
    if (!HOW.includes(how))
      problems.push({
        code: "fit-unknown-how",
        field,
        message: `"${field}" says how "${how}"; use copied, converted or inferred.`,
        blocking: false,
      });
    fields[field] = { how, note };
  }
  const left = fit.left && typeof fit.left === "object" && !Array.isArray(fit.left) ? fit.left : {};
  const doubt = typeof fit.doubt === "string" && fit.doubt.trim() ? fit.doubt.trim() : null;
  return { note: { from: fit.from ?? null, fields, left, doubt }, problems };
}

/**
 * Each record drafted as an item, as Brainstorm's add assistant drafts one: under a version of
 * another list, the item carries the version's fields and is filed under the list it is a version of.
 */
function draftItems(file, list, author, repeat) {
  const opened = headerEvent(list.header, author);
  const governing = L.definitionOf(opened);
  return draftRecords(readJsonl(file), {
    opened,
    governing,
    headers: list.headers,
    templates: list.templates,
    repeats: new Set(repeatsOf(governing, [], repeat).keys()),
  });
}

function draftRecords(records, { opened, governing, headers, templates, repeats = new Set() }) {
  const def = governing;
  const versioned = { headerAt: (c) => headerAt(headers, c), governing: def };
  const seen = new Map();
  return records.map((record, i) => {
    const n = i + 1;
    const fit = fitOf(record, def, n);
    const place = placeOf(record, def, n);
    const given = valuesOf(record, n, repeats);
    const values = { ...given.values, ...place.values };
    const extra = Array.isArray(record.tags) ? record.tags : [];
    for (const t of extra)
      if (!Array.isArray(t) || !t.every((x) => typeof x === "string"))
        fail(`item ${n}: "tags" must be a list of string lists.`);
    const d = typeof record.d === "string" && record.d.trim() ? record.d.trim() : null;
    const draft = L.draftItem(opened, values, {
      ...versioned,
      tail: L.randomTail(),
      templates,
      also: () => [...place.tags, ...given.more, ...extra],
      address: () => d,
    });
    // Several values at a field the list repeats is the list's own way, not a slip.
    const problems = [
      ...draft.problems.filter((p) => !(p.code === "repeated" && repeats.has(p.field))),
      ...fit.problems,
    ];
    if (!d)
      problems.push({
        code: "no-stable-d",
        field: "d",
        message: 'No "d": the item gets a random one, so running this again adds it twice.',
        blocking: false,
      });
    else if (seen.has(d))
      problems.push({
        code: "duplicate-d",
        field: "d",
        message: `"d" ${d} is item ${seen.get(d)}'s too: the later replaces the earlier.`,
        blocking: true,
      });
    if (d && !seen.has(d)) seen.set(d, n);
    const blocked = problems.some((p) => p.blocking);
    return {
      n,
      d: draft.item?.tags.find((t) => t[0] === "d")?.[1] ?? d,
      values,
      item: blocked ? null : draft.item,
      filedUnder: draft.filedUnder,
      problems,
      resolved: draft.resolved,
      fit: fit.note,
      leave: typeof record.leave === "string" && record.leave.trim() ? record.leave.trim() : null,
    };
  });
}

// ── reports ────────────────────────────────────────────────────────────────

function readout(resolved) {
  if (!resolved) return "";
  const parts = [`"${resolved.title ?? "Untitled"}"`];
  if (resolved.summary) parts.push(`— ${resolved.summary.slice(0, 80)}`);
  const has = ["image", "link", "media", "location"].filter((r) => resolved[r]);
  if (has.length) parts.push(`[${has.join(", ")}]`);
  if (resolved.facts.length)
    parts.push(
      `facts: ${resolved.facts
        .map((f) => `${f.label}: ${f.value}`)
        .join("; ")
        .slice(0, 160)}`,
    );
  const links = resolved.links.filter((l) => l.href);
  if (links.length) parts.push(`links: ${links.map((l) => l.href).join(" ")}`);
  return parts.join(" ");
}

function headerReport(list) {
  const check = L.checkHeader(list.header.tags);
  const lines = [];
  const def = L.definitionOf(headerEvent(list.header, NOBODY));
  lines.push(
    `List: ${def.plural || "(no names)"} — d "${list.value.d}", ${def.fields.length} fields, ` +
      `${ROLES.filter((r) => def.display[r]).length} display roles, ${def.display.facts.length} facts, ${def.links.length} links`,
  );
  for (const p of check.problems) lines.push(`  ${p.blocking ? "BLOCKING" : "warning"} ${p.code}: ${p.message}`);
  for (const { tag, why } of list.imported.ignored) lines.push(`  dropped ${JSON.stringify(tag)}: ${why}`);
  for (const t of list.imported.templates) {
    const what =
      t.outcome === "existing"
        ? `uses the existing "${t.existing.name}" (${t.existing.id})`
        : t.outcome === "new"
          ? list.published.has(t.proposed.template.trim())
            ? `new, published as ${list.published.get(t.proposed.template.trim())}`
            : "new: publish it before the list"
          : `dropped: ${t.why}`;
    lines.push(`  template "${t.proposed.name}" ${t.proposed.template}: ${what}`);
  }
  for (const p of list.templateProblems) lines.push(`  BLOCKING template: ${p}`);
  for (const note of list.imported.notes) lines.push(`  note: ${note}`);
  const blocking = check.problems.some((p) => p.blocking) || list.templateProblems.length > 0;
  return { lines, blocking, problems: check.problems };
}

function exampleReport(list) {
  const example = list.imported.example;
  if (!Object.keys(example).length) return { lines: ["Example: none given"], problems: [] };
  const def = L.definitionOf(headerEvent(list.header, NOBODY));
  const item = L.exampleItem(def, example, NOBODY);
  const check = L.checkItemUnder(def, item.tags, list.templates);
  const lines = [`Example: ${readout(check.resolved)}`];
  for (const p of check.problems) lines.push(`  ${p.blocking ? "BLOCKING" : "warning"} ${p.code}: ${p.message}`);
  return { lines, problems: check.problems };
}

function itemsReport(items) {
  const lines = [];
  const drafted = items.filter((i) => i.item).length;
  const warned = items.filter((i) => i.item && i.problems.length).length;
  lines.push(
    `Items: ${items.length} read, ${drafted} drafted, ${items.length - drafted} blocked, ${warned} drafted with warnings`,
  );
  const byCode = new Map();
  for (const i of items) for (const p of i.problems) byCode.set(p.code, (byCode.get(p.code) ?? 0) + 1);
  if (byCode.size) lines.push(`  problems by kind: ${[...byCode].map(([c, k]) => `${c} ×${k}`).join(", ")}`);
  for (const i of items.slice(0, 5)) lines.push(`  ${i.d ?? `#${i.n}`}: ${readout(i.resolved)}`);
  for (const i of items.filter((i) => i.problems.length).slice(0, 15))
    for (const p of i.problems)
      lines.push(`  ${i.d ?? `#${i.n}`} ${p.blocking ? "BLOCKING" : "warning"} ${p.code}: ${p.message}`);
  return lines;
}

// ── preview ────────────────────────────────────────────────────────────────

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

/** What a list's preview shows above its items: its definition, its icon, and its example item read. */
function viewOfList(list) {
  const def = L.definitionOf(headerEvent(list.header, NOBODY));
  return {
    def,
    listImage: list.header.tags.find((t) => t[0] === "image")?.[1],
    example: Object.keys(list.imported.example).length
      ? L.checkItemUnder(def, L.exampleItem(def, list.imported.example, NOBODY).tags, list.templates)
      : null,
  };
}

/** The fit notes under an item's card: where it was, how each value got there, what had no field. */
function fitHtml(i) {
  const f = i.fit;
  const label = { update: "updates yours", new: "new", left: `left out: ${i.leave}` }[i.status];
  const status = label ? `<span class="chip">${esc(label)}</span>` : "";
  if (!f) return status ? `<p class="fit">${status}</p>` : "";
  const how = Object.entries(f.fields)
    .map(
      ([field, { how, note }]) =>
        `<span class="how ${how === "inferred" ? "inferred" : ""}">${esc(field)}: ${esc(how)}${note ? ` (${esc(note)})` : ""}</span>`,
    )
    .join(" ");
  const left = Object.entries(f.left);
  return `<div class="fit">${status}${f.from ? ` <span class="from">from ${esc(f.from)}</span>` : ""}
${f.doubt ? `<p class="doubt">Doubt: ${esc(f.doubt)}</p>` : ""}${how ? `<p>${how}</p>` : ""}${
    left.length
      ? `<p class="left">No field for: ${left.map(([k, v]) => `${esc(k)} = ${esc(typeof v === "string" ? v : JSON.stringify(v))}`).join("; ")}</p>`
      : ""
  }</div>`;
}

function previewHtml({ def, listImage, example }, items, { title = "items" } = {}) {
  const card = (r, problems, i) => {
    const img = r.image ?? r.listImage;
    const facts = r.facts.map(
      (f) =>
        `<dt>${esc(f.label)}</dt><dd>${f.href ? `<a href="${esc(f.href)}">${esc(f.value)}</a>` : esc(f.value)}</dd>`,
    );
    const links = [
      ...(r.link ? [`<a href="${esc(r.link.href)}">${esc(r.link.label)} · ${esc(r.link.host)}</a>`] : []),
      ...r.links
        .filter((l) => l.href)
        .map((l) => `<a href="${esc(l.href)}">${esc(l.name ?? "Link")} · ${esc(new URL(l.href).host)}</a>`),
    ];
    const extras = [
      r.media ? `<p class="meta">▶ ${esc(r.media.kind)}: ${esc(r.media.url)}</p>` : "",
      r.location ? `<p class="meta">📍 ${esc(r.location.geohash)}</p>` : "",
    ];
    const warn = problems.length
      ? `<ul class="problems">${problems.map((p) => `<li class="${p.blocking ? "blocking" : ""}">${esc(p.code)}: ${esc(p.message)}</li>`).join("")}</ul>`
      : "";
    return `<article>${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<div class="noimg"></div>`}<div>
<h2>${esc(r.title ?? `Untitled ${def.singular}`)}</h2>${r.summary ? `<p>${esc(r.summary)}</p>` : ""}
${facts.length ? `<dl>${facts.join("")}</dl>` : ""}${links.length ? `<p class="links">${links.join(" ")}</p>` : ""}${extras.join("")}${warn}${i ? fitHtml(i) : ""}</div></article>`;
  };
  const shown = items ?? [];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(def.plural)} preview</title><style>
:root{color-scheme:light dark;--bg:#f8fafc;--card:#fff;--ink:#0f172a;--soft:#64748b;--line:#e2e8f0;--warn:#b45309;--bad:#b91c1c}
@media (prefers-color-scheme:dark){:root{--bg:#0b1120;--card:#111827;--ink:#e2e8f0;--soft:#94a3b8;--line:#1f2937;--warn:#f59e0b;--bad:#f87171}}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.45 system-ui,sans-serif;padding:24px 16px}
main{max-width:860px;margin:0 auto}header{display:flex;gap:12px;align-items:center}header img{width:48px;height:48px}
h1{margin:0;font-size:22px}.sub{color:var(--soft);margin:4px 0 20px}
article{display:flex;gap:14px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:10px 0}
article img,.noimg{width:72px;height:72px;border-radius:10px;object-fit:cover;flex:none;background:var(--line)}
article>div{min-width:0}h2{margin:0;font-size:16px}p{margin:4px 0;overflow-wrap:anywhere}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:8px 0 0;font-size:13px}dt{color:var(--soft)}dd{margin:0;overflow-wrap:anywhere}
.links a{margin-right:10px;font-size:13px}.meta{font-size:13px;color:var(--soft)}
.problems{margin:8px 0 0;padding-left:18px;font-size:12px;color:var(--warn)}.problems .blocking{color:var(--bad)}
h3{margin:28px 0 4px;font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:var(--soft)}
.fit{margin-top:8px;padding-top:6px;border-top:1px dashed var(--line);font-size:12px;color:var(--soft)}.fit p{margin:3px 0}
.chip{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:0 8px}.how{margin-right:8px}
.inferred,.doubt{color:var(--warn)}.left{font-style:italic}
</style></head><body><main>
<header>${listImage ? `<img src="${esc(listImage)}" alt="">` : ""}<div><h1>${esc(def.plural)}</h1></div></header>
<p class="sub">${esc(def.description ?? "")}</p>
${example ? `<h3>Example item</h3>${card(example.resolved, example.problems)}` : ""}
${shown.length ? `<h3>${shown.length} ${esc(title)}${shown.length > 300 ? ", the first 300 shown" : ""}</h3>` : ""}
${shown
  .slice(0, 300)
  .map((i) =>
    i.resolved
      ? card(i.resolved, i.problems, i)
      : `<article><div><h2>#${i.n}${i.d ? ` ${esc(i.d)}` : ""}</h2>${i.problems.map((p) => `<p>${esc(p.message)}</p>`).join("")}${fitHtml(i)}</div></article>`,
  )
  .join("\n")}
<p class="sub">A rough preview drawn from Brainstorm's own reading of each item (title, summary, image, facts, links). Brainstorm's pages look different; what they show is the same.</p>
</main></body></html>`;
}

// ── commands ───────────────────────────────────────────────────────────────

function cmdPrompt(args) {
  process.stdout.write(L.listAuthoringPrompt(templatesFrom(args.templates), TAG_HUB));
  process.stdout.write("\n");
}

function cmdFind(args) {
  const [file, ...words] = args._.slice(1);
  if (!file) fail("find HEADERS.jsonl WORDS…");
  const want = words.map((w) => w.toLowerCase());
  const latest = new Map();
  for (const ev of readJsonl(file)) {
    if (ev.kind !== 39998 && ev.kind !== 9998) continue;
    const key = ev.kind === 39998 ? `${ev.pubkey}:${ev.tags.find((t) => t[0] === "d")?.[1] ?? ""}` : ev.id;
    if (!latest.has(key) || latest.get(key).created_at < ev.created_at) latest.set(key, ev);
  }
  const rows = [];
  for (const ev of latest.values()) {
    const def = L.definitionOf(ev);
    const text = [
      def.singular,
      def.plural,
      def.description,
      ev.tags.find((t) => t[0] === "d")?.[1],
      ...def.fields.map((f) => f.name),
    ]
      .join(" ")
      .toLowerCase();
    const score = want.filter((w) => text.includes(w)).length;
    if (want.length && !score) continue;
    rows.push({ score, ev, def, concept: L.pointsAtItself(ev) });
  }
  rows.sort(
    (a, b) => b.score - a.score || Number(b.concept) - Number(a.concept) || b.def.fields.length - a.def.fields.length,
  );
  if (!rows.length) console.log("No published list matches.");
  for (const { ev, def, concept } of rows.slice(0, 25))
    console.log(
      `${def.plural || "(unnamed)"} — ${def.fields.length} fields${concept ? ", a community concept" : ""}\n  ${def.coordinate}\n  ${(def.description ?? "").slice(0, 140)}\n  fields: ${def.fields.map((f) => f.name).join(", ")}`,
    );
}

function common(args, { needAuthor }) {
  const file = args._[1];
  if (!file) fail(`${args._[0]} LIST.json …`);
  const author =
    pubkeyOf(args.author) ??
    (needAuthor ? fail("--author <npub> is needed: the list's items name its author.") : NOBODY);
  const templates = templatesFrom(args.templates);
  const signed = args["signed-templates"] ? readJsonl(args["signed-templates"]) : [];
  const versionOf = args["version-of"] ?? null;
  if (versionOf && !/^39998:[0-9a-f]{64}:.+/.test(versionOf))
    fail("--version-of takes a list address, 39998:<hex pubkey>:<d>.");
  if (versionOf && !args.headers)
    fail("--version-of needs --headers HEADERS.jsonl, holding the list it is a version of.");
  const list = prepareList(file, { author, templates, signed, concept: !!args.concept, versionOf });
  list.headers = args.headers ? readJsonl(args.headers) : [];
  if (versionOf && !headerAt(list.headers, versionOf)) fail(`${args.headers} doesn't hold ${versionOf}.`);
  const theirs = versionOf?.split(":").slice(2).join(":");
  if (versionOf && theirs !== list.value.d)
    console.error(
      `warning: a version should reuse the d of the list it's a version of ("${theirs}"), not "${list.value.d}".`,
    );
  return { file, author, list };
}

function cmdCheck(args) {
  const { author, list } = common(args, { needAuthor: false });
  const header = headerReport(list);
  const example = exampleReport(list);
  const items = args.items ? draftItems(args.items, list, author, args.repeat) : null;
  if (args.json) {
    console.log(
      JSON.stringify(
        {
          header: {
            tags: list.header.tags,
            problems: header.problems,
            ignored: list.imported.ignored,
            templates: list.imported.templates,
          },
          example: example.problems,
          items: items?.map(({ n, d, problems, resolved }) => ({ n, d, problems, resolved })),
        },
        null,
        2,
      ),
    );
  } else {
    console.log([...header.lines, ...example.lines, ...(items ? itemsReport(items) : [])].join("\n"));
  }
  if (header.blocking || items?.some((i) => !i.item)) process.exitCode = 2;
}

function cmdBuild(args) {
  const { author, list } = common(args, { needAuthor: true });
  if (!args.out) fail("--out DIR is needed.");
  mkdirSync(args.out, { recursive: true });
  const relays = args.relay.length ? args.relay : [TAG_HUB];
  const write = (name, events) => {
    const file = path.join(args.out, name);
    writeFileSync(file, events.map((e) => JSON.stringify(e)).join("\n") + (events.length ? "\n" : ""));
    return file;
  };
  const header = headerReport(list);
  console.log(header.lines.join("\n"));
  if (header.blocking) fail("the list has blocking problems; nothing written.");

  // New URL templates go first: the header pins them by id, which only signing gives.
  if (list.unsigned.length) {
    const file = write(
      "templates.unsigned.jsonl",
      list.unsigned.map((u) => u.event),
    );
    const signedFile = path.join(args.out, "templates.signed.jsonl");
    console.log(`\n${list.unsigned.length} new URL template(s) must be published before the list. Run:\n`);
    console.log(`  nak event --prompt-sec ${relays.join(" ")} < ${file} > ${signedFile}\n`);
    console.log(`then run this again with --signed-templates ${signedFile}`);
    return;
  }

  const d = list.value.d;
  const coordinate = `39998:${author}:${d}`;
  const headerFile = write("header.unsigned.jsonl", [list.header]);
  const items = args.items ? draftItems(args.items, list, author, args.repeat) : [];
  const ready = items.filter((i) => i.item).map((i) => i.item);
  const itemsFile = args.items ? write("items.unsigned.jsonl", ready) : null;
  const html = path.join(args.out, "preview.html");
  writeFileSync(html, previewHtml(viewOfList(list), items));
  writeFileSync(
    path.join(args.out, "report.json"),
    JSON.stringify(
      {
        coordinate,
        header: { problems: header.problems, ignored: list.imported.ignored },
        items: items.map(({ n, d, problems }) => ({ n, d, problems })).filter((i) => i.problems.length),
      },
      null,
      2,
    ),
  );
  if (args.items) console.log(itemsReport(items).join("\n"));
  const app = (args.app ?? BRAINSTORM_DEFAULT).replace(/\/+$/, "");
  const naddr = naddrOf(39998, author, d, relays[0]);
  // Items of a version are filed under the list it is a version of.
  const filedUnder = args["version-of"] ?? coordinate;
  console.log(`
Written to ${args.out}: header.unsigned.jsonl${itemsFile ? `, items.unsigned.jsonl (${ready.length})` : ""}, preview.html, report.json

List address: ${coordinate}${filedUnder !== coordinate ? `\nA version of ${filedUnder}: its items are filed under that list.` : ""}
Sign and publish the header (nak asks for the key once; a bunker:// URL works with --sec instead):

  nak event --prompt-sec ${relays.join(" ")} < ${headerFile}
${itemsFile ? `\nThen the items:\n\n  nak event --prompt-sec ${relays.join(" ")} < ${itemsFile}\n` : ""}
Check what the relay holds:

  timeout 30 nak req -k 39998 -a ${author} -d ${d} ${relays[0]} < /dev/null
  timeout 60 nak req -k 39999 -t z=${filedUnder} --paginate -l 100000 ${relays[0]} < /dev/null | wc -l

On Brainstorm: ${app}/e/${naddr}
  List Management: ${app}/settings?tab=dictionary&manage=lists&list=${encodeURIComponent(coordinate)}&view=items`);
}

// ── items against a published list ─────────────────────────────────────────

/**
 * The list items are fitted to: a published header (`nak req` output, one event or many), or a
 * list file with --author. Any other headers in the file, or in --headers, are where a version's
 * own list is looked up.
 */
function openHeader(args) {
  const file = args._[1];
  if (!file) fail(`${args._[0]} HEADER …`);
  const text = readText(file);
  let whole = null;
  try {
    whole = JSON.parse(text);
  } catch {
    // JSON Lines, read below.
  }
  if (whole && !Array.isArray(whole) && whole.kind == null && "tags" in whole) {
    // A list file: the header it would publish, by --author.
    const { list, author } = common({ ...args, _: [args._[0], file] }, { needAuthor: true });
    return {
      opened: headerEvent(list.header, author),
      headers: list.headers,
      templates: list.templates,
    };
  }
  const events = Array.isArray(whole) ? whole : whole ? [whole] : readJsonl(file);
  const headers = [...events, ...(args.headers ? readJsonl(args.headers) : [])].filter((e) => e.kind === 39998);
  const addressOf = (e) => `39998:${e.pubkey}:${e.tags.find((t) => t[0] === "d")?.[1] ?? ""}`;
  const inFile = [...new Set(events.filter((e) => e.kind === 39998).map(addressOf))];
  const want = args.list ?? (inFile.length === 1 ? inFile[0] : null);
  if (!want)
    fail(
      inFile.length
        ? `${file} holds ${inFile.length} lists; say which with --list:\n  ${inFile.join("\n  ")}`
        : `${file} holds no list header (kind 39998).`,
    );
  const opened = headerAt(headers, want);
  if (!opened) fail(`no header for ${want} in ${file}${args.headers ? ` or ${args.headers}` : ""}.`);
  return {
    opened,
    headers,
    templates: new Map(templatesFrom(args.templates).map((t) => [t.id, t])),
  };
}

/** Items already filed under the list, newest per author and d, from `nak req` output. */
function existingItems(file, filedUnder) {
  if (!file) return [];
  const latest = new Map();
  for (const ev of readJsonl(file)) {
    if (ev.kind !== 39999 || !ev.tags?.some((t) => t[0] === "z" && t[1] === filedUnder)) continue;
    const key = `${ev.pubkey}:${ev.tags.find((t) => t[0] === "d")?.[1] ?? ""}`;
    if (!latest.has(key) || latest.get(key).created_at < ev.created_at) latest.set(key, ev);
  }
  return [...latest.values()];
}

const dOf = (ev) => ev.tags.find((t) => t[0] === "d")?.[1] ?? "";
const short = (pubkey) => `${pubkey.slice(0, 8)}…`;
const npubOf = (pubkey) => bech32Encode("npub", bytesOf(pubkey));

const TYPE_RULE = {
  text: "text",
  url: "an http(s) URL",
  tel: "a phone number",
  email: "one email address",
  address: "the kind:pubkey:d address of another event",
  event: "an event id or nevent",
  geohash: 'a geohash: give the record "at": {lat, lon} and the helper writes it',
};

const ROLE_RULE = {
  image: "an http(s) URL of an image",
  link: "an http(s) URL",
  media: "a URL ending in an audio or video extension",
  location: 'a place: give "at": {lat, lon}',
};

function cmdBrief(args) {
  const { opened, headers } = openHeader(args);
  const def = L.definitionOf(opened);
  const brief = L.listBrief(opened, { headerAt: (c) => headerAt(headers, c), governing: def });
  if (!brief) fail(`${def.coordinate} is a version of a list that isn't in the file; add it with --headers.`);
  const signer = pubkeyOf(args.signer);
  const existing = existingItems(args.existing, brief.list);
  const mine = signer ? existing.filter((e) => e.pubkey === signer) : [];
  const roles = (field) => [
    ...ROLES.filter((r) => def.display[r] === field),
    ...def.display.facts.filter((f) => f.field === field).map((f) => `fact "${f.label}"`),
  ];
  const fields = brief.fields.map((f) => ({
    name: f.name,
    label: f.description,
    requirement: f.requirement,
    type: f.type,
    roles: roles(f.name),
    rule:
      ROLES.filter((r) => def.display[r] === f.name && ROLE_RULE[r]).map((r) => ROLE_RULE[r])[0] ??
      TYPE_RULE[f.type] ??
      TYPE_RULE.text,
  }));
  const titleOf = (ev) => L.checkItemUnder(def, ev.tags, new Map()).resolved?.title ?? "";
  const repeats = repeatsOf(def, existing, args.repeat);
  const out = {
    list: brief.list,
    opened: def.coordinate,
    singular: brief.singular,
    plural: brief.plural,
    description: brief.description,
    sameBy: brief.sameBy,
    fields,
    links: def.links.map((l) => ({ template: l.templateId, fills: l.bindings })),
    repeats: [...repeats].map(([field, items]) => ({ field, items })),
    existing: {
      total: existing.length,
      yours: mine.length,
      others: existing.length - mine.length,
      sample: existing
        .slice(0, 40)
        .map((e) => ({ d: dOf(e), title: titleOf(e), by: e.pubkey === signer ? "you" : short(e.pubkey) })),
    },
  };
  if (args.json) return console.log(JSON.stringify(out, null, 2));
  const lines = [
    `List: ${out.plural} — items carry ["z", "${out.list}"]`,
    ...(out.opened !== out.list ? [`  read through ${out.opened}, a version of it: its fields govern`] : []),
    `One item = one ${out.singular}.${out.description ? ` ${out.description}` : ""}`,
    `Same thing when: "${out.sameBy}" matches (Brainstorm's rule for "already listed").`,
    "",
    "Fields (only these; an item with any other field is blocked). Text: dates ISO 8601, numbers bare",
    "with the unit the label names, yes/no; a list of values joined into one, except at a field",
    "the list repeats (below), where an array becomes one tag per value.",
    ...fields.map(
      (f) =>
        `  ${f.name}${f.label ? ` — ${f.label}` : ""}\n    ${f.requirement}${f.roles.length ? `; shown as ${f.roles.join(", ")}` : ""}; ${f.rule}`,
    ),
    ...(out.links.length
      ? [
          "",
          "Links built from fields:",
          ...out.links.map((l) => `  template ${l.template}: ${l.fills.map(([p, f]) => `{${p}} ← ${f}`).join(", ")}`),
        ]
      : []),
    "",
    out.repeats.length
      ? `Repeats (one tag per value; give an array): ${out.repeats.map((r) => (r.items ? `${r.field}, on ${r.items} of ${existing.length} items` : `${r.field} (--repeat)`)).join("; ")}. Brainstorm shows the first value only.`
      : args.existing
        ? "Repeats: no field; no item on the list carries one twice. If the list means one to, name it with --repeat."
        : "Repeats: not looked at (give --existing, or name a field with --repeat).",
    "",
    args.existing
      ? `Already on the list: ${out.existing.total} items${signer ? ` (${out.existing.yours} yours, ${out.existing.others} others')` : ""}.` +
        (out.existing.sample.length
          ? ` Their d look like: ${out.existing.sample
              .slice(0, 3)
              .map((e) => e.d)
              .join(", ")}`
          : "")
      : "Already on the list: not looked at (give --existing, from nak req).",
    ...out.existing.sample.map((e) => `  ${e.d} — ${e.title} (${e.by})`),
  ];
  console.log(lines.join("\n"));
}

/** Doubtful first: blocked, then what the fitter doubted or guessed at a required field, then guesses, then the rest. */
function reviewRank(i, def) {
  if (i.leave) return 4;
  if (!i.item) return 0;
  const inferred = Object.entries(i.fit?.fields ?? {})
    .filter(([, v]) => v.how === "inferred")
    .map(([f]) => f);
  const key = new Set([
    ...def.fields.filter((f) => f.requirement === "required").map((f) => f.name),
    def.display.title,
  ]);
  if (i.fit?.doubt || i.problems.some((p) => p.code === "maybe-duplicate") || inferred.some((f) => key.has(f)))
    return 1;
  if (inferred.length || i.problems.length) return 2;
  return 3;
}

function cmdFit(args) {
  const file = args._[2];
  if (!file) fail("fit HEADER ITEMS.jsonl …");
  const { opened, headers, templates } = openHeader(args);
  const def = L.definitionOf(opened);
  const brief = L.listBrief(opened, { headerAt: (c) => headerAt(headers, c), governing: def });
  if (!brief) fail(`${def.coordinate} is a version of a list that isn't in the file; add it with --headers.`);
  const signer = pubkeyOf(args.signer);
  const existing = existingItems(args.existing, brief.list);
  const repeats = repeatsOf(def, existing, args.repeat);
  const items = draftRecords(readJsonl(file), {
    opened,
    governing: def,
    headers,
    templates,
    repeats: new Set(repeats.keys()),
  });

  for (const i of items) {
    if (i.leave) i.status = "left";
    if (!i.d || i.leave) continue;
    const yours = signer && existing.find((e) => e.pubkey === signer && dOf(e) === i.d);
    i.status = yours ? "update" : "new";
    // Publishing at the same d replaces the item: what it had and this one lacks is gone.
    if (yours) {
      const dropped = def.fields
        .map((f) => f.name)
        .filter((name) => yours.tags.some((t) => t[0] === name && t[1]) && !i.values[name]);
      // At a field the list repeats, a value the old item had and this one lacks is gone too.
      const partly = [];
      for (const name of repeats.keys()) {
        if (!i.values[name] || !i.item) continue;
        const now = new Set(i.item.tags.filter((t) => t[0] === name).map((t) => t[1]));
        const lost = [...new Set(yours.tags.filter((t) => t[0] === name && t[1] && !now.has(t[1])).map((t) => t[1]))];
        if (lost.length) partly.push([name, `${name} ${lost.map((v) => `"${v}"`).join(", ")}`]);
      }
      if (dropped.length || partly.length)
        i.problems.push({
          code: "drops-values",
          field: dropped[0] ?? partly[0][0],
          message: `replaces your item ${i.d}, which has ${[...dropped, ...partly.map(([, said]) => said)].join(", ")}: carry those over unless they're wrong now.`,
          blocking: false,
        });
    }
    // Another key's item at the same d is the same thing for certain; one by the same name may not be.
    for (const e of existing.filter((e) => e.pubkey !== signer && dOf(e) === i.d))
      i.problems.push({
        code: "same-d-by-others",
        field: "d",
        message: `${npubOf(e.pubkey)} already lists it at this d: leave yours out, unless the person wants their own.`,
        blocking: false,
      });
    const settled = i.problems.some((p) => p.code === "same-d-by-others");
    for (const e of L.alreadyListed(brief, i.values, existing)) {
      if (dOf(e) === i.d || (settled && e.pubkey !== signer)) continue;
      const differs = def.fields
        .map((f) => f.name)
        .filter((name) => name !== brief.sameBy && i.values[name])
        .map((name) => [name, e.tags.find((t) => t[0] === name)?.[1]])
        .filter(([name, theirs]) => theirs && theirs.trim().toLowerCase() !== i.values[name].trim().toLowerCase())
        .slice(0, 3)
        .map(([name, theirs]) => `${name} "${theirs}"`);
      const theirs = differs.length ? `; theirs differs in ${differs.join(", ")}` : "; every field both carry agrees";
      i.problems.push(
        e.pubkey === signer
          ? {
              code: "maybe-duplicate",
              field: brief.sameBy,
              message: `reads like your item ${dOf(e)}${theirs}: give it that d to update it, or keep it apart if it's another thing.`,
              blocking: false,
            }
          : {
              code: "listed-by-others",
              field: brief.sameBy,
              message: `${npubOf(e.pubkey)} lists one by this ${brief.sameBy} as ${dOf(e)}${theirs}. The same thing: leave yours out. Another (a branch, an edition): keep it.`,
              blocking: false,
            },
      );
    }
  }
  items.sort((a, b) => reviewRank(a, def) - reviewRank(b, def) || a.n - b.n);

  const kept = items.filter((i) => !i.leave);
  const ready = kept.filter((i) => i.item);
  const toReview = kept.filter((i) => reviewRank(i, def) < 2);
  // What the material had that the header has no field for, and what it has a field for but the fitter left out.
  const left = new Map();
  const unused = new Map();
  for (const i of kept)
    for (const k of Object.keys(i.fit?.left ?? {})) {
      const tally = def.fields.some((f) => f.name === k) ? unused : left;
      tally.set(k, (tally.get(k) ?? 0) + 1);
    }
  const report = {
    list: brief.list,
    read: items.length,
    ready: ready.length,
    new: ready.filter((i) => i.status === "new").length,
    updates: ready.filter((i) => i.status === "update").length,
    listedByOthers: ready.filter((i) =>
      i.problems.some((p) => p.code === "same-d-by-others" || p.code === "listed-by-others"),
    ).length,
    blocked: kept.length - ready.length,
    leftOut: items.length - kept.length,
    review: toReview.length,
    noField: Object.fromEntries(left),
    fieldUnused: Object.fromEntries(unused),
    repeats: [...repeats.keys()],
    items: items.map(({ n, d, status, problems, fit, resolved, leave }) => ({
      n,
      d,
      status,
      leave,
      problems,
      fit,
      title: resolved?.title ?? null,
    })),
  };
  if (args.json) console.log(JSON.stringify(report, null, 2));
  else {
    const lines = [
      `List: ${def.plural} — items filed under ${brief.list}`,
      ...(repeats.size ? [`Repeats, one tag per value: ${[...repeats.keys()].join(", ")}`] : []),
      `Items: ${report.read} read, ${report.ready} ready (${report.new} new, ${report.updates} updating yours; ${report.listedByOthers} of them listed by others too), ${report.blocked} blocked, ${report.leftOut} left out; ${report.review} to review`,
    ];
    if (left.size)
      lines.push(
        `  no field for: ${[...left].map(([k, c]) => `${k} ×${c}`).join(", ")}. If these matter, the list needs a field: a version of its header (dlist-builder), never a field the header lacks.`,
      );
    if (unused.size)
      lines.push(
        `  left out though the list has a field: ${[...unused].map(([k, c]) => `${k} ×${c}`).join(", ")}. Put them in "values", or say why not.`,
      );
    for (const i of toReview.slice(0, 30)) {
      const inferred = Object.entries(i.fit?.fields ?? {}).filter(([, v]) => v.how === "inferred");
      lines.push(
        `  #${i.n} ${i.d ?? "(no d)"} — ${i.resolved?.title ?? "untitled"}${i.status === "update" && i.item ? ", updates yours" : ""}${i.fit?.from ? ` (from ${i.fit.from})` : ""}`,
      );
      if (i.fit?.doubt) lines.push(`    doubt: ${i.fit.doubt}`);
      if (inferred.length)
        lines.push(`    inferred: ${inferred.map(([f, v]) => `${f}${v.note ? ` (${v.note})` : ""}`).join(", ")}`);
      for (const p of i.problems) lines.push(`    ${p.blocking ? "BLOCKING" : "warning"} ${p.code}: ${p.message}`);
    }
    if (toReview.length > 30) lines.push(`  …and ${toReview.length - 30} more to review in the preview`);
    console.log(lines.join("\n"));
  }
  if (report.blocked) process.exitCode = 2;
  if (!args.out) return;

  mkdirSync(args.out, { recursive: true });
  const relays = args.relay.length ? args.relay : [TAG_HUB];
  const itemsFile = path.join(args.out, "items.unsigned.jsonl");
  writeFileSync(itemsFile, ready.map((i) => JSON.stringify(i.item)).join("\n") + (ready.length ? "\n" : ""));
  writeFileSync(
    path.join(args.out, "preview.html"),
    previewHtml({ def, listImage: def.display.listImage, example: null }, items, {
      title: "items, the ones to review first",
    }),
  );
  writeFileSync(path.join(args.out, "report.json"), JSON.stringify(report, null, 2));
  (args.json ? console.error : console.log)(`
Written to ${args.out}: items.unsigned.jsonl (${ready.length}), preview.html, report.json

Sign and publish the items (nak asks for the key once; a bunker:// URL works with --sec instead):

  nak event --prompt-sec ${relays.join(" ")} < ${itemsFile}

Count what the relay holds${signer ? " of yours" : ""} (before publishing, and after):

  timeout 60 nak req -k 39999${signer ? ` -a ${signer}` : ""} -t z=${brief.list} --paginate -l 100000 ${relays[0]} < /dev/null | wc -l`);
}

const args = parseArgs(process.argv.slice(2));
const commands = { prompt: cmdPrompt, find: cmdFind, check: cmdCheck, build: cmdBuild, brief: cmdBrief, fit: cmdFit };
const run = commands[args._[0]];
if (!run) {
  const source = readFileSync(new URL(import.meta.url), "utf8").split("\n");
  console.error(
    source
      .slice(2, source.indexOf(" */"))
      .join("\n")
      .replace(/^ \*\/?/gm, ""),
  );
  process.exit(args._[0] ? 1 : 0);
}
run(args);
