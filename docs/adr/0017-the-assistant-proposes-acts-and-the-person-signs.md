# The Assistant proposes acts on people and posts, and the person signs them

The chat can propose following, unfollowing, muting, unmuting or reporting people, and reposting or reacting to posts. A
screen it built can offer the same for a list of what it found. Decided 2026-12-23. Switched on by `FEATURES.chatActions`,
staging first; reposting also needs `FEATURES.reposts`.

An act is public, signed, and about someone else. The model that proposes one has read strangers' posts, and the program
behind a screen is code it wrote after reading them. So neither may do one.

- **One card, whoever proposed it.** `Act` (`lib/assistant/actions/act.ts`) is what is to be done and exactly to whom or
  what. `ActCard` lists every one of them, and each is the person's to untick. Only its press calls `runAct`
  (`services/assistant/actions.ts`), the one place an act is signed.
- **The app writes the card.** The button says what it does and to how many, in the app's words, for those ticked. A
  program names an act (`offer: ["unfollow"]`) and gives no label, no people beyond the list on screen, and hears nothing
  back.
- **What the person named starts ticked; what a program found doesn't.** From a screen only a follow does, since undoing
  it costs nothing. Whoever a program would have them unfollow, mute or report, they tick themselves.
- **A name is never guessed.** One that could be several people comes back to the model with who they are, and no card.
- **It is weighed first.** Whoever is followed or muted already is left out. A follow list that can't be read proposes no
  unfollowing. Whether someone is on the private part of a mute list is said to be unknown, not no.
- **A cap for each act**: 100 for a list, signed once; 10 reports, 5 reposts and 20 reactions, signed one by one, since
  each is an event of its own and some signers ask each time. The first signature refused stops the rest.
- **What was done and what wasn't are kept apart**, so a card can try the rest again, and Undo reverses only what it
  changed. Undoing a report, repost or reaction asks relays to delete it, which they may not do.
- **The model is told what the person did**, with their next message. A reply that says "done" with nothing done is
  corrected in code (`claims.ts`).

Muting moved here from `change_setting`, so there is one way to do it, with a card that shows who.

`nostr.lastPosts` came with this: "who has gone quiet" is what people unfollow for, and working it out from
`nostr.events` is wrong, since the newest of many people's posts are all by whoever posts most. It asks again for those
not heard of yet, then at their own relays, and fails rather than give a partial answer.

## Not decided

- **Zaps and direct messages.** Money can't be undone, and a message speaks for the person to one reader. Both need more
  than a card.
- **Standing rules**, such as muting every new spammer without asking. That is signing without the person.

## Consequences

- A new act is an entry in `PEOPLE_ACTS` or `POST_ACTS`, its words, its cap, `standingOf`, `runAct` and `undoAct`.
- Anything a program may offer must stay a name the app checks (`lib/assistant/screens/view.ts` `offerOf`).
