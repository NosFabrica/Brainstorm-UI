# Brainstorm Assistant skills

What the chat in Brainstorm is taught, one action a file: how to draft a post, read a feed, add to a list.
The chat reads a skill when what the person said calls for it, and drafts; the person publishes.

These are for the chat inside the app. Skills for coding agents are elsewhere: `skills/`, `.agents/skills/`
and `.claude/skills/`.

## Adding one

One markdown file, `<area>/<name>.md`. The area is a capability's id (`posts`, `lists`, `search`, …) or `core`.
The format, when a skill is told, and how it is tested are in
[docs/agents/assistant-instructions.md](../docs/agents/assistant-instructions.md), which calls them instructions,
as the code does.

- **One action a file, about 1,000 tokens at most** (4,000 characters). The build refuses a longer one: split it.
- **Say what a model can't know**: the event kind, what to ask the person, what makes a good draft. For a
  protocol's details, have it read the NIP (`read_nip`), so no copy goes stale.
- **What must never happen is code, not a skill.** Who signs, which relay an event goes to and which kinds are
  switched on are held by the capability
  ([docs/agents/assistant-capabilities.md](../docs/agents/assistant-capabilities.md)). A skill can't do more than its tools can.
- **Something a person picks to do has a line in the `/` menu**: `slash`, `title`, `hint`, and `prompt` or `says` in
  its front matter. Picked, it is a tag in the message box, and is told whole. The menu is made from these files.
  Give it a picture of its own in `SlashMenu.tsx`: what the app already draws for the same thing, never a sparkle.
- **Ships with the questions that find it** (`asks`), and with an eval case that names it.

## Where this is going

This place is provisional. Skills may later sit beside brainstorm_server's MCP, or in shared knowledge, and are
kept as plain files so they can move.
