# A screen is a program the chat writes, run in a sandbox that can only read

**Status:** accepted, 2026-12-23. Staging first (`FEATURES.chatScreens`).

People want their own algorithms: trending by zaps from people they trust, posts few have noticed, a digest of a topic.
Each could be a tool with options, and there would always be one more. So the chat writes a program
instead. The program reads Nostr, ranks or counts what it reads, and lays out posts, people, charts and text, with
controls the person changes without asking the model again.

The code is written by a model that reads strangers' posts, so it is treated as hostile: what it can do can't depend on
what it was told.

## Decisions

- **It runs in the browser, where the chat does.** Nothing runs on our servers, and reads go through the person's own
  connection and web of trust.
- **It runs with no origin and no network.** A hidden iframe (`sandbox="allow-scripts"`) loads
  `client/public/screen-frame.html`, whose Content-Security-Policy allows its own script by hash and a worker from a
  `blob:`, and no connection anywhere. The program runs in that worker. It has no page, storage, key, session or account
  to reach; it can only send messages out. The frame is a real file and not `srcdoc`, which would inherit the app's
  policy, and nginx serves it with its own headers.
- **The app answers a short list of reads, and nothing else** (`services/assistant/screens.ts`): search, events,
  follows, ranks, and who talked about what. The app picks the relays, refuses private kinds, and caps how many reads a
  run makes. There is no call that publishes, signs, changes a setting or opens a page. A list may offer what the person
  can do to it, by name; the card and the signing are the app's ([ADR 0017](0017-the-assistant-proposes-acts-and-the-person-signs.md)).
- **It describes a screen; the app draws it** (`lib/assistant/screens/view.ts`). Never HTML. A post is named by its id,
  and only one the run really read is shown, so a program can't put words in someone's mouth. Everything it describes is
  checked and cut to size, each block and the screen as a whole, since a screen is saved with its conversation.
- **It can't hang the app.** A program that stops answering is ended after 15 seconds, any run after two minutes, and so
  is one that floods the app with messages. What it says goes out as text, and the frame ends one that says anything
  else or too much, so the app never has to copy a huge object. Ending it removes the frame, and the worker with it.
- **The model sees what the person sees.** A run answers with what the screen shows, or with the error and its line, so
  the model can put its own program right before saying it is done.
- **The person keeps a screen, not the model.** Keep stores its program on this device, for this account.
  `/screens/:id` runs it again without a model. The program is always there to read.
- **A conversation keeps its screens, not every version of their programs.** Later turns are told each screen's id and
  title, and read a program back (`read_screen_program`) rather than carry it.
- **What a program can use is told once a conversation needs it.** One short tool, `work_with_screens`, stands for the
  rest until then, as with relays.

## Not decided

- **Programs asking the model**, to sort posts by mood or rewrite a digest at each run. It would spend the person's plan
  on every run, so it needs its own limit and their consent.
- **Sharing screens**, or keeping them across devices, as Nostr events. The sandbox is built for code nobody here wrote,
  but a shared program would also need a name, an author and a way to be trusted.

## Consequences

- `screen-frame.html`'s script is allowed by its hash in that file and again in `nginx.conf`. Changing it means changing
  both; `client/src/test/screenFrame.test.ts` fails otherwise.
- A new thing programs can read is a security decision: ask what a hostile program would do with it.
  `e2e/screen-sandbox.spec.ts` runs one that tries to get out.
- Widening what a program can show means a new block in `view.ts`, checked there and drawn by `ScreenBlocks.tsx`.
