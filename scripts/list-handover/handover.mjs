#!/usr/bin/env node
/**
 * Moves the Observer's six lists to accounts of their own. It reads the published lists and writes them again as
 * unsigned events for those accounts; whoever holds the keys signs them. It never signs, publishes or asks for a key.
 *
 *   node scripts/list-handover/handover.mjs build   read the lists, write the files, print the commands to sign them
 *   node scripts/list-handover/handover.mjs check   compare what the relay holds with the files
 *
 *   [--accounts <path>]  each list's npub (default scripts/list-handover/accounts.json)
 *   [--out <dir>]        where the files go (default scripts/list-handover/out)
 *   [--relay <url>]      the tag hub (default wss://dcosl.brainstorm.world)
 *
 * Node 22 or newer (global WebSocket). The steps around it: docs/dictionary/list-handover.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { accountsFrom, differences, rebuild } from "./rebuild.mjs";

/** The account the lists were published from, and the lists, those others point to first. */
const FROM = "dabe380b225adf262f3e2cf96460d4879b15fafd2f4325939600fc5c3b50a122";
const LISTS = ["sports-leagues", "sports-teams", "news-outlets", "news-feeds", "podcasts", "journalists"];
const PAGE = 500;
const TIMEOUT_MS = 20_000;

const HERE = dirname(fileURLToPath(import.meta.url));
const [command, ...argv] = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const RELAY = opt("relay", "wss://dcosl.brainstorm.world");
const ACCOUNTS = resolve(opt("accounts", join(HERE, "accounts.json")));
const OUT = resolve(opt("out", join(HERE, "out")));
const fileOf = (list, part) => join(OUT, list, `${part}.unsigned.jsonl`);

/** One page of a filter. Rejects unless the relay says that was all of it: a cut-off read would hand over half a list. */
function readPage(filter) {
  return new Promise((done, fail) => {
    const events = [];
    const socket = new WebSocket(RELAY);
    const end = (settle, value) => {
      clearTimeout(timer);
      socket.close();
      settle(value);
    };
    const timer = setTimeout(() => end(fail, new Error(`${RELAY} didn't finish answering`)), TIMEOUT_MS);
    socket.onopen = () => socket.send(JSON.stringify(["REQ", "lists", filter]));
    socket.onerror = () => end(fail, new Error(`${RELAY} can't be reached`));
    socket.onclose = () => end(fail, new Error(`${RELAY} hung up`));
    socket.onmessage = ({ data }) => {
      const [type, , body] = JSON.parse(data);
      if (type === "EVENT") events.push(body);
      if (type === "EOSE") end(done, events);
      if (type === "CLOSED") end(fail, new Error(`${RELAY} refused: ${body}`));
    };
  });
}

/** Everything a filter matches. Pages overlap by a second, since a bulk publish puts many events in the same one. */
async function readAll(filter) {
  const all = new Map();
  for (let until; ;) {
    const page = await readPage({ ...filter, limit: PAGE, ...(until ? { until } : {}) });
    const fresh = page.filter((ev) => !all.has(ev.id));
    if (!fresh.length) return [...all.values()];
    for (const ev of fresh) all.set(ev.id, ev);
    until = Math.min(...page.map((ev) => ev.created_at));
  }
}

const readList = async (pubkey, list) => [
  ...(await readAll({ kinds: [39998], authors: [pubkey], "#d": [list] })),
  ...(await readAll({ kinds: [39999], authors: [pubkey], "#z": [`39998:${pubkey}:${list}`] })),
];
const readDeletions = (pubkey) => readAll({ kinds: [5], authors: [pubkey] });

async function build() {
  const accounts = accountsFrom(JSON.parse(readFileSync(ACCOUNTS, "utf8")), LISTS, FROM);
  const events = await readDeletions(FROM);
  for (const list of LISTS) events.push(...(await readList(FROM, list)));
  const rebuilt = rebuild(events, { from: FROM, accounts });

  let total = 0;
  for (const [list, { header, items }] of Object.entries(rebuilt)) {
    mkdirSync(join(OUT, list), { recursive: true });
    writeFileSync(fileOf(list, "header"), JSON.stringify(header) + "\n");
    writeFileSync(fileOf(list, "items"), items.map((item) => JSON.stringify(item) + "\n").join(""));
    total += items.length;
    console.log(`\n${list}: ${items.length} items. Signed by that list's own account:`);
    for (const part of ["header", "items"])
      console.log(`  nak event --prompt-sec ${RELAY} < "${relative(process.cwd(), fileOf(list, part))}"`);
  }
  console.log(`\n${total} items in ${LISTS.length} lists. Nothing is signed or published yet.`);
}

async function check() {
  let wrong = 0;
  for (const list of LISTS) {
    const [header, ...items] = ["header", "items"].flatMap((part) =>
      readFileSync(fileOf(list, part), "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line)),
    );
    const events = [...(await readList(header.pubkey, list)), ...(await readDeletions(header.pubkey))];
    const found = differences({ header, items }, events);
    wrong += found.length;
    console.log(`${list}: ${found.length ? `${found.length} to fix` : `all ${items.length} items there`}`);
    for (const line of found.slice(0, 10)) console.log(`  ${line}`);
    if (found.length > 10) console.log(`  and ${found.length - 10} more`);
  }
  if (wrong) process.exitCode = 2;
}

const run = { build, check }[command];
if (!run) {
  console.error("Usage: node scripts/list-handover/handover.mjs build | check");
  process.exit(1);
}
run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
