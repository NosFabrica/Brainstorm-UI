# The Assistant reads any event, and proposes one of any kind for the person to sign

Asked "what is the date of my profile?", the chat couldn't say: it had a tool for each thing someone had thought of, and
none for that. Decided 2026-12-23. A model knows Nostr's kinds and filters, so it is given Nostr itself: one tool that
reads any event (`read_nostr_events`) and one that proposes any (`propose_nostr_event`), beside the tools made for one
thing. Proposing is switched on by `FEATURES.chatSigning`, staging first; reading needs no switch.

## Reading

- **Evidence, not only events.** Each comes with the relays that sent it, whether a newer version was found, and how every
  relay asked answered. The bench checks ids and signatures and hands over none that fails. "None there" and "nobody
  answered" are different answers.
- **On the chat's own sockets** (`services/assistant/relayLab`), not the EventStore of
  [ADR 0005](0005-nostr-reads-from-the-event-store.md): the store merges what relays say, and which relay said what is the question.
- **Always offered.** The tools that test relays stay behind `work_with_relays`.
- **The model knows who it talks with** (`events/who`): npub, name and profile as the app holds them go with every
  message, so "who am I" waits for no relay. A profile is its owner's words, and is told as that.
- **Signed in as nobody**, unless the model asks to, and then only on the person's own relays that refuse without it.
- **One dead relay doesn't hold up a read**: once half of the usual ones answered, the rest have a little longer and are
  then told as not waited for. Relays named are waited for.

## Proposing

- **The press signs, as in [ADR 0017](0017-the-assistant-proposes-acts-and-the-person-signs.md).** A model that has read
  strangers' events proposes; the card shows every word and tag, in the app's words, and only its button calls `signEvent`
  (`services/assistant/events`).
- **A replaceable event is a change to the newest version.** The model gives what to add and take away, never a long list
  copied out. The card shows what goes. With that version unread, nothing is proposed; with another there at the press,
  nothing is signed.
- **An encrypted part is never dropped** by new content.
- **Never signed** (`cantSign`, asked again at the press): kinds 20000 to 29999 (logins, wallet and signer orders), money,
  private messages, a request to vanish, and the Treasure Map, whose editor shows who loses a duty.
- **Prose is held to what the person said**, as any draft is (`toAsk`, `desk`).

## Consequences

- A tool made for one thing is still worth adding where it does more than the event: ranks by trust, finds whom a name
  means, or has a better card. "The chat can't look at that kind" is no longer a reason.
- An event of ours that must not be written this way is a line in `cantSign`.
- Undoing a change to a replaceable event is not offered: the version before it is not kept whole.
