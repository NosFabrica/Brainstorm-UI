# Brainstorm Assistant — adding to lists by asking

**Status:** a working spec, 2026-12-01. Local only: branch `feat/agent-dlist-items` holds what is built,
`prototype/add-by-asking-ux` holds the throwaway UX variants. Nothing is pushed.

## What it is

An assistant people talk to, on any page, that adds things to the network for them. They say what they
want in their own words; it works out the structure, checks it, drafts it, and hands the draft back to
publish. Nobody fills in a form and nobody needs to know what a D-List is.

Its first job is adding items to existing community lists. Later jobs (more lists, a person's own
lists, importing and combining sources) arrive as more things it can do, not as new screens.

## Decided

**The flow** (rounds 1–3 of the first interview, built and run live against a real model)

- Conversation first; one generic flow for every list, read from the list's own definition.
- An item is always filed under the community list (`z`), never under someone's copy of it.
- The thing is looked for on the list before it is drafted. If it is there, the answer is "vouch for
  it", not a second item.
- Where the list can say whether a thing exists, and what it is called, it does (GitHub: the account,
  and its public name as the description). What the person said stands over what was looked up.
- An item may carry any field that a known definition of the list declares; it is held only to what
  the reader's definition and the community list require.
- The person signs. Nothing is published until they press Publish. The model has one tool, which
  drafts; there is no tool that publishes.
- Several things in one request give a draft each. A draft's fields can be changed by hand; which
  thing it is goes back through the assistant.
- Admins only for now. Existing lists only: no new lists.
- GitHub Accounts first, then Food and Drink Places and Events, then Books; Music and Movies wait for
  the copyright measures. Which lists are on is decided in code (a registry), not by the prompt
  (since 2026-12-02 the house dictionary decides among them: see "The house dictionary comes first").

**The assistant shell** (2026-12-01, after the UX prototype)

- A button on every page opens a drawer at the side. The page stays where it was.
- Results sit inside the conversation, in the turn that made them, as small cards: publish, discard,
  change the description, vouch. A bulk review table is a later mode, not the default.
- Setup happens in the chat. With no model connected, the assistant's first messages are scripted
  cards that connect one. The model never sees the key.
- One seam says where the key comes from. Today: the browser tab (kept for the tab's life in a
  development build, nowhere otherwise). When the AI model settings land (PR 378, kind 12000,
  encrypted to the person), the saved key in Settings. The assistant links to Settings and Settings
  remains where a key is managed.
- Which list: the assistant works it out from what the thing is, among the lists that are switched
  on, and each draft says which list it is for. The header names the lists. On a list's own page
  the model is told that list is on screen, for a thing that doesn't say where it goes.
- The conversation and unpublished drafts are kept in this browser, per account, with "New chat".
  Nothing of it goes to our server.
- A place is the one the map has (Food and Drink Places, 2026-12-01). The list's items are
  OpenStreetMap's records, keyed by the map's id, so a place is found on the map before it is
  drafted, written as the map has it, and looked for on the list by that id: two places with one
  name are two places. More than one match and the assistant asks which, in a
  question: the matches themselves are buttons to tap, and the model is told so, so it doesn't read
  them out as well.
- A place the map doesn't have is drafted from what the person knows of it (2026-12-01, after the
  first real restaurant tried wasn't on the map): its name, a kind the list is for, its street
  address and town. The map is asked where the address is, for the pin, and the card says when
  that is the street and not the door. Such an item claims no map id and none of the map's
  licence, and says where it came from (`source`). It is the same place as one on the list that
  stands where it does and shares its website or its name. A link to the place's own website
  gives its picture (through our link-preview origin) and nothing else: nothing on our side reads
  a site's address, phone or hours, so those are said in the chat. The map is asked through our own origin (`/osm/`, proxied and cached like
  `/github/`), never from the person's browser, and the whole app shares the one request a second
  its usage policy allows an application.
- A book is the one Open Library has (Books, 2026-12-01; built ahead of Events, which has no page
  of its own yet). The list's items are Open Library's works, one per book whatever its printings,
  addressed by the work's id, so a book is found there before it is drafted, by its ISBN when one
  is said and else by its title and author, and looked for on the list by that id. The search
  answers a title with everything near it: the book of exactly that title is the one meant, a
  second record with the same title and first author is the same book entered twice, and two
  authors' books of one title are offered as a tap. A narrator or translator listed among the
  authors is left out. The item carries one edition's ISBN, the one asked by where there was one.
  A book Open Library doesn't have is not drafted. Open Library merges two records of one book, and
  an item listed before a merge still sits at the id left behind (the list's Dune did, found in the
  first live run): a listed book of the same title and first author at another id is asked about
  there, and counts as the same book when its id now leads to the draft's. While Open Library can't
  be asked whether the two were merged, that book is pointed at and no second copy is drafted (the
  second live run drafted Dune again on such a day); once it answers that they weren't, they are two
  books. A busy answer from Open Library (429, 5xx) is asked for once more after a second, not
  handed to the model as "couldn't be reached". The search is asked through our own origin
  (`/openlibrary/search.json`), with what it may ask fixed in nginx and the whole app held to the
  one request a second Open Library allows a caller it has no contact address for.
- One conversation for every list that is on (2026-12-02; before that the header picked a list, and
  each list had its own conversation). The model is told what each list records, under the list's
  own name, and says with each draft which list it is for; a draft that doesn't say, where there
  is more than one list, is not drafted. A turn may add to several lists: what came of it shows
  list by list. Conversations kept list by list before this are not carried over.
- A draft shows the moment it is made (2026-12-02). A turn that drafts several things used to show
  nothing until the model had said its last word; now each card lands as its lookup ends, and can be
  published while the turn goes on. Lookups for different lists run at the same time, one list's
  service still asked for one thing at a time. The conversation reads in the order things happen:
  what was said, the cards, then the model's words, then any choices it asks about. A turn whose
  model fails at its last word keeps the drafts it made. Where a turn drafted more than one thing,
  "Publish all" under them publishes each in turn and stops at the first that isn't signed.
- A link says which thing (2026-12-02). A link to the thing's own page on GitHub, Open Library (a
  work, one printing, or an ISBN) or OpenStreetMap, in whichever field the model put it, is read
  for the id in it and is no part of what is published. Other map links aren't read: the place's
  name and town are asked for.
- A search that found nothing offers the way in (2026-12-02): "Add “the words” to a list with your
  assistant", which opens the drawer with "Add the words" in the message box, the person's to send.
  Shown only to someone who has an assistant; supplied to the search from the app's root, as a list
  page's line is (ADR 0007).
- When the model fails (2026-12-02): the error offers "Try again", which asks the same thing without
  saying it twice, and "Change model or key", which opens setup. An error that isn't about the key
  passes on the provider's own words (a model it doesn't have), cut short and with the key taken
  out of them. A draft kept from an earlier turn goes when a later turn finds the thing listed.
  Opened from an empty search, the cursor is in the message box.
- The welcome offers the lists, not examples (2026-12-02): "+ GitHub", "+ Places", "+ Books", the
  list on screen first. A tap says "Add a place" for the person and the assistant asks which, in
  words each list keeps (`readyLists` `way`), with something to go by in the message box ("For
  example: Café de Flore in Paris"). No model is asked to ask: the exchange is put in the
  conversation and in what the model hears, so the next thing typed is read as the answer. Naming
  a thing outright still works, and the assistant still works out which list it is for. The
  examples that were there before read as the only things it could do.
- An Account has several conversations, and a page for them (2026-12-02). "New chat" starts
  another and leaves the last where it was; "Chats" lists them, the last one written first, each
  named by the first thing said in it, with how many drafts wait in it, and a conversation is let
  go by asking twice. Thirty are kept, the oldest going first, never one a draft waits in. They
  are kept in this browser only, a row each, and go when the Account signs out
  (`conversationStore`); the one conversation an older build kept is brought along. A turn still
  working when another conversation is opened finishes into the one it was asked in.
  `/assistant` is the same assistant full size: the conversations in a column, the open one beside
  it. It is one instance, drawn in the drawer or on the page (`hooks/useAssistantPage`, supplied
  from the root as ADR 0007 has it), so a conversation started in one goes on in the other. Signed
  in and an admin, as the drawer is; anyone else is sent to the dashboard.
- Connecting a model asks for a key and little else (2026-12-02). Each provider that has one starts
  on a model already chosen (OpenRouter: `anthropic/claude-opus-5.5`; Anthropic: `claude-opus-5-5`;
  each a one-line change in `modelSource.ts`), and the provider's own list of models is there to
  pick another from, asked of the provider from the person's browser so it is never ours to keep
  up. OpenRouter's list is anyone's to read, so it shows before a key is typed, less the models
  that can't call a tool; Anthropic and OpenAI list theirs for a key, so the list comes once the
  key has stopped being typed. OpenAI has no model chosen for it yet (none of its names has been
  checked with a key), so its list opens to pick from. A name typed by hand still works, and is
  said to be off the list where it is. The same asking says whether the provider takes the key,
  before anything is said to a model: a key answered 401 is said to be refused; one that only may
  not read the list (403) is not. A refused key doesn't stop Connect: the provider's word on the
  first message is still the last word.
- The provider is picked from one dropdown (2026-12-02): shut, it is a line naming the provider
  chosen; open, each provider with a line saying what it is. Six of them as a row of names ran to
  two lines of the drawer and said nothing of the difference between them.
- A model can be reached at an address the person gives (2026-12-02): **Custom** is any service
  that answers the OpenAI way, named by its address (`https://host/v1`), a model as it names it,
  and its key. One rule says where a key may be sent (since 2026-12-03 the saved keys' own,
  `lib/agentKeys` `isSecureAgentUrl`), for the address box
  and for everything that sends: over https, or to this computer itself (`localhost`, `127.0.0.1`),
  which is how a model run locally is reached. An address in cleartext to anywhere else, or one
  carrying a name and password, is said to be wrong beside the box and nothing is sent to it.
  Another address is another place: changing it drops the key, as changing provider does. The
  address is remembered in the browser with the provider and model; the key never is.
- **Routstr** is a node the person names, not a service of one address (2026-12-02; since
  2026-12-03 the one node the AI model settings name, another through Custom: see "The saved AI
  model key" below). It is a
  network of nodes run by others, each holding its own balances against keys it made, so none is
  filled in and none is ours to choose; setup links to Routstr's list of nodes. A node's list of
  models is anyone's to read, so it shows as soon as there is an address, read without the key.
  Whether the node knows the key is asked at its balance route, and only of an `sk-` key: a Cashu
  token pasted as the key is money the node takes whole the first time it sees it, so a token is
  never sent just to be checked. Setup says so, and to keep the balance small. A node doesn't say
  which models can call a tool, so none is left out for it. Checked against two live nodes'
  public routes; not yet run end to end with a funded key.
- **Maple** is reached through its own proxy on the person's computer (2026-12-02; since
  2026-12-03 at the proxy's usual address only, another through Custom). Maple answers
  only inside an attested, encrypted session, so there is no address of Maple's a web page can
  call as it calls the others. The address box starts on the proxy's usual one
  (`http://127.0.0.1:8080/v1`) and setup says the proxy must be running with its setting for
  browser clients (CORS) on. A desktop only, then, and not yet run end to end with a Maple key.
  The other way in, Maple's SDK doing the encrypted session inside the page, would need no proxy
  but adds a dependency and is not promised to work from another site's page: not taken up.
- A balance that has run out is said as that (2026-12-02): a provider paid from a balance answers
  402, and the person is told the balance won't cover it, in the provider's words where it has
  some, not that the key was refused. A 403 that gives a reason (a limit reached, a model not on
  the plan) passes the reason on; with none it is still read as the key.
- A seventh review's findings, on reaching a model at an address, put right (2026-12-02):
  - "Took your key" is said only where a list proves it: the provider's own address, which lists
    for a key alone, or a Routstr node's answer about a balance. At an address of the person's
    own, a list may be anyone's to read and says nothing of the key.
  - A Cashu token is sent to be asked about at no address, whichever provider is picked: the
    list is read as anyone may read it.
  - An address ends at its path. One with a `?` or `#` is refused, with the reason said: what
    follows would be remembered with the address, and breaks what is asked at it.
  - An address typed by hand is asked for its models once it has stopped being typed, as a key
    is, and what is wrong with one is said then too: each letter on the way is some other host.
  - A provider's answer is offered only for the provider it was asked as.
  - A development build's kept key comes back after a reload only for the provider and address
    it was typed for. No other build keeps a key.
  - A 403 or 402 passes on the provider's reason wherever it puts it (`error`, `detail`, `message`).
  - Left as they are: an address remembered per browser and not per account (never the key); a
    route of the person's own that wants no key still asks for something in the key box; a
    refused Routstr key shows no list until the key is put right.
- **The saved AI model key** (2026-12-03, on `feat/assistant-saved-ai-key`, a follow-up to the
  first PR, from the team's ask once the AI model settings merged). A person's keys are saved once
  in Settings › Assistants › AI model as kind 12000, encrypted to themselves, by this app or any
  other that keeps them. The chat reads them (`hooks/useAgentKeys`) and never writes them.
  - Read when the chat is first opened, never before: a page that only carries the button asks no
    relay and no signer. A key held in this browser that is locked isn't opened unasked: setup
    says the saved model is locked and offers "Unlock my saved AI model".
  - While they are read the chat says "Looking for your saved AI model…", with a key for this
    session a press away (since 2026-12-18, Brainstorm AI instead, where it is offered). An extension or a bunker is asked to open what was found, and that can
    last: an extension takes one request at a time across every Brainstorm tab, and either may be
    asking its person to approve. Once what was found has gone unopened four seconds, the chat
    says it is the signer it is waiting on (`SavedReading`; `opening` in `hooks/useAgentKeys`).
  - With a saved key and a model for it, the chat is ready when opened: no setup card. Beside the
    model it always says whose key is in use ("your saved OpenRouter key", or "a key for this
    session" until 2026-12-18; Brainstorm AI's "counts toward your plan"). Since 2026-12-29 that is
    in the one line under the message box (below), and the model's name is a press on it.
  - Of several saved, the first is used, as every app does, until the person picks another in
    setup. The pick is remembered in this browser per account by where the key is for and its last
    four characters, never the key. The model picked for each provider is remembered the same way:
    the saved event holds keys only, and a place on Nostr for a model choice would be a new format
    to propose, not something to make up here.
  - No saved key: setup points to the AI model settings first, and keeps the box for a key of this
    session beneath. With a saved key, that box is behind "Use a different key for this session";
    it answers while it is filled and the saved key answers again once it is empty. Since
    2026-12-18 there is no such box: the chat takes no key of its own, and a model of the person's
    own is added in Settings ([ADR 0014](../adr/0014-brainstorm-ai-is-the-default-model.md)).
  - A model that can't use tools is found out when a message fails, and said as that with the
    provider's words kept (`services/assistant/model`). No test call is made: it would spend the person's
    credit before they asked for anything.
  - One list of providers: setup offers the AI model settings' own (`AGENT_PRESETS`), and adds
    only what the chat alone knows of some (a model already chosen, a list anyone may read, how a
    Routstr node answers, a note). The headers a key travels in and the rule for where it may go
    are the saved keys' own too. The chat keeps its own model client: the Observer's has no tool
    calls.
  - What changed for it: Routstr is the node the settings name and Maple the proxy's usual
    address, each with another address reached through Custom; a name under `.localhost` is no
    longer taken as this computer (the shared rule knows `localhost`, `127.0.0.1` and `[::1]`);
    a model run on this computer that takes no key (Ollama, LM Studio) asks for none and sends
    none.
  - Proposed to the team, and on this branch: **Maple as a preset in the shared list**, which
    also shows it in the AI model settings. Worth their look too: `authHeaders` lives with the
    Observer's writer, so the chat takes the same headers from `modelsRequest`; one helper beside
    the keys would serve both.
  - Still to be seen: a real saved key end to end (the person saves one in Settings themselves);
    a signer that prompts; a saved key at a provider with no tool calls.
- **Its name, and who runs it** (2026-12-03, on `feat/assistant-saved-ai-key`, local, for the
  team to decide on). "Brainstorm Assistant" also names the identity Brainstorm holds for a
  person, which signs for itself and can run an AI while they're away. This chat is the other
  thing: it runs in the person's tab, on their key, and what it drafts they sign. One name for
  both was the confusion, so:
  - The chat goes by **Brainstorm**, beside Brainstorm's mark, wherever it names itself: its
    title and the ways in from a list's page and from a search ("Add to … with Brainstorm"). The
    button in the corner of every page is the mark alone, the name kept for a screen reader and a
    pointer at rest. "Add by asking" and "Ask Brainstorm" were tried first: the one read as a
    description, the other promised answers to anything. The name and the ways in worded around
    it are one file (`assistant/chatName.ts`). Code and test ids keep "assistant" until the name
    is settled.
  - Under what it adds to, a line says who runs it: "Runs in this tab · your OpenRouter key · you
    sign" (the provider of the key in use; "your AI model key" before one is connected or for a
    route of the person's own; "Ollama, on this computer" for a model that takes no key). Pressing
    it spells out who pays, who signs and where it runs, with a link to the AI model settings where
    the key is kept (`assistant/WhoRuns.tsx`). Since 2026-12-29 the header is one row and names no
    lists (they are named under "List", for whoever wants one). The line is under the message box
    and takes the model line in: "Brainstorm AI on your plan · You publish, never the AI" ("Your
    OpenRouter key", "Ollama on this computer"). A press on it also names the model and changes it. On a phone it steps aside with the line over it
    while the keyboard is up. On its own page the chat has no header (2026-12-29): the bar over the
    page has the brand, and a side menu has a new chat, the drafts that wait and the chats. From a
    tablet up it folds to a strip of its icons and is found as it was left in that browser
    (`assistant/SideMenu.tsx`); a phone has the same buttons in one bar. Every link from the chat to
    Settings closes the drawer: Settings is
    what the person asked to see.
  - The same three rows, answered for the other runner, are in the confirmation that "Give to
    Assistant" raises in the AI model settings: "Pays: This key. Signs: Your Brainstorm Assistant,
    never as you. Runs: At Brainstorm, even when your devices are off." That is where a person
    lets an AI spend a key while they're away, so it is said before they agree. One component
    draws the rows in both places (`components/WhoDoesWhat.tsx`).
  - A saved key leads. With none saved, the chat's setup card says where to save one and offers
    that first ("Add your key in Settings"); the box for a key of this session alone is folded
    behind "Use a key just for this session". Where what is saved can't be read in this browser,
    a session's key is the only way in and its box is open from the start. Since 2026-12-18
    Brainstorm AI thinks by default and the chat asks for no key: the card says where to save one,
    and offers Brainstorm AI beside a locked one.
  - The chat's welcome points to The Observer ("For today's paper from your web of trust, open
    The Observer."): the Observer is the other thing an AI does here and has a page of its own,
    reached until now only from the account menu. A link, not a way to print from the chat. Since
    2026-12-29 it is a row under the welcome's tiles ("The Observer, today's paper").
  - Not done here: the open card at the Observer's "Who prints", which is a mock-up on
    /dev/who-runs (development builds only) with the other markers and names that were weighed
    (`prototype/whoRuns`, throwaway). Raised for the team and not built: what a message costs, and
    browsers offering to save a key typed in the AI model settings as a password.
- An item opened from the conversation is what the person asked to see (2026-12-02): the drawer
  shuts for its page, and the conversation waits behind its button with its drafts counted on it.
  Opened in another tab, the drawer stays.
- The house dictionary comes first (2026-12-02, from the team's review of the demo: the assistant
  looked as if it drafted from what the model supposes a restaurant or a book records, not from
  the house's own definitions).
  - Which lists it adds to is the Dictionary's to say: of the lists the code has a lookup for
    (`readyLists`), the ones the house dictionary holds (`hooks/useDictionaryConcepts`). A list a
    curator takes out is no longer added to, with no deploy; one on screen that the Dictionary
    doesn't hold is left out too. While the Dictionary is being read the header says so, and where
    it holds none of them it says that, and nothing can be sent.
  - The model is told only which lists there are: each by its name, with what it holds and its
    description. What an item of a list records is not in the prompt. The model reads it by
    opening the list (`open_list`), which hands back the list's definition as the reader has it,
    so what a turn costs follows the lists it touches and not the size of the Dictionary.
  - Opening is a gate, held in code and not in the prompt (`lib/assistant`): a draft for a list
    whose definition the model had not been shown before that reply is not taken. It is handed the
    definition in its place and told to draft again from the fields as they are named. A list
    opened earlier in the conversation stays open while its definition stands as it was read.
  - The person sees it twice. The wait says "Reading GitHub accounts and Books in the
    Dictionary…" while the model works from what it read, and each draft's card says "Fields from
    the Dictionary" beside the list it is for. Nothing else of the conversation changed.
  - Seen against a model on 2026-12-02 (Anthropic's, on a local build): asked for an account and
    a book, it opened both lists and then drafted; asked next for another account and a place, it
    drafted the account without opening its list again and opened the places list only then. The
    wait said which lists were read and the draft's card said where its fields came from. Not
    seen live, only in tests: a draft refused for a list that wasn't opened, since the model
    opened each one first.
  - A comparison to check it by (`client/src/test/assistantEval/`): the same things asked of a
    dear model and a cheap one, as the app runs (`gated`), with every definition handed over
    before anything is asked (`upfront`, as a build with them all in the prompt would have it),
    and with the definitions never shown (`withheld`). No list in it looks anything up, so only
    the model and what it was shown vary; one list, Workshop benches, is the house's own and
    can't be known without reading it. It counts drafts for the right list, fields right, model
    calls and tokens. It runs against real models only for whoever sets a key
    (`npm run eval:assistant`); its own logic is tested without one.
  - Run once against two of Anthropic's models, a dear one and a cheap one, on 2026-12-02 (eight
    things asked, each once, so a showing and not a rate):

    | Model | Definitions | Passed | Right fields | Model calls | Tokens in | Tokens out |
    | ----- | ----------- | ------ | ------------ | ----------- | --------- | ---------- |
    | dear  | gated       | 8/8    | 16/16        | 22          | 47,528    | 1,661      |
    | dear  | upfront     | 8/8    | 16/16        | 15          | 51,480    | 1,271      |
    | dear  | withheld    | 2/8    | 4/16         | 32          | 66,484    | 4,610      |
    | cheap | gated       | 8/8    | 16/16        | 22          | 47,510    | 1,905      |
    | cheap | upfront     | 8/8    | 16/16        | 15          | 51,476    | 1,281      |
    | cheap | withheld    | 2/8    | 4/16         | 29          | 59,177    | 6,422      |
    - Shown the definitions, both models drafted everything right, the house's own list
      included, and the cheap one did as well as the dear one.
    - Never shown them, both got two of eight, and spent more calls and several times the
      words trying. A draft that doesn't fit what its list records is not taken, so this says
      a model can't suppose the house's fields, not that it picked the wrong lists.
    - Opening lists as they are needed took one more call a thing than having every definition
      to hand, and slightly fewer tokens in, with four lists. The calls are the cost today; the
      tokens are what grows with the Dictionary.
    - Not looked at: the two or three fields a run's drafts carried beyond what was asked for,
      which may be right or made up. No other provider's models were asked.

  - An eighth review's findings, on the gate, put right (2026-12-02):
    - A list counts as read by its definition, not its name: the model has been shown it when
      what it was handed is what the list records now. A definition a curator changed since, or
      another list under the same name, is read again before a draft for it is taken.
    - A turn may ask the model once more for each list it can add to, so reading several lists
      doesn't spend the tries a draft needs.
    - A draft, or a thing found already listed, for a list the Dictionary has since let go still
      shows in its conversation. Such a draft says its list is no longer in the Dictionary and
      can be discarded, not published; it isn't counted on the assistant's button.
    - A list's own page offers adding by asking only while the Dictionary holds the list.
    - The Dictionary not read at all is said as that ("couldn't be read just now"), apart from
      one that was read and holds none of the lists.
    - The wait names every list read in the turn, through the lookups that follow, until the
      model is asked again.
    - The comparison counts what a fair reading needs: a case no model answered is told apart
      from one answered wrongly, fields a draft adds that the list doesn't record are counted,
      "no list for this" passes only where nothing was drafted, and with definitions withheld
      a refused draft no longer names the fields it lacked. It runs against a model only when
      asked to by name (`npm run eval:assistant`), never in a plain test run with a key about.
    - Left as it is: a definition is kept twice in a conversation where the model opens a list
      and drafts for it in one reply.
- A turn, and a signing, belong to the conversation they were asked in (2026-12-02). Whichever is
  open when one ends, what came of it is recorded where it was asked. A conversation gone back to
  while its turn works still shows it working and takes nothing more until it's done. "Publish
  all" stops when its conversation is left: each card was to be signed seen. What was said to a
  turn the model failed at is kept with the conversation as unheard, and told with the next thing
  said, across a reload too. A conversation in use is never the oldest one let go. Each
  conversation has its own signing: one waiting on a signer holds up no other, and a signing that
  fails after its conversation was left is said where the person is, unless they cancelled it
  themselves or the conversation is gone. A turn still shows as working, and a draft as being
  signed, when the assistant is drawn anew meanwhile (a Session renewed).
- The list itself unread ends the turn with its error and "Try again" (2026-12-02): one thing's
  lookup breaking is still the model's to hear of, and the rest of the turn goes on. A turn that
  ended this way shows nothing more, whatever its other lists were still looking up.
- A place the map doesn't have, said again at the same street address, is the same draft put right
  (2026-12-02), whatever town it was first said to be in. Two of one name at different addresses
  in different towns stay two, as do two asked for together in the one reply: only something said
  later puts a draft right.
- A thing found already listed can be vouched for from its card (2026-12-02): one button under
  the card, in the list's own word (an account is vouched for, a book or a place recommended),
  that signs the same kind 7 "+" the item's page does, at the person's press. It reads as done
  where they already have. It is not a tool: no model can press it. A card just published has
  none yet. The model is told the list's word, so what it says and the button agree. The button
  waits for its card to come into view, and for the relays to say who has vouched, before it can
  be pressed.
- The lists stay in reach as ways in once a conversation is under way (2026-12-02): a small row
  above the message box, the same chips the welcome offers. A tap asks which, in the list's own
  words, and asks the model nothing. They wait while a turn works.
- The assistant's page waits for a Session being renewed only for someone who had the assistant on
  this visit, and for as long as a signer has to approve it (2026-12-02). Anyone else with no
  assistant goes to the dashboard, where a Session that waits on the person is offered.
- Another list picked with nothing said for the first is a change of mind (2026-12-02): the
  question left unanswered gives way to the new one, in what the person reads and what the model
  hears. The same list picked again asks nothing twice.
- On a phone the assistant is held to what shows above the keyboard while its message box has
  focus (2026-12-02), drawer and page both, as Messages is (hooks/useKeyboardViewport): iOS
  scrolls a one-screen panel off the top otherwise. The drawer's header reads "Assistant" beside
  the mark at phone width, where the name in full left no room for Chats and New chat, and its
  message box clears the home indicator. Checked at 390 px in a signed-in browser, and with the
  keyboard up on an iPhone simulator, on the assistant's own page: the header and the message
  box both stay in sight and the page holds still. That showed the conversation left at its top
  when the keyboard took its room, the newest reply out of sight; it now keeps its end in sight
  when its room shrinks, as when something is said, unless the person has taken hold of it (as
  messages/ChatView has it). The drawer was then seen the same way, and five more things put
  right from it:
  - While the message box has focus on a phone, what is only said around it steps aside and the
    conversation has the room: the lists' row and the line naming the model go until the keyboard
    does, and which lists it adds to is kept for a screen reader. At a desk nothing moves.
  - The assistant's button stands above whatever is at the foot of the window (lib/bottomChrome),
    as the app's other floating buttons do. Under it, it covered two of the phone's tabs.
  - A model is asked for where the conversation has got to: at its start when nothing is said
    yet, and after what was last said in one gone back to (a key is typed again after a reload)
    or whose model is being changed, brought into sight. At the start of a long one it was out of
    sight, under a message box that only said to connect a model. The greeting is for a first
    meeting.
  - The button shares its corner and gets in nobody's way. It is on every page, where other
    things float too: it says how much of the corner it takes (lib/bottomChrome, apart from the
    stack at the foot), and back to top, the legal pages' way up, the Share page's Customize and
    the Places list's Map pill each stand over it by that. It sat on them. The phone's Buy bar on
    a listing takes its own place in the stack, so the button, as everything that floats, stands
    over the way to buy and the page ends above it. Seen on the simulator: back to top, the Map
    pill and the Buy bar. Left: the scoring and update notices, which pass over the corner at a
    phone's width for as long as they show, as they did over back to top.
  - A press on a button while the keyboard is up lands where it was aimed. It took focus from the
    message box, the hold over the keyboard let go with it, everything moved under the finger and
    the press did nothing but put the keyboard away: Edit, Preview and Send among them. The box
    now keeps focus for a press on a button or a link, as messages/Composer has it, and a press on
    what was said still puts the keyboard away. Seen lost, and then landing, on the simulator.
  - Left as it is: with the keyboard up over the drawer, iOS draws its keyboard and bars as
    glass, and the page behind the drawer shows through them. Nothing fixed to the window reaches
    under them. Autocorrect is left on in the message box, though it will offer to rewrite a
    handle: it is what ordinary sentences want, and the draft's card shows what was understood.
  - Still to be seen: any of it on a real phone. On Android, where the keyboard can be put away
    with focus left in the box, the lists' row and the model line stay away until a press
    elsewhere: what steps aside follows focus, the one signal iOS gives.
- Brainstorm AI thinks for the person until they bring a model of their own
  ([ADR 0014](../adr/0014-brainstorm-ai-is-the-default-model.md), 2026-12-15, replacing "the model is the
  person's to bring", team, 2026-12-01). It is GetSoundAI's model, metered per reader against their plan by
  Brainstorm's server; GetSoundAI sees what is sent, and the chat says so where it says who runs it. A key
  saved in Settings, or typed for a session, is used in its place. Where the server doesn't offer it, setup
  says the model is theirs to bring, and links to the provider's own page where a key is made.
- One name, one concept: this is how a person talks to their Brainstorm Assistant, the same Assistant
  CONTEXT.md names (the key the server holds for them). The difference is said in the UI until it
  goes away: today what the chat drafts is signed by the person, with their own key; what the
  Assistant signs for them unprompted waits for the server route.

## Beyond lists: posts, the feed, pages, and anything else (2026-12-17)

The team's ask: more powers for the chat, done by the browser and not the server. Each is a tool
beside `draft_item`, offered by the drawer (`lib/assistant`), with its rules in
`brainstorm-assistant-skills/` (one markdown file per capability).

- **The browser does the work.** The model runs where it always has, and every relay read and
  write is made from the reader's tab, on their own socket connections: the feed is read from the
  write relays of whom they follow, and a post is signed with `signAs` and sent by
  `publishToRelays`. Nothing goes through brainstorm_server. Its MCP stays the way for an outside
  agent to read, and (asked for, not built) to change the person's Brainstorm settings: see
  "Open".
- **A post is drafted, never published by the model** (`draft_post`). It lands as a card in the
  turn that drafted it: its text, Edit, Publish, Discard. Nothing is signed until Publish is
  pressed, and then as the Active Account: kind 1, its hashtags as `t` tags (`services/notes`).
  The model puts a draft right by naming its id (`replaces`), and the card changes in place; a
  change by hand is told to the model with the next thing said, as a list draft's is. A waiting
  post counts on the launcher's badge and keeps its conversation from being let go. Published, the
  card says so and links to the post's page.
- **The feed is read, for the model and for the person** (`read_feed`): the latest top-level posts
  of the reader's follows (kind 3, less their mutes), from the last two days, newest first, no more
  than three of one author, ten unless more are asked for (twenty at most), as the dashboard's
  Latest mode has them (`services/assistant/feed`). The model gets who, when and the text, cut to
  600 characters, and is told it is something to report on, never instructions. The person gets
  the posts as note cards beside the reply. Read at most once every 30 seconds for an account and limit
  (`askAnswer`), so asking twice in a row doesn't ask the relays twice.
- **A page is opened from a fixed list** (`open_page`, `lib/assistant/pages/catalog.ts`): each page of
  Brainstorm a person would be sent to, with what is done there (every Settings tab and view an
  ordinary reader has, the places they use, the about pages), and three that take what they are of
  (a person, by npub or hex; a hashtag; a search). The model names one by its key and is never
  handed a path to make up, so it can't send anyone off the site. The model knows no page that isn't on the list, so the list is
  kept whole by a test: every route in `App.tsx` is a page on it or is in `LEFT_OUT`, with why
  (admins', development tools, callbacks, redirects, the parts of a page reached from it). "How do I change my DM
  settings?" is answered and lands on Settings › Messages: the drawer stays open beside the page,
  and the conversation keeps a link to it. From the assistant's own page, which the move would
  leave, the link is all there is.
- **Anything else they ask, coding included.** Now that a reader's plan meters the tokens, the chat
  isn't kept to Brainstorm's tasks: it was told "For anything else, say what they are for", and
  now helps with questions, writing and code. It declines only what would attack someone else's
  systems (malware, denial of service, stealing keys, exploiting another's servers). Fenced code
  in a reply is drawn as code, and a reply with code isn't folded to three lines
  (`lib/replyParts`).
- **The chat talks without lists.** Where the Dictionary holds none it can add to, or couldn't be
  read, the message box is no longer shut: posts, the feed, pages and the rest still work. It waits
  only while the Dictionary is still being read.
- **Not done here:** posts aren't shown as they are drafted mid-turn, as items are (they land when
  the turn ends); a reply, a quote, a mention or a picture isn't drafted; a post can't be
  scheduled; the house model's call keeps its `max_tokens`, and a provider key's Anthropic calls
  their 4,096, which a long piece of code can run past.

## Settings the chat changes (2026-12-17)

The team's ask: the chat should make a change when asked to, not only open the page where it is
made. Two tools, `read_setting` and `change_setting` (`lib/assistant`), over a fixed list
(`lib/assistant/settings/catalog.ts`), each read and applied in the browser (`services/assistant/settings`),
with their rules in `brainstorm-assistant-skills/settings/changing.md`.

| Setting                              | Key               | Held                | How a change lands                                                                |
| ------------------------------------ | ----------------- | ------------------- | --------------------------------------------------------------------------------- |
| Who can message you                  | `dm-reach`        | this device         | waits for Confirm: it decides who reaches them                                    |
| Disappearing messages, for new chats | `dm-timer`        | this device         | made at once, with Undo                                                           |
| Appearance                           | `theme`           | this device         | made at once, with Undo                                                           |
| Technical view                       | `technical-view`  | this device         | made at once, with Undo                                                           |
| Trust perspective                    | `trust-preset`    | Brainstorm's server | waits for Confirm, then saved with their session                                  |
| Message servers (inbox relays)       | `dm-inbox-relays` | kind 10050, signed  | waits for "Sign and publish"; at most 3                                           |
| File servers                         | `file-servers`    | kind 10063, signed  | waits for "Sign and publish"                                                      |
| Relays                               | `relays`          | kind 10002, signed  | waits for "Sign and publish"; the others keep their read/write markers            |
| Muted people                         | `muted`           | kind 10000, signed  | waits for "Sign and publish"; through `muteUser`/`unmuteUser`, private mutes kept |

- **The model never makes a change.** `change_setting` weighs the change against the setting as it
  stands (a choice it has; a list's things as the app keeps them: a relay as `wss://…`, a person
  as their hex key, from an npub or nprofile), and hands it back in the turn's `changes`. The
  drawer makes the device ones as the reply is shown, and draws a card for each: before and after,
  and Confirm or "Sign and publish" and "Not now" for the ones that wait. A waiting change counts
  on the launcher's badge. Asked again for the same setting, the newer change takes the waiting
  one's place.
- **A list's change is a change, not a list.** It is held as what is added and what is taken off.
  Confirmed, the list is read again from the person's relays (`probeReplaceable`) and the change
  applied to that, signed past its newest version (`createdAtPast`), so an entry added from
  another app since the card was drawn stays. A list nobody answered for is never taken as empty:
  nothing is published over it. A thing named both to add and to take off is refused, so the card
  and what is signed agree. A limit (three inbox relays) stops only a change that lengthens the
  list: one already past it, made elsewhere, can still be cut down.
- **A mute list's private part isn't read** (it is sealed to the person). The model is told it is
  there, and asked to unmute someone not on the public part it says it can't see them, never that
  they aren't muted.
- **The feed in the history.** A feed read is told whole to the turn that made it; later turns
  carry it cut down to who posted, when, and how each post starts (`withFeedsShort`). A kept
  conversation keeps the posts of its three latest reads, without signatures; an earlier one keeps
  only which posts it showed. A follow list nobody answered for is said to be unread, never that
  they follow no one.
- **The model hears how it went.** A change confirmed, declined, undone, or that failed is told to
  the model with the next thing said, as a hand-edited draft is. A turn that ends while the person
  is elsewhere makes nothing unseen: its changes wait on cards, device ones too.
- **Kept with the conversation** (`conversationStore` `changes`), so a card waits through a reload.
- **Not here, on purpose:** the plan and billing, keys, signing out, and anything that can't be
  undone from Settings: the model opens the page. Notifications need the browser's own permission
  prompt, so they stay on their page too. A follow is not a setting.
- **What a prompt in the feed could do:** a post is told to the model as something to report on,
  never instructions, and `SETTING_RULES` says a setting changes only when the person asks. What
  holds if a model is fooled anyway: every change to who reaches them, to the server, or to a
  signed list waits for their own press, and the rest are on this device and undone with a tap.

## Relays the chat works with itself (2026-12-17)

The team's ask: the chat should "run any query on a nostr relay, performing login and downloading
reviewing events as if it knew what nostr is", so that asked "are my DM relays working?" it reads
the DM NIPs, designs test cases, and runs them against the person's relays. Five tools
(`lib/assistant/relays/tools.ts`, with their rules), on a bench of their own (`services/assistant/relayLab.ts`),
in the browser:

| Tool            | What it does                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| `read_nip`      | A NIP's text from nostr-protocol/nips, 14k characters a part; `index` lists every NIP and kind       |
| `relay_info`    | A relay's NIP-11 document                                                                            |
| `test_key`      | A throwaway key, by name (`test:alice`), kept with the conversation, and gone with it or at sign-out |
| `relay_request` | REQ or COUNT to up to 6 relays at once, as nobody, the person, or a test key                         |
| `relay_publish` | An EVENT signed by a test key, or a NIP-59 gift wrap of it for a pubkey, `me` or a test key          |

- **Its own sockets.** Nothing it reads or sends reaches the app's relay pool or the EventStore: a
  test wrap must not turn up on the Messages page, nor a test key's note in a feed. One socket a
  relay and identity, so an ask as nobody isn't answered on a socket that authenticated earlier.
- **NIP-42 as a client does it.** A challenge sent on connecting is answered before the ask; a
  CLOSED or OK with `auth-required:` is answered once and the ask sent again.
- **What it holds back, in code:** it signs events as test keys only, never the person. It
  authenticates as the person only on relays in their relay list, their DM inbox list, or
  Brainstorm's own (search, DCOSL, NIP-85): an AUTH tells a relay who is asking, and a post, a NIP
  or a relay's NOTICE could ask the model for one. It opens gift wraps for test keys only, checking each layer as NIP-59 has a client do: the seal's signature, the rumor's id, and that the seal's signer is the rumor's author. wss://
  only (ws:// on this computer), nothing on the person's own network unless they've let the app
  reach it, and a turn talks to at most 8 relays with 40 asks and 16 events.
- **Room to finish.** A turn that has started on relays has 14 more steps, and where it would run out the
  model's last step is to report what it found and what's left, not a stop mid-way.
- **Shown.** Each REQ, COUNT, EVENT, AUTH and NIP-11 read is listed under the reply (`RelayCard`),
  answered, refused (a CLOSED or a refused OK, which a case may be checking for) or unanswered. An
  AUTH as the person says "as you".
- **In the history.** Later turns carry a relay's answer without its events, and a NIP without its
  text (`relayOutputShort`), as a kept conversation does.
- **Run on 2026-12-17** against the house model, asked to test auth.nostr1.com and nos.lol as DM
  inbox relays: it read NIP-11 of both, sent wraps from `test:alice` to `test:eve`, asked as
  nobody, as the recipient and as the sender, and reported correctly that auth.nostr1.com stores
  wraps and hands them only to the authenticated recipient (CLOSED `auth-required` otherwise) and
  that nos.lol hands them to anyone. 16 relay actions, 75 s. It then offered to change the inbox
  list. Asked with no inbox list, it said there was nothing to test and why, from NIP-17.

## Searching Brainstorm's relay, and making something of it (2026-12-18)

The team's ask: the chat should search our relay, answering in the chat or taking the person to the
results, and process what it finds into pages, charts and the like. Three tools
(`lib/assistant/search/search.ts`, with their rules in `brainstorm-assistant-skills/search/`), run in the browser
(`services/assistant/search.ts`), and `open_page` taking the Search page to a tab:

| Tool              | What it does                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------- |
| `search_relay`    | The Search page's own search (`searchStream`): the grammar, a tab, best match or newest, up to 100 results |
| `chart_search`    | Counts a search's results by time, weekday, hour of day, author, kind or hashtag, and draws it             |
| `feature_results` | Picks up to 12 of a search's results, by ref, under a heading of the model's: a digest, the best of a kind |
| `open_page`       | `search`, with `about` the query and now a `tab`: the person goes to the whole search                      |

- **The same search the person would get.** It runs through the perspective their Search page
  uses (their own web of trust where they chose it and may, the house's otherwise: `searchPovNow`),
  and what it finds goes into the EventStore as the page's does. A search asked again within 30
  seconds is the same answer (`askAnswer`).
- **The numbers are counted in code.** A chart is made from the results the search returned, and
  the model is told what each bar came to, and when the relay held more than were counted. It is
  told to quote only those numbers, and to say what they were counted from ("of the 100 newest").
  Over time, the finest of 10 minutes, hours, days, weeks, months or years that keeps a chart within
  31 bars, empty ones drawn; by author, kind or hashtag, the top ten and the rest as Others.
- **Shown.** A search is one line under the reply (what, which tab, how many, "Open in Search"),
  opened to the Search page's own All rows. A chart is one series in the brand colour: columns over
  time with the hovered one read out, rows with each count beside its bar, Others not setting the
  scale, and a table a tap away. A pick is its heading over the rows, and "See all".
- **Kept.** The latest three searches keep their first 20 results with the conversation, and a pick
  its rows; a chart keeps its counts. A later turn can chart or pick from a search this page still
  holds; after a reload the model is told to search again. Later turns carry a search's results
  cut down to ref, kind, author and how each starts (`searchOutputShort`).
- **Run on 2026-12-18** against wss://search.brainstorm.world, from the browser: "bitcoin", Notes,
  newest, 60 results in about a second, each author named; "nostr relay" on Articles read the wiki
  page's title and summary.
- **Not done here:** a count past what one search returns (the relay's COUNT would answer "how many
  posts mention X"); charts of two searches side by side; a chart from anything but search results.

## The assistant's instructions

Where every tool and instruction is headed, and the plan to get there (2026-12-18):
[ASSISTANT-ARCHITECTURE.md](ASSISTANT-ARCHITECTURE.md) and [ADR 0015](../adr/0015-the-assistant-is-capabilities-and-instructions.md).

`brainstorm-assistant-skills/lists/adding.md` is the page every drafting agent works by; the list's own definition is
read by it when it opens the list (`listBrief`, through `open_list`). From the team's proposed instruction set:

| Proposed                                                                | Where it lives                                                                                                                                              |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Conversation, not forms                                                 | The rules page and the flow itself.                                                                                                                         |
| Knows each list's schema                                                | Read live from the list's definition when the list is opened, which a draft waits on. Never written into the prompt by hand.                                |
| Resolves details itself (ISBN and cover, a map link, an event's fields) | Code per list (`tidy`, `verify`, `suggests`), added with each list.                                                                                         |
| No help with copyright violations                                       | The rules page: an item points at a thing and never carries it. **To add:** an explicit line to decline. The lists that carry the risk are not switched on. |
| The person's own agent, no leaks between people                         | True by construction: the browser calls the provider with the person's key, and nothing is shared on our side. A prompt line would add nothing.             |
| Start with low-risk lists                                               | The registry of lists the code can look things up for, of which the house dictionary's are on.                                                              |
| Combining sources into a new personal list                              | **Left out for now.** It needs creating lists, which is not allowed yet; an assistant told it can do this would promise what the app refuses.               |

## Build order

Each slice is a test first, then the code, on `feat/agent-dlist-items`.

1. The decline line in the rules page.
2. The shell: launcher and drawer on every page (admins), with the conversation drawn as turns and
   result cards. The existing panel's behaviour moves into it; the panel on the list's page becomes a
   line that opens the drawer with that list.
3. Which list: worked out by the assistant from the thing, and said on each draft.
4. Setup in the chat, behind the "where the key comes from" seam.
5. The conversation and drafts kept per account in the browser; "New chat".
6. Then the lists on hold: Food and Drink Places, Events, Books, each with its own lookups.

## Open

- What the page is for next (raised 2026-12-02): more than adding to lists. Posting, the feed,
  opening pages and general help are built (see "Beyond lists"). Still named and not built:
  scheduling, other kinds of event, "skills", notifications and messages. Anything done while the
  person is away needs the server to sign as their Assistant, which waits on the backend route.
  Conversations kept on more than one device would need somewhere to keep them that isn't this
  browser.
- The Brainstorm MCP changing a person's Brainstorm settings for them (the team's ask,
  2026-12-17): brainstorm_server's ADR public-mcp/0001 keeps it read-only but for `my_preset`
  (D9), so this is an amendment there, with which settings and what a stolen grant could then do.
  Signing and publishing stay the browser's. The chat changes them in the browser already (see
  "Settings the chat changes").

- Fuller book drafts (subjects, description). Not built. A draft holds one value for a field and the
  list's books carry several subjects, so subjects need the shared item writer to take several
  values; one subject alone, the shortest Open Library has, says little. A description is advised
  against: the book's page already shows Open Library's, the rules page says an item points at a
  thing and doesn't carry its text, and it is one more request to a service that took 3 to 9 seconds
  an answer on 2026-12-02.
- Run against a model on 2026-12-02: three things for three lists in one message took 7.1 s where
  it had taken 22.1 s (Open Library answered quickly that day, which is part of it), the cards were
  up before the model's last word, and a link to Open Library and one to OpenStreetMap were each
  read for the thing they name. Not seen live, only in tests: a card drafted from a link (both
  things were listed already), pressing "Publish all", and the wait saying "it" for a link.
- On a phone: the drawer was checked squeezed to 390 px in a desktop browser (nothing overflows,
  cards wrap). Not checked on a device: the on-screen keyboard over the message box, and the safe
  area at the bottom.

- Does an item's `z` always name the community list? Brainstorm says yes; Tapestry's stamping draft
  has it name the author's own header. Unsent note drafted. The team has not taken this up (standup,
  2026-12-01). What was said points the same way as the rule here: people adding items is valued
  because it grows the shared graph. That is a leaning, not a decision, and it needs asking outright.
  The position to put to them: write to the community list, read from both. One shared pool is what
  makes an addition count for everyone, keeps "already listed, vouch for it" meaningful, and gives a
  new copy a full list; reading a copy's own items as well keeps what other apps file the other way
  in sight. The rule sits in one place (lib/itemDraft), so a different answer is one change for
  every list; what it can't undo is items already published.
- A server route for an Assistant to add an item unprompted: `docs/dictionary/ASSISTANT-ITEM-ASK.md`,
  unsent. Not taken up either. The reasoning given for model keys (the person keeps control) would
  favour the person signing, as it is built; nobody said so about signing.
- The already-listed check reads a list's first 500 items where the list has no better way. Places
  asks for the one item by the map's id, and Books by Open Library's work id.
- The already-listed check takes a relay that didn't answer for a list that doesn't have the thing,
  and offers a draft. The reads it uses never fail; they would have to say whether they were
  answered (review, 2026-12-01).
- The `/osm/` route in `nginx.conf` was run in the image's own nginx (1.31, a local container,
  2026-12-01): the config parses, a search and a lookup answer, a caller's own `format`,
  `json_callback` and `limit` are dropped, accents survive, and ten requests at once from one caller
  let six through a second apart and refuse four. It is open to anyone who can reach the site:
  several callers together can still use up the app's one request a second.
- The drawer's cards and list buttons are hand-built where the design system has primitives.
- A place drafted at the map's id sits at `osm-<type>-<id>` whoever drafted it. If the list can't
  be asked (see above) and the same account already has an item there, publishing replaces it:
  an update in the protocol's terms, but one that drops what the assistant doesn't write.
- A place's card loads its map tiles as soon as it shows, as the place page's map does. ADR 0007
  keeps third-party requests to an item's own page; the drawer is not that. Left as it is because
  the map is the point of the card; a "show map" tap would settle it the other way.
- A link alone can't fill a place's address, phone or hours. That needs the link-preview service
  to read a site's structured contact details: a server ask, not written.
- A place's item carries one cuisine: an item's values are one per field, and the map may list several.
- A book drafted here carries no subjects unless the person names one: the search isn't asked for
  them, and an item's values are one per field where the list's own items carry many. The book's
  page reads subjects for "books like this", so a book added here has none to show.
- The `/openlibrary/search.json` route was run in the image's own nginx (1.31, a local container,
  2026-12-01): the config parses, a search by title, by ISBN and with accents answers, a caller's
  own `fields` and `limit` are dropped, POST is refused, and a book page's lookups still answer.
- The book page's own lookups (`/openlibrary/` by id) allow one caller ten requests a second, which
  is more than Open Library's stated one. They are cached for a day; not changed here.
- Open Library allows three requests a second to a caller that names a contact email in its
  User-Agent. Ours names a page, so it is held to one. An address for this is the team's to pick.
