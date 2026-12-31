# The chat's capabilities

For any change to what the chat in the drawer can do: a new tool, a new capability, or a change
to how a turn runs. The decision behind the layout is
[ADR 0015](../adr/0015-the-assistant-is-capabilities-and-instructions.md). What the model is told
lives in instruction files, not here: [assistant-instructions.md](assistant-instructions.md).

The code is named `assistant` for its history. To people, the chat is called Brainstorm
(`components/items/assistant/chatName.ts`), never "Assistant": a Brainstorm Assistant is the
kind-10040 identity in [assistants.md](assistants.md).

## Three parts, kept apart

| Part             | What it is                                                          | Where                                                     |
| ---------------- | ------------------------------------------------------------------- | --------------------------------------------------------- |
| **Capabilities** | Tools, and the code that runs a call                                | `lib/assistant/<capability>/`, TypeScript                 |
| **Guarantees**   | What must never happen: nothing published without the person, …     | inside a capability's `run`, never in prose               |
| **Instructions** | When and how to use the tools: Brainstorm's facts, this chat's ways | `brainstorm-assistant-skills/<area>/*.md`, read on demand |

A guarantee written only in an instruction is not a guarantee. If the model must never do a thing,
the capability's code refuses it, and the instruction (if any) only spares the model the refusal.

## Where a capability's code lives

All paths but its words' are under `client/src/`. Its words are in a folder of their own at the top of the repo
([its README](../../brainstorm-assistant-skills/README.md)). Each capability is in three layers, the way the rest of the app is:

| Layer     | Path                                            | Holds                                                                                                             |
| --------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Pure      | `lib/assistant/<capability>/<capability>.ts`    | its `CapabilityModule`: the tool definitions, `run`, its steps, queue, ending. No browser, no relays: only ports. |
| Port      | `services/assistant/<capability>.ts`            | the browser's side of the port: relays (through `askOnce`/`askAnswer`, ADR 0005), the API, the device.            |
| Drawn     | `components/items/assistant/<capability>/`      | `entries.ts` (what the conversation holds of a turn's work, and keeps) and its cards.                             |
| Its words | `brainstorm-assistant-skills/<capability>/*.md` | what the model is told about using it.                                                                            |

Shared, generic, and not to grow per capability:

- `lib/assistant/types.ts`: `Capability`, `CapabilityModule`, `TurnDeps` (the ports), `TurnParts` (what a turn made).
- `lib/assistant/capabilities.ts`: the registry, `CAPABILITIES`, and `ENDINGS_FIRST`.
- `lib/assistant/turn.ts`: the loop, `assistantTurn(history, said, deps)`. It joins the instructions, offers every
  open capability's tools, dispatches each call to the capability that owns its tool, and collects `parts()`.
- `lib/assistant/instructions/`: the instruction format, the build step, retrieval, and the
  `find_instructions` / `read_instruction` tools.
- `components/items/assistant/entries.ts` (the `Entry` union, `turnEntries`, `keptEntries`) and `EntryCard.tsx`
  (`ShownEntry`, the cards for entries nothing waits on).

Lists are a capability like the others. Their adapters (`readyLists`, `bookLookup`, `placeLookup`) stay in
`components/items/assistant/lists/`, because only `components/items/` may import `items/` (ADR 0007).

## What is on screen

A page says what it shows with one hook, `useOnScreen` (`hooks/useAssistant`): a post, a person, a topic or a
search. The chat opened over it then says so at its top, offers what can be done with that
(`components/items/assistant/screen/actions.ts`), and tells the model which thing "this" is. The rest of it is read
only when the model asks (`read_screen`). A new page with something to ask about: call the hook, and give a new kind
of thing its case in `OnScreen` (`lib/assistant/screen/screen.ts`), its reader (`services/assistant/screen.ts`) and its
buttons. Opening the chat asks no model
anything. Where no page has something of its own to offer, its opening screen reads the relays (`opening/useOpening`):
who waits for an answer (`services/assistant/waiting`), or else the latest of the people they follow.

- **Nobody is asked for a link.** To reply or quote from the chat is to pick a post (`opening/PostPicker`): one that
  answered them, one opened in this tab (`lib/openedPosts`, memory only), one of their feed, or one found by a name or
  words. A link pasted in the message box shows its post, to answer or quote.

## The module

```ts
export const notes: CapabilityModule = {
  id: "notes",
  // An earlier turn's answers, cut down to what later turns still need (optional).
  short: { read_notes: (output) => …},
  // Opened once a turn. null when the caller doesn't offer it: no port, no tools.
  open: (deps, turn) => {
    if (!deps.notes) return null;
    const read: NoteRead[] = [];
    return {
      id: "notes",
      tools: [readNotesTool()],
      rules: [],                       // prose belongs in instruction files: leave this empty
      run: async (call) => { … return { status: "read", … } },
      ending: () => (read.length ? "Here are your notes." : null),
      parts: () => ({ notes: read }),
    };
  },
};
```

What a `Capability` can say, all optional but `id`, `tools`, `rules` and `run` (`types.ts` has each field's doc):

- `tools`: a getter is fine. It is read before every model call, so a capability can offer more once it has
  started. Relays offer one `work_with_relays` gate (and `read_nip`), then the relay tools; screens do the same.
- `accepts`: tool names it runs though they aren't offered just now.
- `later`: of those, the ones offered once there is something to use them on (`chart_search`, once a search
  has been run). Instructions that name them are told and found meanwhile.
- `context`: lines said last in the system prompt. Put what is of this person or this screen here
  (a pubkey, the list on screen), so what is the same for everyone stays first and can be cached.
- `instructions`: `asked` instructions made from data it holds. Pages make one per page from their catalog.
- `steps`: extra model calls a turn may take for it. `long`: work that runs long once started.
- `queue`: calls under one key run in order. Use it when one call's answer depends on the one before.
- `reply`, `settled`: told before a reply's calls run, and once they all have.
- `ending`: what the person reads when the model ends without a word. `ENDINGS_FIRST` orders them.
- `asks`: a question only the person can answer, put to them in the app's own words, ending the turn without another
  call to the model. For what a model told to ask doesn't: which of two days "next Friday" is (`making/whichDay`).
- `parts`: its part of the turn's result (`TurnParts`).

`run` returns what the model is told. Answer a call's failure in words the model can act on
(`{ status: "problems", message: "Nothing was drafted: give the post's whole text as text." }`). A throw
ends the whole turn: keep throws for what is truly broken.

## While a turn runs

- **Stop.** `TurnDeps.signal` ends a turn: what was done by then is its result (`stopped: true`), a tool still
  working is left, and no call goes unanswered in the conversation. The drawer applies nothing unasked after
  one: a settings change waits to be confirmed, and no page opens.
- **The reply as it's written.** `TurnDeps.saying` is told the words so far. Only Brainstorm AI is streamed
  (`services/assistant/model.ts`); a reader's own provider answers whole.
- **What a reply says was done is held to what was** (`lib/assistant/claims.ts`). "I've drafted it" or "I've
  opened that page", in a turn that called no tool for it, is not shown as the answer: the model is told once
  that it wasn't done, and answers again. That note isn't kept in the conversation. A capability that does
  something for the person names its `claims`. English words only.
  A post written out in the reply is held the same way (`writing/writtenOut.ts`), as the person can't publish it from
  there. Told so once, the model drafts it; where it says it again, it was an answer, and it stands.
- **Busy is waited for.** A 429 that is only a matter of time (`houseBusyFor`) is asked again after its
  `Retry-After`, twice at most, and the drawer says so. Before those, one busy with a call is asked
  again after 2, 4 and 8 seconds: most calls are over by then, though one just stopped can hold on some ten. A used-up plan is told at once.
- **An answer cut off by its limit is never taken for whole** (`services/assistant/answer.ts`). Brainstorm AI
  is given all the room the gateway allows (32,000 tokens; only what is written, thinking included, is counted). Past a limit, words
  are gone on with from the last whole line or sentence; a tool call is asked for again with more room. GetSoundAI's server doesn't say a tool call was cut:
  it ends it as a call with `{}` for arguments, so one that came to every token allowed is read as cut.
- **A long conversation lets its oldest turns go** (`lib/assistant/history.ts`), past some 12,000 tokens, with
  a note at its head of what they were. A capability reads `turn.history`, which is what is left: a list opened
  in a turn let go is opened again. The note keeps the ids of posts drafted, which can still be put right. What the person sees loses nothing.

## Adding a capability

1. **The pure module**: `lib/assistant/<id>/<id>.ts`, exporting the `CapabilityModule`. Its port goes on
   `TurnDeps` in `types.ts`, as an optional field: absent means not offered. Name the port by what it does
   (`feed`, `search`), not by its tool.
2. **The registry**: add it to `CAPABILITIES` in `lib/assistant/capabilities.ts`. That order is the order
   of the model's tools. If it has an `ending`, place its id in `ENDINGS_FIRST`.
3. **What it makes**: a field on `TurnParts`, and a `TurnStep` if the drawer should say what it's waiting on.
4. **The port**: `services/assistant/<id>.ts`, and the drawer passes it to `assistantTurn` in
   `AssistantDrawer.tsx`'s `send`.
5. **How it's drawn**: `components/items/assistant/<id>/entries.ts` (its `Entry` kinds, `…Entries(parts)`, and
   a `keep…` if old entries are trimmed), joined into `entries.ts`; and its card. An entry nothing waits on is
   drawn by `ShownEntry`. A proposal, something the person confirms or publishes, is held by the drawer, which
   keeps its state apart from its entry, by key.
6. **Its instructions**: an `offered` instruction in `brainstorm-assistant-skills/<id>/`, and `asked` ones for
   whatever is only sometimes needed ([assistant-instructions.md](assistant-instructions.md)). An instruction's
   area must be a capability's id or `core`: the checks fail otherwise.
7. **Tests**:
   - a unit test of `run` beside the module, with a scripted model (`turn.test.ts` shows how);
   - cases in `test/assistantEval/toolCases.ts` saying which tool a good turn calls
     ([Evals](assistant-instructions.md#evals)); `toolHarness.test.ts` fails if a capability has none;
   - re-record `lib/assistant/prompt.snapshot.md` (`npx vitest run client/src/lib/assistant/prompt.characterisation -u`) and
     read its diff: it is what every model call now carries.

## Something to choose

No tool is needed to ask the person which way to go. A reply that ends on a question with two or more ways to
answer it is read for them (`lib/assistant/choices.ts`) and drawn as numbered buttons (`ChoiceList`): pressing one,
or typing its number, says it. The model is told how to write them in
`brainstorm-assistant-skills/core/choosing.md`, and what a model writes in its own way is read too. A card with
choices of its own (an article's angles, which book) uses `ChoiceList` as well, and takes the numbers for its turn.

## Rules for tools

- **Short descriptions.** A tool's description is sent on every call where it is offered. Say what it does,
  what it takes, what it answers. When and why to use it goes in an instruction, which is sent only when it
  bears on the conversation.
- **No catalogs in descriptions.** A list of things (pages, settings, tabs) that will grow goes behind a tool
  that reads it, or into `asked` instructions, the way lists (`open_list`), pages (`pages.<key>`) and settings (`settings.<key>`) do.
- **Say a thing once.** Keys listed in a description aren't listed again as an `enum`: the code that takes the
  key answers one that is none, naming those there are.
- **The person signs.** A capability drafts, and the person publishes from its card. Anything signed goes
  through `signAs()` (CLAUDE.md), and only the person's own action triggers it.
- **What a kind of post may do is switched on by itself** (`config/featureFlags.ts` `chatReplies`, `chatComments`,
  `chatQuotes`, `chatThreads`): staging first. The drawer hands the switches in (`TurnDeps` `answering`), and off, the tool, its
  skills, its line in the `/` menu and its button are all gone. Reply or comment, its kind and every tag, and what
  can't be answered in public are decided in `lib/postTemplate.ts`, never by the model.
- **A draft for the public goes through three things in code** (`lib/assistant/writing/`), so a new drafting tool
  calls them and writes none of its own:
  - `turn.mine` is how the person writes: older `posts` of theirs, and the start and end of `articles` they published
    (`ownArticles.ts`), told last in the prompt, each with what it is for (`voice.ts`). Either is empty where they turned
    that off (`lib/ownVoice.ts`), have none, or none could be read in time. A draft written with what is meant for its
    kind is marked `voiced`, and its card says so (`Voiced`). An article goes by their posts where they have no articles.
  - `turn.toAsk(texts)`, before a new draft is kept: where most of it is the model's own, it returns what to answer
    instead, and the model asks the person what they have to say (`ask.ts`). It does so once a turn at most.
  - `turn.desk.look(draft)`, once the draft is kept: add what it returns to the tool's answer. It names the sentences
    with a number nobody gave, a stretch of an older post or article, a turn of phrase models lean on or a dash the person doesn't
    use (`check.ts`), and the model may change those sentences alone, once (`mend.ts`). The draft stands whatever
    comes of it, and a new draft in its place lets go of what was found in the old one. Another thing to look for is one more `Look` in `LOOKS`; try it on posts people wrote before
    adding it, as most words said to give a model away are ones people use too.
- **A thread is one draft** (`PostWords.then`), ten posts at most, published in order by `publishThread`
  (`services/notes.ts`). It stops at the first post no relay takes. Each post is kept once signed (`HeldPost.sent`),
  so going on sends the same signed event again and never a second copy of a post that may already be out.
- **An event or a poll is a draft like a post** (`HeldPost.makes`), held, listed in Drafts, published and deleted by
  the same code, and drafted by the `making` capability (`chatEvents`, `chatPolls`). Its days and times are kept as
  they were said, on the clock of the place they are for. Which instant that is, every tag, and what stands in the
  way of publishing are decided in `lib/making.ts`, for the card and the model alike. The model is told the weekday
  a date fell on, so a wrong one is noticed. An event is signed under its draft's key, so sending it again after no
  relay answered is the same event.
- **Answering where it's read needs no model** (`components/share/answer/`). The box under a post or a comment
  publishes what the person types, behind the same switches (`lib/answerWays.ts`). "Help me write" asks their
  model once, with no tools (`lib/assistant/help.ts`), through `useAssistant().help`: the drawer has the keys.
  Unfinished ones are kept per account (`lib/answerDrafts.ts`) and listed in the chat's Drafts.
  A reply or a quote goes on into a thread there too, through the same `publishThread`; how far it got is kept
  with the draft, and one being published can't be sent again from a box opened meanwhile (`useGoing`).
- **A count leads to what it counts.** On a card, a bubble with a number unfolds the answers (`CardAnswers`, at most
  three, the most trusted first) and a bare one opens the box. Who answered is one ask for every card on the page
  (`services/replyCounts.ts`).
- **Whose notifications count is decided once** (`lib/notices.ts` `sorted`), for the page, the bell and the chat's
  `read_notifications`. What the others wrote is not told to the model, only how many they are.
- **Whether an account is healthy is decided in code** (`lib/accountHealth.ts`, `lib/relayHealth.ts`), never by the
  model. A read that failed is `unknown`, so read with what tells "no" from "no answer" (`probeReplaceable`,
  `askCompromised`), not with what settles a failure as "fine". `check_account` sends nothing: whether relays and file
  servers take what is sent is tested by the card's "Test sending" alone (`services/assistant/healthRelays.ts`,
  `healthFiles.ts`), which writes nothing new in the person's name. Staging first (`chatHealth`).
- **Reads go through the EventStore or `askOnce`** (ADR 0005). The lint rule scans `lib/` and `services/`.
- **Any event can be read, and any kind proposed** ([ADR 0018](../adr/0018-the-assistant-reads-any-event-and-proposes-any-kind.md),
  `lib/assistant/events/`). Before adding a tool that only reads one kind, check that `read_nostr_events` doesn't answer it
  already. `propose_nostr_event` signs nothing; a kind that must never be signed from the chat is a line in `cantSign`
  (`events/kinds.ts`). Staging first (`chatSigning`).
- **Anything done to people or posts is an `Act`** ([ADR 0017](../adr/0017-the-assistant-proposes-acts-and-the-person-signs.md)):
  proposed by a tool, or offered by name from a screen, and signed only by its card's press. A new one goes there, not
  in a tool that signs.
- **An RSVP is the person's press on the event's own card** (`find/GoingRow`), as on its page: no tool answers an event.
  `my_events` reads back what they said, and a reply that says it answered one for them is corrected (`claims.ts`).
- **Saving is the person's press on a bookmark** (`share/SaveButton`), on a card, under a post or in a `…`. It goes in the
  locked part of their own kind 10003 list (`services/saves`), and **a list that couldn't be read is never written over**.
  `my_saves` looks through it: the model is told only of what it shows.
- **What they are writing stays theirs** (`articles/`, `posts/onPage`). Beside the Create page the chat writes into an
  empty article, post, event or poll, and once it has words only offers others beside them: they use one, or keep their own.
- **Keeping a search is their press too** (`search/SaveSearch`), on the Search page or beside a search the chat ran. The
  list is one locked kind 30078 event (`services/savedSearches`), read before it is changed as their saves are
  (`services/lockedList`). `my_searches` counts what is new as the dashboard's cards do, and doesn't count as a look.
- **Code the model writes runs only in the screens' sandbox** ([ADR 0016](../adr/0016-screens-run-the-models-code-in-a-sandbox.md)).
  Treat it as hostile: a new read for programs is a security decision, and none may write. What a program can use is told in
  `PROGRAM_API` (`lib/assistant/screens/program.ts`), which a test holds to what `runtime.js` gives.
- **Count in code.** A number the model reports (how many, which most) is counted by the tool, never by the model.
- **Others' words are data.** A tool that returns what someone else wrote says so in its answer; the core
  instruction tells the model never to follow it.
- **Old answers shrink.** If a tool's answer is large, give the module a `short` for it, so later turns carry
  only what they still need.
