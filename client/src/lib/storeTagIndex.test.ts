import { describe, expect, it } from "vitest";
import { EventStore } from "applesauce-core";
import type { Filter } from "applesauce-core/helpers/filter";
import { matchFilters } from "applesauce-core/helpers/filter";
import type { NostrEvent } from "nostr-tools";
import { keepTagIndex } from "./storeTagIndex";

/** A repeatable random: a failure names its seed. */
function randomOf(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const upTo = (n: number) => Math.floor(next() * n);
  return { upTo, of: <T>(list: T[]) => list[upTo(list.length)] };
}

const hex = (n: number) => n.toString(16).padStart(64, "0");
const store = () => {
  const made = new EventStore();
  // Never set to undefined: that warns, and nothing here is signed.
  made.verifyEvent = () => true;
  return made;
};
const indexed = () => {
  const made = store();
  keepTagIndex(made.memory);
  return made;
};
const LETTERS = ["e", "p", "a", "d", "z", "t"];
const idsOf = (events: NostrEvent[]) => events.map((e) => e.id).sort();

describe("the store's tag index", () => {
  it.each([1, 2, 3, 4, 5, 6])("answers as the store without it does, whatever comes and goes (seed %i)", (seed) => {
    const random = randomOf(seed);
    const [kept, plain] = [indexed(), store()];
    const held: NostrEvent[] = [];
    let made = 0;
    const event = (): NostrEvent => {
      const kind = random.of([0, 1, 1, 1, 3, 7, 1111, 39999, 39999]);
      const tags = Array.from({ length: kind === 3 ? 150 + random.upTo(50) : random.upTo(6) }, () => [
        random.of(LETTERS),
        String(random.upTo(kind === 3 ? 400 : 30)),
      ]);
      // A tag the index leaves out, one without a value, one said twice.
      tags.push(["client", "x"], ["e"], ...(tags[0] ? [[...tags[0]]] : []));
      if (kind === 39999) tags.unshift(["d", String(random.upTo(4))]);
      const id = hex(++made);
      return { id, kind, pubkey: hex(random.upTo(6)), created_at: 1000 + random.upTo(500), tags, content: "", sig: "" };
    };
    const filter = (): Filter => {
      const values = () => Array.from({ length: 1 + random.upTo(4) }, () => String(random.upTo(40)));
      return {
        [`#${random.of(LETTERS)}`]: values(),
        ...(random.upTo(4) ? {} : { [`#${random.of(LETTERS)}`]: values() }),
        ...(random.upTo(5) ? {} : { [`&${random.of(LETTERS)}`]: [String(random.upTo(30))] }),
        ...(random.upTo(2) ? {} : { kinds: [random.of([1, 3, 7, 39999]), 1111] }),
        ...(random.upTo(3) ? {} : { authors: [hex(random.upTo(6))] }),
        ...(random.upTo(6) ? {} : { ids: Array.from({ length: 200 }, () => hex(1 + random.upTo(made + 1))) }),
        ...(random.upTo(8) ? {} : { limit: 5, "#x": [] }),
        ...(random.upTo(6) ? {} : { since: 1000 + random.upTo(300) }),
        ...(random.upTo(6) ? {} : { until: 1200 + random.upTo(300) }),
      } as Filter;
    };
    // Each store is given an object of its own, as two relays would send it.
    const both = (run: (s: EventStore, own: (e: NostrEvent) => NostrEvent) => unknown) => {
      run(kept, (e) => ({ ...e }));
      run(plain, (e) => ({ ...e }));
    };
    for (let step = 0; step < 1500; step++) {
      const what = random.upTo(20);
      if (what < 11) {
        const e = event();
        held.push(e);
        both((s, own) => s.add(own(e)));
      } else if (what < 12 && held.length) {
        // The same event again, from another relay.
        const e = random.of(held);
        both((s, own) => s.add(own(e)));
      } else if (what < 14 && held.length) {
        const { id } = random.of(held);
        both((s) => s.remove(id));
      } else if (what === 14 && held.length) {
        // As lib/storePruning takes them: from the memory, past the store.
        const { id } = random.of(held);
        both((s) => s.memory.hasEvent(id) && s.memory.remove(s.memory.getEvent(id)!));
      } else if (what === 15 && held.length) {
        const e = random.of(held);
        const deletion = { ...event(), kind: 5, pubkey: e.pubkey, created_at: 1400, tags: [["e", e.id]] };
        both((s, own) => s.add(own(deletion)));
      } else if (what === 16 && !random.upTo(10)) {
        const f = filter();
        both((s) => s.removeByFilters(f));
      } else {
        const f = filter();
        const found = kept.getByFilters(f);
        expect(idsOf(found)).toEqual(idsOf(plain.getByFilters(f)));
        expect(found.every((e) => kept.getEvent(e.id) === e)).toBe(true);
      }
    }
    expect(kept.memory.size).toBe(plain.memory.size);
    for (let i = 0; i < 200; i++) {
      // Without a time window: the library's own walk of one drops an event on its edge, index or not.
      const { since: _s, until: _u, ...f } = filter();
      const all = kept.getByFilters({});
      expect(idsOf(kept.getByFilters(f))).toEqual(idsOf(all.filter((e) => matchFilters([f], e))));
    }
  });

  it("lets go of an event with everything filed under it", () => {
    const s = indexed();
    const note = (n: number, tags: string[][]): NostrEvent => ({ id: hex(n), kind: 1, pubkey: hex(9), created_at: n, tags, content: "", sig: "" }); // prettier-ignore
    s.add(note(1, [["e", "x"]]));
    s.add(note(2, [["e", "x"]]));
    s.add(
      note(
        3,
        Array.from({ length: 300 }, (_, i) => ["e", i ? String(i) : "x"]),
      ),
    );
    expect(s.getByFilters({ "#e": ["x"] })).toHaveLength(3);
    // A copy of it, not the held object.
    s.memory.remove(note(3, []));
    s.memory.remove(note(1, []));
    expect(idsOf(s.getByFilters({ "#e": ["x"] }))).toEqual([hex(2)]);
    s.memory.prune();
    expect(s.getByFilters({ "#e": ["x"] })).toEqual([]);
    s.add(note(4, [["e", "x"]]));
    s.memory.reset();
    expect(s.getByFilters({ "#e": ["x"] })).toEqual([]);
  });
});
