# The reader's own settings in the Assistant's paper

**For:** the Observer service (`observer-service`, which prints the Assistant's morning paper)
**From:** the UI, branch `feat/observer-limit-reason`, 2026-12-16
**Filed as:** not yet

## What it's for

Readers choose topics, teams, outlets, a name, a tagline and a look for their paper. A paper printed in Brainstorm uses
all of them. One their Assistant prints uses none, so the same reader gets two different papers.

Nothing new has to be sent. The choices are already in the schedule the service reads, in the private tags encrypted to
the Assistant.

## The tags

They are plain tags, not `param`s, so a printer that doesn't know them still runs the schedule.

| Tag                       | Holds                                                                                               | In the paper                        |
| ------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `["topics", phrase, …]`   | up to 5, 40 characters each                                                                         | a band headed "Your topics"         |
| `["teams", name, …]`      | up to 5, 40 characters each                                                                         | a box headed "Your teams"           |
| `["outlet", site, name]`  | one tag each, up to 5                                                                               | a box headed "Your outlets"         |
| `["masthead", name]`      | 60 characters                                                                                       | the paper's name                    |
| `["motto", line]`         | 120 characters                                                                                      | the line under the name             |
| `["look", id]`            | `brainstorm` (the standing one), `newsprint`, `airmail`, `metro`, `night-wire`, `velvet`, `funnies` | the stylesheet                      |
| `["private", section, …]` | `weather`, `teams`, `topics`, `outlets`                                                             | **left out of the published paper** |

For example:

```json
[
  ["topics", "open source", "bitcoin mining"],
  ["teams", "Benfica"],
  ["outlet", "theguardian.com", "The Guardian"],
  ["outlet", "publico.pt", "Público"],
  ["masthead", "The Lisbon Reader"],
  ["motto", "All the news before coffee"],
  ["look", "night-wire"],
  ["private", "weather", "teams"]
]
```

[`observer-settings.cases.json`](observer-settings.cases.json) has that example and the awkward ones, each with what it
reads as. Copy it into the service's tests, as the wake contract's vectors are. This app's own readers are tested
against the same file.

## What must hold

1. **`private` comes first.** Everything the Assistant prints is public, so a private section must never be in its paper.
   With no `private` tag, weather and outlets are private. `["private"]` naming nothing means everything shows. If only
   part of this can be built at first, build this part with it. Leaving a private section out of the print is simplest:
   the UI prints it and takes it out of the published copy, because its reader also keeps a copy.
2. **Report only what the posts say.** There is no sports or news feed behind these. A team's news is what people the
   reader trusts posted about it, so no fixture, score or date that isn't in a post.
3. **An outlet's story is known only by its link.** Say who shared it and what they said of it, never what the story says.
4. **A quiet topic, team or outlet is left out**, not filled.
5. **Choices can't steer the search or the writer.** They are the reader's free text: reduce them to plain words before
   searching, so none reads as a search operator.

## Where the UI does it

| What                                                                                       | File under `client/src/lib/frontPage/` |
| ------------------------------------------------------------------------------------------ | -------------------------------------- |
| Reading the tags                                                                           | `readerSettings.ts`                    |
| Finding the posts: one search each through the reader's web of trust, 50 asked for, 8 kept | `interests.ts`, `corpus.ts`            |
| What the writer is told                                                                    | `writer.ts` (`interestLines`)          |
| Marking and taking out private sections                                                    | `personal.ts`                          |
| The looks: a stylesheet added to the finished paper, with no model call                    | `looks.ts`, `looks/*.css`, `skin/`     |

The name, the tagline and the look need no extra model calls. Topics, teams and outlets add posts to what the writer
reads, so they add to what the reader's plan is charged. The look is the smallest piece to start with.

`brainstorm` became the standing look on 2026-12-22; before that it was `newsprint`, which wrote no tag. It is the one
look that carries fonts in the page, so its page's policy needs `font-src data:` too (`PAPER_FONTS_CSP` in `validate.ts`).
