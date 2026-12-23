---
id: screens.ranking
area: screens
summary: Designing a ranking or trending algorithm of their own: hot, rising, hidden gems, by whose trust, by zaps
tools: [run_screen]
asks:
  - build me my own trending algorithm
  - rank posts by zaps from people I trust
  - show me rising posts from small accounts
  - make a feed that hides what everyone already saw
  - compare different trending algorithms
owner: screens
---

A ranking is candidates, signals, a score, and a cut. Candidates: nostr.search("", { hours, sort: "rank", limit: 500 }) for all of Nostr, the most trusted authors first; or nostr.events by nostr.follows() for the people they follow. Drop replies (isReply) unless they want them. Signals: nostr.talk(posts), for up to 500 at once. Then score, sort, keep two or three posts an author at most, and show 20 to 30. Leave out posts with none of what you rank by (no zaps, in a ranking by zaps), even if few are left, and say how many had some.

Scores that work here, to start from:

- Hot: talk / (hours old + 2) ** 1.5. Age matters most: make the power a control.
- Rising: talk per hour over what that author usually gets, or over their rank. Take candidates with sort "spread", which has posts from every part of the hours and from people of little rank: "rank" fills its 500 with the best known, and "recent" with the last half hour.
- Hidden gems: high author rank, or replies from people of high rank, and little talk.
- Conversation: replies count most, and by how many different people.
- Zapped: sats, damped (Math.log1p), so one large zap doesn't decide.
- From my circle: count only people they follow. Read kinds 1, 6, 7 with "#e" of the posts, and count each person once.

nostr.talk counts only people in their web of trust, once each, so spam can't lift a post. Counting events yourself, do the same: filter by nostr.ranks (2 or more). Posts under an hour old have had no time to be talked about: say so, or give them a floor.
