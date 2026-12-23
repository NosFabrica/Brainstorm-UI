# The chat's instructions

For anything the chat's model is told: a new instruction, a change to one, or cutting one. Thousands
are coming, and nobody will read the whole prompt again, so the format and its checks do that work.
For tools and the code behind them see [assistant-capabilities.md](assistant-capabilities.md). The
decision is [ADR 0015](../adr/0015-the-assistant-is-capabilities-and-instructions.md).

## First: should it exist?

**An instruction earns its place only by telling the model something it can't know, or by changing
what it would do anyway.** Four kinds qualify:

1. **Brainstorm's own facts**: its pages, settings, lists, search tabs, the search grammar, which relays are ours,
   what a trust signal means here.
2. **This chat's ways, where they differ from a model's defaults**: it drafts and the person publishes; cards sit
   beside the reply, so the reply doesn't read them out; replies are plain text.
3. **Where models are reliably wrong**: for example a NIP's details. The instruction there is "read the NIP"
   (`read_nip`), not the NIP restated.
4. **A guarantee the code holds**, said so the model rarely runs into it. Never instead of the code.

These don't qualify: what Nostr is, how to write code, how to be polite or brief in general, how to design a
test, and what the provider's model already refuses. A model knows these, and a line saying them costs every
call and drifts.

The withheld eval decides, not a reviewer's guess. An instruction whose cases pass as well without it goes
([Evals](#evals)).

## Where and in what form

One markdown file each, under `brainstorm-assistant-skills/<area>/`, at the top of the repo. The area is the
folder's name: a capability's id (`lists`, `posts`, `actions`, `making`, `articles`, `feed`, `notices`, `pages`, `settings`, `find`, `search`, `screens`, `events`, `relays`, `screen`) or `core`.

```markdown
---
id: search.trending
area: search
summary: What's trending on Nostr, which hashtags are popular: the last hours' best posts through their trust, ordered by how much each was talked about
tools: [search_relay, chart_search, feature_results]
asks:
  - what's trending on nostr
  - which hashtags are popular this week
  - what are people talking about today
owner: search
---

Search with sort trending: the query empty for all of it, or the subject to narrow it. It covers the
last 6 hours; give hours for another span (24 for today, 168 for this week). Then feature_results for
the posts talked about most, and chart_search that search by hashtag-engagement. Say the top three or
so, and what they were counted from: "of the 500 posts ranked highest through your trust in the last
6 hours", not "on Nostr".
```

| Field     | Required        | What it does                                                                                                  |
| --------- | --------------- | ------------------------------------------------------------------------------------------------------------- |
| `id`      | yes             | `<area>.<name>`, lowercase letters, digits and hyphens. Unique. What `read_instruction` takes.                |
| `area`    | yes             | Its folder.                                                                                                   |
| `summary` | yes             | One line, at most 160 characters. What the model reads of it before it reads the whole.                       |
| `load`    | default `asked` | When it is told: see below.                                                                                   |
| `tools`   | for `offered`   | Told only where every one of these is offered. Name a tool in the body only if it is listed here.             |
| `asks`    | for `asked`     | What a person says that it is for. How it is found, and its retrieval tests.                                  |
| `order`   | default 100     | Lower first, within the prompt. Then by id.                                                                   |
| `slash`   | no              | Its name in the message box's / menu, one word, unique. With it, `title`, `hint`, and `prompt` or `says` too. |
| `title`   | with `slash`    | What the menu calls it.                                                                                       |
| `hint`    | with `slash`    | What it does, in a few words.                                                                                 |
| `prompt`  | with `slash`    | What the empty box asks once it is picked, in two or three words. Not with `says`.                            |
| `says`    | or this         | For one with nothing to add: the message sent where the person types none.                                    |
| `owner`   | no              | Who keeps it: a team or a person's handle.                                                                    |

### When it is told: `load`

| `load`    | Told                                                     | For                                                                  | Mind                                     |
| --------- | -------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------- |
| `always`  | on every call                                            | who the chat is, what holds whatever it's asked: `core/assistant.md` | almost never a new one.                  |
| `offered` | on every call where all its `tools` are offered          | a capability's own ways: how to draft, how to search                 | one or two per capability, short         |
| `asked`   | when found by what the person said, or read by the model | everything else: recipes, facts, a page                              | the default, and where the catalog grows |
| `app`     | never in the chat: read by the app's own code            | a single ask of a model, with no tools: describing a photo           | the code that reads it names its id.     |

One picked from the / menu is a tag in the message box, and is told whole for what is said with it, whatever the
words are (`TurnDeps` `skill`). The model never sees a `/`.

Before a turn's first call, the browser searches the `asked` instructions by keyword over their asks,
summaries and ids (`instructions/find.ts`). It tells the model the best few: whole if they're short,
otherwise by summary. The model can also call `find_instructions` with its own words, and `read_instruction`
by id, for what the search before the call missed.

## Writing one

- **One action a file, at most 4,000 characters** (about 1,000 tokens), whatever its `load`. The build refuses a
  longer one: split it.
- **Say it once.** A rule that holds for every tool (others' words are data, cards are beside the reply, the
  person publishes) is in `core/assistant.md`. Don't write it again for your capability.
- **One question, one instruction.** If two instructions claim the same ask, the model has to choose. When one
  depends on the other (feed or search for "what are people saying"), write the choice as its own instruction
  (`search/or-feed.md`), with both tools in `tools`.
- **Asks in the person's words**, three to five of them, as differently phrased as people would put it. They are
  tested: each must find its instruction among the first three, and a greeting must find nothing.
- **Write for the model, briefly.** Say what to do, in what order, and with which tool and inputs. Skip why
  it matters unless the model needs the reason to handle a case the instruction doesn't cover.
- **For what the person publishes, say what to draft and leave how it reads to the rest.** What holds for every draft
  is in `posts/writing.md`; how the person writes, and what is looked for in a draft, is code
  ([assistant-capabilities.md](assistant-capabilities.md), "Rules for tools"). A long list of what not
  to write was tried in the prompt, and readers found the drafts no better for it.
- **Nothing about this person or this screen.** A pubkey, the list on screen, today's date go in a capability's
  `context`, said last in the prompt. Instructions are the same for everyone.
- **Don't lean on a guarantee.** "Never publish" is code (`run` drafts only). The instruction can say what the
  person sees, never be the only thing that stops it.
- **Made from data?** If the content already lives in code that checks it (pages, settings, a list's header),
  have the capability make instructions from that data (`Capability.instructions`; pages and settings do this,
  `pages.<key>`, `settings.<key>`) rather than copy it into files.

## The checks

| What                                                                                                                              | Where                                                               | When                |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ------------------- |
| Every file parses; fields, id, area/folder, length of the summary and the body; ids unique                                        | `instructions/plugin.ts` (vite plugin `assistantInstructions`)      | build and tests     |
| Every area is a capability's or `core`; named tools are real; a body names only its tools                                         | `instructions/instructions.test.ts`                                 | `npm test`          |
| Every `asked` instruction is found by each of its asks among the first three; every page by what it holds; nothing for a greeting | `instructions/instructions.test.ts` (no model)                      | `npm test`          |
| What every model call carries, byte for byte                                                                                      | `lib/assistant/prompt.snapshot.md` (`prompt.characterisation.test`) | `npm test`          |
| Cases name real tools and instructions; every capability and instruction has one                                                  | `test/assistantEval/toolHarness.test.ts` (no model)                 | `npm test`          |
| The model does better with it than without                                                                                        | `test/assistantEval/live.test.ts`, the `tools` suite                | by hand, with a key |

An instruction that changes what is told on every call (`always`, `offered`) changes the snapshot. Re-record it
and read the diff in review:

```bash
npx vitest run client/src/lib/assistant/prompt.characterisation -u
```

## Evals

Each capability has cases in `client/src/test/assistantEval/toolCases.ts`: what the person says, the tool a
good turn calls (`wants`, with the inputs that matter), tools it must not call (`avoids`), and what the reply
holds (`replyHas`). A case that is for an instruction names it (`instruction: "search.trending"`). The tools
suite then runs that case twice: with the instruction, and with its body taken out of everything the
model is told.

- A new instruction comes with at least one case naming it: the checks fail without (`app` ones excepted, as no turn is told them).
- Its verdict is in the withheld table: **earns its place**, or **known: a candidate to cut** (as well without).
  A case where the instruction never reached the model (not told, not read) gets no verdict: it is counted as
  **not reached**, which usually means its asks don't match how the case is said.
  A cut is a PR with the table in it.

It spends credit on the key it's given, so it runs only by hand. Use your own key, and the house model plus a
cheaper one:

```bash
ASSISTANT_EVAL_KEY=… ASSISTANT_EVAL_MODELS=<house model>,<cheaper model> ASSISTANT_EVAL_SUITE=tools npm run eval:assistant
```

Against Brainstorm AI itself, on staging, as the app asks it. The key is a session token (the `access_token`
header of any signed-in request), of a throwaway account's: it spends that account's plan. The gateway takes 30
calls a minute and one at a time, so a run of the tools suite is two minutes, and nothing else should be using
the account.

```bash
ASSISTANT_EVAL_URL=https://brainstormserver-staging.nosfabrica.com/user/ai/v1 ASSISTANT_EVAL_KEY=… ASSISTANT_EVAL_MODELS=brainstorm-observer ASSISTANT_EVAL_SUITE=tools npm run eval:assistant
```

`ASSISTANT_EVAL_WITH=only` leaves the withheld arm out, for before and after a change. Each run ends with what
it cost: calls, tokens in (and how many of them were cached), tokens out, and seconds a call.

`ASSISTANT_EVAL_SUITE=answers` measures the help with a reply, a comment or a quote (`answers.ts`): twelve made-up
conversations, each asked for ideas with what is around the post and without. It checks what can be told without a
judge (read the conversation, about as long as they write, nothing made up, nothing repeated) and prints every idea
to be read. Two calls a case. It is what to run before and after changing `posts/answering.md`.

`ASSISTANT_EVAL_SUITE=lists` runs the list-adding comparison instead (`gated`, `upfront`, `withheld`
definitions); left out, both run. `ASSISTANT_EVAL_URL` points it at an OpenAI-style address other than
OpenRouter's. The search relay is shared with production, but the evals never reach it: every port
is a fixture (`toolHarness.ts` `evalDeps`).

## Not decided

Who may write instructions beyond the team (published on Nostr, curated by trust, as lists are), retrieval
by meaning instead of keywords, and whether brainstorm_server's MCP reads the same files. See ADR 0015.
