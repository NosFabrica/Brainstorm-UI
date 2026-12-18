# The Assistant is capabilities and instructions, and instructions are read on demand

**Status:** proposed, 2026-12-18. The review and the plan behind it:
[ASSISTANT-ARCHITECTURE.md](../assistant/ASSISTANT-ARCHITECTURE.md).

The Assistant's chat has 15 tools and 8 blocks of rules, and every model call carries all of them:
about 31k characters before the conversation, recorded in `client/src/lib/addAgent.prompt.snapshot.md`.
Thousands of instructions are coming, most of them instructions and not new actions. Carried that
way, the prompt would grow with the catalog, and the model would get worse before it got expensive.
The lists already avoid this: the model is told their names and reads a list's fields when it opens
one. The capabilities added since don't.

## Decisions

- **Three parts, kept apart.** Capabilities are tools and the code that runs them: dozens, in
  TypeScript. Guarantees are what must never happen (nothing published without the person, an AUTH
  as them only on their own relays, numbers counted in code): held by the capabilities' code, never
  by prose. Instructions are when and how to use the tools: thousands, as data. Because the
  guarantees are in code, an instruction can't widen what the Assistant can do.
- **One module per capability, in the app's layers.** `lib/assistant/<capability>` holds its tools,
  its instructions and the code that runs a call, against a port; `services/assistant/<capability>`
  holds the browser's side of the port; `components/items/assistant/<capability>` its cards. The loop
  (`lib/assistant/turn.ts`) is generic, and the lists are a capability like the others.
- **A Proposal is what waits on the person**: an item's draft, a post's draft, a setting change to
  confirm. One life for all of them, whichever capability made one.
- **Instructions are files, checked when the app is built.** One markdown file each, with an id, an
  area, a summary, the tools it needs (it is sent only with them) and the questions it is for. The
  build refuses an id twice, a tool that doesn't exist, or a link that doesn't resolve.
- **They are read on demand.** Every call carries the core, the tools, and the areas' names. Before
  a turn's first call, the instructions most likely to apply are found in the browser and sent as
  summaries; the model reads one whole when it needs it. What is the same for everyone goes first in
  the prompt, what is per person or per turn last.
- **An instruction earns its place.** It tells the model something it can't know (Brainstorm's own
  facts), or changes what it would do anyway (this chat's ways, where models are reliably wrong). The
  evidence is an eval case that does worse with the instruction withheld; one that does as well
  without it goes. Every instruction ships with the questions that find it, and those are tested
  without a model.
- **The refactor keeps behavior until it means to change it.** The characterisation test records
  what the model is told; the moves that only reorganize keep it byte for byte, and the PRs that cut
  the prompt change it in review, with the evals run before and after.

## Not decided

Who may write instructions beyond the team (published on Nostr and curated by trust is the estate's
way, and safe only from trusted keys); retrieval by meaning rather than keywords; and whether
brainstorm_server's MCP reads the same instructions.
