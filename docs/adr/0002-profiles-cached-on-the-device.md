# Profiles are cached on the device, and the copy is advisory

Every reload asked the relay for the same names and avatars again: the event
store is memory-only, so a page of results re-fetched sixty-odd kind-0 events
that the previous visit had already seen. On a mobile connection that is a
second or more of nameless rows for people the device knew perfectly well.

Kind-0 events are now kept in IndexedDB (`lib/eventCache.ts`) and asked before
the relay. The copy is **advisory, never authoritative**: a profile is
replaceable, so a newer `created_at` always wins, and everything the app learns
about a profile — a search result, a loader, the User editing their own — is
written back through the store's `insert$`.

**Amended.** This first said "Nothing else may be persisted: only kind 0." The
rule it was reaching for is not about kind 0; it is about what browser storage
may hold. Restated:

> Only PUBLIC replaceable events that something waits on may be persisted.
> Never per-account data encrypted to self.

Kinds 3, 10002 and 10040 meet that bar and are kept too — they are public, they
are one row per author, and the app blocks on them before it can route anything
(docs/adr/0003). Kind 30078 does not and never will: it is encrypted to self and
scoped by an `authors` filter alone, so persisting it would carry one account's
ciphertext across a switch into shared storage. That was always the real
constraint; "only kind 0" was a proxy for it that stopped being true the moment
a second kind earned its place.

The module is `lib/eventCache.ts` rather than `lib/profileCache.ts` because it
no longer holds only profiles. One database, one writer, one eviction policy —
two ages, applied per kind.

**Amended (2026-12-24).** That is `lib/eventCache` and what writes through it
(`lib/openedCache`). Two databases stand beside it, each with one writer and bounds
of its own: `brainstorm-lists` (`lib/listCache`: twelve lists, the oldest kept goes
first) and `brainstorm-tags` (`lib/keptCatalogue`: the tag catalogue, a week at
most). Signing out wipes all three.

Two ages, not one, for PROFILES. A copy under an hour old answers alone. An
older one is still shown at once, and the relay is asked as well, so the reader
sees a name immediately and the right one replaces it when it lands.

**Amended (2026-09-24).** This first added a third age: past a week a held copy
was not shown at all. That put a spinner in front of every person not seen in a
week, and bought nothing — the older copy is never an answer on its own, the
relay is asked after it regardless, and whatever it returns replaces the copy
on screen. A held profile is now shown however old it is; the 2,000-row cap is
what bounds how long it stays.

Routing kinds first got one age instead of two: a stale relay list was judged
not worth routing by, so it expired after thirty minutes. **Amended
(2026-09-24):** it is — an old relay list is almost always closer to right than
the default set an expired one fell back to. Routing now works like profiles:
a copy under thirty minutes old answers alone, an older one answers while the
relays are asked after it, and nothing expires. The store is capped at 2,000
rows, evicting least-recently-learned; that cap is the only lifetime.

**Amended (2026-12-24).** One time per row did two jobs, and did both badly. A
row was dated when it was written and never again, so a profile unchanged for
more than an hour was asked for in every session for good, and a friend seen
daily was the first evicted. They are told apart now:

- **Age** starts again when a RELAY sends the very copy held
  (`relayConfirmed$`), and at no other time: not for a copy read off the device,
  nor for a relay still on an older version.
- **Last use** is written behind a read, at most hourly per row, and is what
  eviction goes by.
- **A quota per kind** (`QUOTA`) replaces the one cap: 2,000 profiles, 1,000
  relay lists, 200 follow lists (they run to 200 KB), 300 each of the rest. A
  crowd of strangers' relay lists no longer costs anyone their friends' names.

**Amended (2026-12-24), what was opened.** Articles (30023), publications
(30040), list headers (39998) and public list sets (30000, 30003, 30004) a
reader opened, or that a page they opened showed by address, are kept as well
(`lib/openedCache.ts`), so a reload paints them instead of a spinner. They meet
the bar above, on terms of their own:

- **Shown, never answered with.** The copy goes to the EventStore while the
  relays are asked exactly as before; it shortens no ask and is not that ask's
  answer.
- **A deletion is asked for** whenever one is shown, by address and by id (it may
  name either), since a relay that dropped an event says nothing about it. It is asked
  for where the read looks: the default relays, those named with the read, and the
  author's own.
- **For 30 days** since a relay last sent it. An older copy isn't shown, and
  leaves the device: every opened kind is looked through once the browser is idle
  after the app is opened signed in, and daily in a tab left open
  (`sweepOpened`).
- **Never the signed-in account's own.** Editing one starts from the store's
  copy, and that must have come from a relay.
- **A list set only while its content is empty.** The content is its owner's
  private part. One made private later takes the public copy with it.
- **Only while signed in**, read on demand and never at boot, and wiped at
  sign-out: which pages someone opened is a browsing trail.

Scores are not kept. They are answers of our API, not signed events: nothing on
the device could tell a forged or outdated one from a real one. **One exception
(2026-12-24):** the tag catalogue is derived and unsigned too, counted by whom we trust, and is
kept (`lib/keptCatalogue`), because building it takes ten seconds and more. It is only a
list to pick from, shown while it is built again once half an hour old; ADR 0005 has its
terms.

**Amended (2026-12-24), recent notes.** Notes (kind 1) and comments (1111) the
reader was shown are kept for a week: the Dashboard feed's rows on screen, the
notes a page read by id (a thread's parents, quoted notes) and a note's own
page. At most 700 and 300. The feed opens on up to 40 of them while the week is
asked for, and a reload shows a thread's notes at once.

This widens the rule above, which said _replaceable_. That word kept two costs
out, and each is met another way. A note has no newer version, so nothing would
ever correct a held one: the only change it can have is its deletion, which is
asked for each time one is shown. And notes have no bound: the quota and the
week are one, counted from when a relay last sent the note, which showing it
does not renew: the feed keeps each of its notes once a session. Past the week a
note is taken off the device, as the rest are past their 30 days.

**The privacy cost is real.** A profile on the device says whose name appeared
somewhere; a note says what was read, and in which week. Until now that was only
in memory. It is public text, on terms no looser than the rest (signed in only,
wiped at sign-out, never a private message or anything encrypted), but someone
with the unlocked device and no sign-out can now read a week of it. Taking it
back is a commit of its own to revert: every other kind stands without it.

## Considered options

**`EventStore`'s own `database` option** is the obvious door, and it is shut:
`IEventDatabase` is synchronous (`add(event): NostrEvent`,
`getByFilters(): NostrEvent[]`), which IndexedDB cannot implement.
`AsyncEventStore` exists but its reads return promises, so adopting it would
ripple through every `getReplaceable` caller in the app for a caching win.

**Loading the whole cache into the store at boot** would have made the first
paint synchronous — and slow. `EventStore.add` verifies signatures by default,
so a thousand held profiles is about a second of signature checking in front of
the first render. Reading on demand pays that only for the profiles a page
shows.

**A single TTL** was the first shape, and it was wrong: with one age, a cached
profile answers for its whole life and nothing ever corrects it, so a renamed
person kept their old name for a week. The freshness window is what makes the
cache self-correcting.

## Consequences

Persisted profile data is a second device-bound store beside `skVault`
(`docs/adr/0001`), under its own database (`brainstorm-profiles`). It holds
only public, already-published events, so losing it costs a round trip and
nothing else — and a device with no IndexedDB at all (a private window, an old
browser) behaves exactly as the app did before.

The freshness window is the knob that matters: shorter means more relay asks,
longer means a changed name lingers. An hour is a guess informed by how rarely
profiles change, not a measurement.

**Amended (2026-12-24).** The Dictionary's lists (Books, Places: public list items, 1–2 MB a list) are kept
too, in a database of their own (`lib/listCache.ts`), so five hundred items never push out the profiles and
relay lists. One read while its reader signs out is not kept. A kept list is shown at once, then refreshed
with what was added, deleted or overwritten since a week before it was last read whole, and read whole again
after a day (`services/listReads.ts`). A list the hub has nothing of is kept once the hub has said so, which
costs one small ask of it.
