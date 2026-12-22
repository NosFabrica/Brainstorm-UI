# The page of the Assistant's paper

**For:** the Observer service (`observer-service`, which prints the Assistant's morning paper)
**From:** the UI, 2026-12-21. Rule 3, the first two lines of rule 2 and the source of a quote were added 2026-12-22
**Filed as:** not yet

## What it's for

A model writes the paper, and one model's page can pass every check with its lead on the second screen, its picture cut
at the sides and two links in a row that both say "Source". Asking the writer for better didn't settle it. So this app
now settles the page itself, in code, after the check and before the paper is kept. No model call is added.

The Assistant's papers don't get this on their public page, so the same reader sees two different papers. This is what
to do to a page, in what order, and cases to test it against.

[OBSERVER-SETTINGS-ASK.md](OBSERVER-SETTINGS-ASK.md) is the other half: what the reader chose. Its rule on private
sections still comes before everything here but the source of a quote.

## What to build first

Brainstorm already arranges and dresses an Assistant's paper when it is read in the app. So this is the order in which
the work shows:

| Step                       | Why there                                                                     |
| -------------------------- | ----------------------------------------------------------------------------- |
| 1. Sources and names       | Only the printer knows who wrote each post, so the app can't add these later  |
| 2. The number              | Small, and two printers give one reader two papers with the same number today |
| 3. Order, lead and columns | The public page only: the app already does it for its own copy                |
| 4. The look                | The public page only. A stylesheet, once the page is arranged                 |

## The rules

Apply them to a page that passed the check, in this order. No word of a story changes.

### First: the source of a quote

A writer sometimes quotes one post and links another. The link beside a quote goes to the post its words are from. Set
this before private sections are taken out: a post found only for the reader's topics makes the passage private, and
the wrong link hides that. The lead's picture (rule 2) goes by the links too.

A passage that cited such a post before its link moved stays private too: its own words may tell of that post. So find
the private passages twice, before the links move and after, and take out both.

Move a link only when all of these hold:

- Its text is "Source". A name keeps the link the writer gave it.
- It is the quote's only source. Either it follows the quote in the same paragraph with no word between them, or it is
  in the quote's own attribution.
- The quote has at least three words, and the post it cites doesn't have them.
- No other quote in the paragraph that lacks a source of its own is in the post it cites. The link may be there for
  that one.
- Exactly one post has the words, or exactly one by the person already cited.

### 1. The page's order

The page's parts are the direct children of the element that holds the nameplate. They run in this order, and parts of one kind keep the order the writer gave them:

1. The top: `.folio`, `.masthead`, `.dateline`, the forecast.
2. The lead: the `.fold` that holds `.lead-head`, or the first `.fold` if none does. When the writer set it inside a
   section of its own, with a label over it, that whole section is the lead and moves as one.
3. The news: everything not named here.
4. The reader's own: topics, teams, outlets. Known by `data-personal`, or by the headings "Your topics", "Your teams"
   and "Your outlets".
5. The back page: Classifieds, Kitchen, Instrument, Lens, Conditions, On Air, Coming Up, and any `.agate`.
6. The foot: the line with "made from the reading coded".

A teams or outlets box set beside the lead moves down to the reader's own part. If that leaves the column beside the
lead empty, or less than half as tall as the lead, the lead is set across the whole page in newspaper columns.

The folio and the dateline become one line above the nameplate: number and ranking, then the date, then the window and
the counts. Only when each has its three parts; otherwise both stay as written.

### 2. The lead story and its picture

- The story comes first in its column. A box or another story the writer set over its headline goes under the whole of it.
- Its headline is a `.lead-head`. When the fold has none, its first `.main-head` becomes one.
- The picture stands under the headline and the line below it, never above them.
- The picture is shown whole, never cropped to a shape.
- The picture comes from a post the lead story cites. One from any other post is left out, and nothing takes its place.

### 3. The columns below the lead

A writer often gives every column in a row the same width, so a short story leaves a hole beside a long one. Each row
under the lead is set again from how much its stories hold. No story is cut.

A row is a `.fold`, or a `.cols2` to `.cols5`, that isn't the lead's fold and isn't inside a box or another column.
When a story in a row has columns of its own, the row keeps its widths.

1. **Reckon each column's height** from its words, headings and pictures, at its width on a laptop. Nothing is drawn, so
   this needs no browser.
2. **Leave a good row alone.** Set a row again only when more than 7% of it is empty, and the new setting wins back at
   least 3% of the row.
3. **Try these, and keep the one with the least empty space:**
   - Widths that fit the stories: halves, 7 and 5, 8 and 4, thirds, 5, 4 and 3, or quarters, in twelfths of the page. A
     column eight wide holds one story, in two columns of words.
   - Short stories that follow each other share a column.
   - A picture under a story's words gets a column of its own. It never stands over another story.
   - In a `.fold`, a full column hands a story to an emptier one. The story at the head of each column stays there.
4. **Keep the order the writer gave**, but for a story handed over in a `.fold`. Only on the back page may two stories
   that weren't neighbours share a column.
5. **Never mix in the reader's own.** In a row that holds any of their topics, teams or outlets, every story keeps its
   own column, and only the widths change. Otherwise taking out a private section could take a public story with it, or
   leave a private one in.
6. **Pair the back page's lists.** Two sections that follow each other, each only a heading and one box, stand side by
   side when the shorter is at least 80% as tall as the longer.

The safest way is to use `balance.ts` as it is: it needs a DOM and no browser. A service that writes its own will reckon
heights a little differently, so on a close call it may choose another setting. The cases are all clear ones.

On a phone every row is one column, in the order of the page.

### 4. Sources and names

- One source keeps the word "Source", with the author's name in the link's `title`.
- Two or more side by side become names: "Sources: Marta, Harbour Watch". Side by side means nothing between them but
  spaces, punctuation, brackets or "and". A second post by one person is "Marta (2)".
- The people a story cites are linked to their pages, once in the byline and once where the story first names them.
- A name is linked only when it can't be mistaken. Leave it as text when the story doesn't cite that person, when it is
  part of a longer word, in a heading or someone's quoted words, when two cited people share it, or when another story
  that doesn't cite them uses the same word. "Bitcoin" is somebody's name.
- Someone without a name goes by their short address.

### 5. The number

`Vol. I · No. N` goes on from the last paper's, whoever printed it.

- `N` is one more than the number printed on the newest paper on either site, the reader's or the Assistant's. If this
  printer knows of more papers than that, it is one more than the count it has.
- Printing again keeps the number only when the new paper takes the last one's place: the same UTC day, which names the
  file, and the same day on the reader's clock.
- When the last paper can't be read, or prints no number, count the days that have a paper, other than today, and add
  one.
- Set the number on the finished page wherever `Vol. I · No. …` stands. A model that copies the brief's example would
  otherwise number every later paper wrong.

### 6. The comment that lists the sections

`<!-- sections: A · B -->` is in the page's source for anyone to read. Take out the names of the sections left out as
private, and the whole comment when none is left.

### 7. The look

The look goes on last: one stylesheet after every other one in the page. Copy the files as they are.

| Look                                                  | Files under `client/src/lib/frontPage/`   |
| ----------------------------------------------------- | ----------------------------------------- |
| `brainstorm`, when the reader has no saved look       | `skin/fonts.ts`, then `skin/look.css`     |
| `airmail`, `metro`, `night-wire`, `velvet`, `funnies` | `looks/finish.css`, then `looks/<id>.css` |
| `newsprint`                                           | none: the paper as it was printed         |

- `layout.css` goes into every paper, after the house stylesheet and before the look. It carries the rules for the
  picture, the top of the page and the columns.
- Put it in a `<style data-paper-layout>`. That tells this app the page is already set, so it doesn't set it again.
- `brainstorm` carries its fonts inside the page, about 250 KB. Its policy adds `font-src data:` and no address. The
  others keep the stricter policy.
- `brainstorm` also has a row of section links and a face beside a quotation. Both can come later. If faces are built,
  the public page never says how the reader knows someone ("You follow them").

## The cases

[`observer-page.cases.json`](observer-page.cases.json) has an example of each rule but the look, with what the page
becomes. Copy it into the service's tests. This app is tested against the same file, so the two can't come to differ.

`{{ferry}}` and the like stand for the links in the file's `links`. Spaces and line breaks between tags don't count.

## How to tell it worked

Five checks on any printed paper. The first two need a browser.

1. The lead's headline is on the first screen of a laptop, 1440 by 814.
2. The lead's picture is whole.
3. The lead's picture is from a post the lead cites.
4. No column at the top of the page is less than half as tall as the one beside it.
5. Below the lead, no story stands beside a hole while another setting of rule 3 would fill it.

## Where the UI does it

| What                                     | File under `client/src/lib/frontPage/`           |
| ---------------------------------------- | ------------------------------------------------ |
| The source of a quote                    | `sources.ts` (`setQuoteSources`)                 |
| Order, folio, boxes, the lead's picture  | `layout.ts`, `layout.css`                        |
| The lead across the page                 | `flow.ts`                                        |
| The columns below the lead               | `balance.ts`, `layout.css`                       |
| Column widths the house stylesheet lacks | `grid.ts`                                        |
| Sources and names                        | `sources.ts`                                     |
| The number                               | `edition.ts`, `../../services/editionContext.ts` |
| The sections comment                     | `personal.ts`                                    |
| The looks                                | `looks.ts`                                       |

`house.css` and `editorial.md` are untouched: they stay the same bytes in every printer.

## Known limit

A site's files are named by UTC day. For a reader west of UTC, an evening paper and the next morning's can share one
name, and the morning's then replaces the evening's on the public page. Nothing here changes that.

## Results from a real print

One paper, printed in the app with Brainstorm AI on December 22, 2026, before rule 3 was written, and not published. No morning paper by another model
was there to compare it with.

| Check                        | Result                                                                                        |
| ---------------------------- | --------------------------------------------------------------------------------------------- |
| Headline on the first screen | Yes, 491 pixels down, but the reader's topics stood above it. With rule 1 as now written: 295 |
| Picture whole                | Nothing to judge: the paper had no picture                                                    |
| Picture from the lead        | Nothing to judge: the lead kept no picture                                                    |
| No column under half         | Yes, the shorter one was 71% of the taller                                                    |

**What it taught us.** The writer set every part of the page, the lead included, in a section of its own. The app looked
for the page's parts beside the lead's fold, found only the label, and left the topics on top. Rule 1 now says where the
parts are, and the cases hold a page of that shape.

**What the repairs cost.** The check found 5 problems, then 1, then none, so the page was written three times. The print
took about 553,000 tokens, 531,000 of them sent to the model. A repair sends everything again: fixing the last problem
cost about as much as writing the page.

**To check on the service.** The Assistant printed nothing that morning. The reader's last paper was from the evening
before, and by UTC it was already that morning's day. If the service skips a day that has a paper, it should compare
days in the reader's own time zone.
