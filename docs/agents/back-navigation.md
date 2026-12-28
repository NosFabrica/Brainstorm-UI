# Back navigation

Read before adding a page, a tab, a filter, a dialog or any `history` call. The browser's Back
button, Android's back gesture and the installed app's header arrow all do the same thing: they
step through `window.history`. Why it is built this way: [ADR 0019](../adr/0019-one-owner-of-browser-history.md).

**The rule: Back undoes the last thing that changed what the reader is looking at, and finds the
page as they left it**: same tab, same sort, same scroll position. It never leaves the page from
under an open dialog, never lands on an address that bounces them forward again, and never does
nothing.

## Which tool

| You are adding                                                     | Use                                                                                           | Back then                              |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------- |
| A page                                                             | a `<Route>` and `<Link>` / `navigate(path)`                                                   | returns to the page before, scroll too |
| A tab or view people would link to                                 | `useUrlParam(name, values, fallback)`                                                         | returns to the tab before              |
| A sort, a filter, a page number, "Show more"                       | `useEntryState(name, initial)`, in place of `useState`                                        | skips it, but the page keeps it        |
| A dialog, sheet or drawer                                          | the shared `Dialog`, `AlertDialog`, `Sheet`, `Drawer`: nothing to do                          | closes it                              |
| Anything else that covers the page                                 | `useBackToClose(open, onClose)`                                                               | closes it                              |
| A wizard in one page                                               | `useBackSteps(step, onBack)`                                                                  | goes one step back                     |
| A redirect, or an address tidied up                                | `navigate(path, { replace: true })`                                                           | never lands on it                      |
| A button that says "Back"                                          | `useGoBack()`, with where to go when there is nothing behind                                  | is the same thing                      |
| A button or link that names its parent ("All tickets", "Back to…") | `useGoUp()`, or `<UpLink href>`                                                               | never returns to the child just left   |
| `history.back()`                                                   | `stepBack()` from `lib/historyState`, and only behind `historyDepth() > 0` (lint says so too) |                                        |

Hover cards, menus, tooltips and popovers take no step: they close by themselves.

## What to get right

- **The address is the only copy of what it names.** `useState(() => readFromUrl())` reads it
  once: Back then changes the address and the page stays where it was. Use `useUrlParam` or
  wouter's `useSearch`. Where that can't be (the search page), re-read it on `popstate`.
- **`navigate` pushes.** In an effect it is nearly always a redirect and wants `replace`: pushed,
  Back lands on the page that redirects and the reader can't get out.
- **One press, one step.** Changing two params in one handler is one `navigate` with both, not two
  calls to two setters: the second overwrites the first.
- **`useEntryState` names are unique in the app** (`"tagIndex.sort"`), and the value has to survive
  JSON: no functions, elements, `Map`, `Set` or `Date`. A page that shows several things under one
  path (the lists in Settings) puts which one in the name. A new visit starts from `initial`.
- **Keep the page's height on return.** The scroll position is put back as soon as the page is tall
  enough. A list that grows needs its row count in `useEntryState`, and its data from the store
  or the react-query cache, or it comes back too short.
- **An overlay's `onClose` closes it.** Back calls it. If it refuses, say while a save is running,
  the overlay stays and takes its step again. Render it with `open`, don't unmount what holds the
  hook to close it by hand.
- **Closing and going somewhere** (`onClose(); navigate(…)`) needs no care, in either order: the
  new page takes the overlay's place in history.
- **Don't push without the reader's click.** Chrome's Back button skips entries a page adds by
  itself.

## Where tabs replace on purpose

The dashboard feed's tabs, List Management's tabs, the Assistant settings' views and the front
page's past days use `replace`: they are flicked through, and Back leaves the page. The Network
page's page number is kept on the entry, so Back leaves the list and doesn't walk its pages.

## Checking it

In the browser (`run-ui.md`), at desktop and phone width, for what you added:

1. Use it, go one page on, press Back: same tab, sort, rows and scroll.
2. Open it, press Back: closed, still on the page. Open it, close it with its X or Escape, press
   Back: the page before, in one press.
3. Press Forward after each.
4. Open the address in a new tab and press the page's own Back button: it goes somewhere sensible.

Tests: `hooks/backNavigation.test.tsx` shows how. Call `installHistory()` first, and its result
afterwards. Without it history is the browser's own, which is why other tests don't notice any of
this. A tab in the address outlives a test, so reset it in `beforeEach`.
