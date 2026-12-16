/**
 * Moving Dictionary lists from the account that published them to accounts of their own: the pure half of
 * handover.mjs, kept apart so it can be tested (`npm test`). Nothing here signs, publishes or sees a secret key.
 */
import { nip19 } from "nostr-tools";

const HEADER = 39998;
const ITEM = 39999;
const DELETION = 5;

const valueOf = (ev, name) => ev.tags.find((t) => t[0] === name)?.[1];
const addressOf = (ev) => `${ev.kind}:${ev.pubkey}:${valueOf(ev, "d") ?? ""}`;
const isListEvent = (ev) => ev.kind === HEADER || ev.kind === ITEM;
const beats = (a, b) => a.created_at > b.created_at || (a.created_at === b.created_at && a.id < b.id);

/** The newest version at each address (NIP-01), less those their own author has withdrawn since (NIP-09). */
export function live(events) {
  const newest = new Map();
  for (const ev of events.filter(isListEvent)) {
    const held = newest.get(addressOf(ev));
    if (!held || beats(ev, held)) newest.set(addressOf(ev), ev);
  }
  const deletions = events.filter((ev) => ev.kind === DELETION);
  const withdrawn = (ev) =>
    deletions.some(
      (del) =>
        del.pubkey === ev.pubkey &&
        del.tags.some(
          ([name, value]) =>
            (name === "e" && value === ev.id) ||
            (name === "a" && value === addressOf(ev) && del.created_at >= ev.created_at),
        ),
    );
  return [...newest.values()].filter((ev) => !withdrawn(ev));
}

/** The accounts file, checked: an npub for each list, as hex. Never repeats a value it refuses. */
export function accountsFrom(file, lists, leaving) {
  const unknown = Object.keys(file).filter((name) => !lists.includes(name));
  if (unknown.length) throw new Error(`Not one of the lists being moved: ${unknown.join(", ")}`);
  return Object.fromEntries(
    lists.map((list) => {
      const given = String(file[list] ?? "").trim();
      if (!given) throw new Error(`No account yet for ${list}`);
      if (/^(nsec|ncryptsec)1/i.test(given))
        throw new Error(`${list} has a secret key in it. Take it out, and treat that key as exposed`);
      const pubkey = publicKeyOf(given);
      if (!pubkey) throw new Error(`${list} needs its account's npub`);
      if (pubkey === leaving) throw new Error(`${list} names the account the lists are leaving`);
      return [list, pubkey];
    }),
  );
}

function publicKeyOf(npub) {
  try {
    const { type, data } = nip19.decode(npub);
    return type === "npub" ? data : null;
  } catch {
    return null;
  }
}

/**
 * Each list's header and items as unsigned events of the account it moves to. Every address of the old account's in
 * them follows its list, so a team still points to its league. Throws rather than hand over part of a list, or a
 * link to something that isn't moving.
 */
export function rebuild(events, { from, accounts }) {
  const published = live(events.filter((ev) => ev.pubkey === from));
  const lists = Object.keys(accounts);
  const movedTo = new Map();
  const held = lists.map((list) => {
    const address = `${HEADER}:${from}:${list}`;
    const header = published.find((ev) => addressOf(ev) === address);
    const items = published.filter((ev) => ev.kind === ITEM && valueOf(ev, "z") === address);
    if (!header) throw new Error(`${list}: the list itself wasn't found`);
    if (!items.length) throw new Error(`${list}: no items were found`);
    for (const ev of [header, ...items]) movedTo.set(addressOf(ev), accounts[list]);
    return { list, header, items };
  });

  const moved = (ev, list) => ({
    kind: ev.kind,
    pubkey: accounts[list],
    content: ev.content,
    // The client tag names the app that signed the old event, not the one that will sign this.
    tags: ev.tags.filter((t) => t[0] !== "client").map((tag) => tag.map((value) => follow(value, ev, list))),
  });
  const follow = (value, ev, list) => {
    const to = movedTo.get(value);
    if (to) return value.replace(from, to);
    if (value.includes(from)) throw new Error(`${list}: ${valueOf(ev, "d")} points to ${value}, which isn't moving`);
    return value;
  };
  return Object.fromEntries(
    held.map(({ list, header, items }) => [
      list,
      { header: moved(header, list), items: items.map((ev) => moved(ev, list)) },
    ]),
  );
}

/** What the relays lack of a list as it was handed over, in words. Empty when it is all there. */
export function differences({ header, items }, events) {
  const published = new Map(live(events).map((ev) => [addressOf(ev), ev]));
  const said = (ev) => JSON.stringify([ev.content, ev.tags.filter((t) => t[0] !== "client")]);
  return [header, ...items].flatMap((want) => {
    const name = want.kind === HEADER ? "the list itself" : valueOf(want, "d");
    const got = published.get(addressOf(want));
    if (!got) return [`missing: ${name}`];
    return said(got) === said(want) ? [] : [`differs: ${name}`];
  });
}
