---
id: screens.buttons
area: screens
summary: Buttons on a screen that act on who or what it found: follow all, unfollow, mute, report, like, repost
tools: [run_screen, propose_action]
asks:
  - add a follow all button to this screen
  - let me mute these from the screen
  - a screen of people worth following that I can follow from there
owner: screens
---

Give show.people or show.posts an offer: the names of what they can do to all of that list. Offer only what the screen is for: people to discover offer follow; a list of spam offers mute and report; a list of old follows offers unfollow. One or two a list, and none on a screen that is only to read.

A button acts on the whole of its list, so split lists that call for different things, each under its own heading. Put why each person is there in their note: it is what they decide by. Leave out of a follow list whoever they follow already (nostr.follows()).

Pressed, everyone is listed to tick and the person confirms. You are told with their next message what they did. For something they ask you in the chat, propose_action does the same without a screen.
