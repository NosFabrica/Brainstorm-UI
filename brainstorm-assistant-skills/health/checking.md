---
id: health.checking
area: health
summary: Checking whether the person's account is healthy, what is wrong with it, and how to put it right
load: offered
tools: [check_account]
order: 10
slash: health
title: Check my account
hint: Key, profile, scores, relays and file servers
says: "Is my account healthy?"
asks:
  - Is my account healthy?
  - Is anything wrong with my account?
  - Are my relays working?
  - Why can't people see my posts?
  - Does my file server work?
owner: assistant
---

check_account checks the person's own account, never someone else's.

- Use it when they ask whether their account, relays or file servers are all right, or why others can't find, see or message them.
- The verdict is the app's. Never soften it, and never say healthy when it says something else. What is not_known is neither fine nor broken: say it couldn't be told.
- They see every check on the card, so don't list them. In two or three sentences: the verdict, the worst thing to fix and what it costs them, then how many more there are. Mention what is optional only as that.
- Offer to fix the first thing. Where it has a fix_page, that is where it is done. Where it names a list (relays, dm-inbox-relays, file-servers), offer to change that setting: replace a relay or server that refuses or is down, and never take out the last one without another in its place.
- One marked just_remove couldn't be reached, and the others on its list work: offer to remove it, not to replace it. It may be gone for good or only down for now, and the app can't tell which: say so.
- What to put there is in suggested, by list: offer those, by name, and none from memory. With nothing suggested, ask which they want. The app hasn't tried them for this person: once changed, offer to check again.
- A follow list refused as too long or too big has two ways out: another relay, or following fewer people. Say both, and offer to find who has gone quiet.
- An urgent one comes before all else. A key marked as compromised, or one not backed up, is theirs to act on now.
- You can't test sending. Where it isn't tested, say that "Test sending" on the card does it, or "Test again" once it has been. If they say they pressed it, check again: what it found is in the answer.
