# The Assistant is capabilities and instructions, and instructions are read on demand

**Status:** accepted, 2026-12-18. The review and the plan behind it:
[ASSISTANT-ARCHITECTURE.md](../assistant/ASSISTANT-ARCHITECTURE.md). How to follow it:
[assistant-capabilities.md](../agents/assistant-capabilities.md) and
[assistant-instructions.md](../agents/assistant-instructions.md).

The Assistant's chat has 15 tools and 8 blocks of rules, and every model call carries all of them:
about 31k characters before the conversation, recorded then in `client/src/lib/addAgent.prompt.snapshot.md` (now `lib/assistant/prompt.snapshot.md`).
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

## As built (2026-12-18)

All of the decisions above are in code, with three differences:

- The build checks each file's form and that ids are unique. That tools are real and that every area
  is a capability's runs in `npm test` (`instructions.test.ts`), because the tools exist only once the
  capabilities are opened. Links between instructions aren't checked: there are none yet.
- A Proposal's state is still held per kind by the drawer (an item, a post, a change), by key, apart
  from its entry. There's one word for it and one place that holds it, but no shared type yet.
- The keyword search finds what to tell the model before the first call; the model also has
  `find_instructions` and `read_instruction`. `open_page`'s catalog is now one `asked` instruction
  a page (`pages.<key>`), and the relay tools sit behind `work_with_relays`.

With everything on, a call carries 22,680 characters before the conversation, down from 30,868.
`read_setting`'s description (2,705) is now the largest catalog left. No eval has run against a model
yet. The cases are in place, and the withheld arm decides what is cut next.

## Amended (2026-12-22): the instructions have a folder of their own

The instruction files moved, unchanged, from `client/src/lib/assistant/instructions/<area>/` to
`brainstorm-assistant-skills/<area>/` at the top of the repo, apart from the skills coding agents read
(`skills/`, `.agents/skills/`, `.claude/skills/`). The code that checks, serves and finds them stays in
`lib/assistant/instructions/`. The place is provisional: whether they end up beside brainstorm_server's MCP
is still not decided. Each is one action, at most 4,000 characters, whenever it is told.
