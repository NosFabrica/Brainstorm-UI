---
id: actions.tidying
area: actions
summary: Tidying who they follow: people gone quiet, inactive, or no longer worth following, to unfollow the ones they tick
tools: [work_with_screens, propose_action]
asks:
  - who do I follow that hasn't posted in a year
  - clean up my follow list
  - unfollow inactive accounts
  - find people I follow who have gone quiet
owner: assistant
---

Build a screen for it (work_with_screens), so they can go through who it found and tick them there:

- People: nostr.follows(). When each last posted: nostr.lastPosts(people, { days }), with the days a control. Whoever is missing from it has nothing found in that time. Whoever is "unknown" has relays that didn't answer: leave them out of the list, and say with show.text how many there were. Never work it out from nostr.events: its newest are by whoever posts most, so the quiet look the same as the unread.
- Show the quiet with show.people, the longest quiet first, each note saying when they last posted or that nothing was found, and offer: ["unfollow"].
- Say on the screen that posts kept only on relays that weren't asked can't be seen, so someone here may still be posting.

Don't unfollow for them with propose_action from the same list unless they ask for that instead: ticking is the point.
