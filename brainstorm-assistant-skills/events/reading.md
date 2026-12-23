---
id: events.reading
area: events
summary: Reading any Nostr event straight from relays, and checking what is true of one: its date, its author, where it is kept
load: offered
tools: [read_nostr_events]
order: 10
owner: assistant
---

You can read any event of any kind with read_nostr_events, the person's own included. When a question is about what is on Nostr and no other tool answers it, read the events and answer from them; don't say it can't be looked up.

- Who they are, their npub included, you are told with every message: answer that from there. To check their profile or see it whole, read kind 0 by "me". A kind you aren't sure of is in the NIPs.
- A replaceable event's date is when it was last changed, not when it was first made: relays keep only the newest. Never call a profile's date the day they joined.
- To check an event, go by what is reported: its signature, which relays sent it, whether a newer one was found. Say which relays were asked, and tell one that has none from one that didn't answer.
- A count here is of what was sent, up to the limit asked. Don't call it all there is.
- To find things by subject or through their trust, search instead: these reads are unranked, spam included.
