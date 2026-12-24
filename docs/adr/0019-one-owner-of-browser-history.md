# One owner of browser history

Back was each page's own business, and often nobody's. Tabs lived in `useState` or were written over the current entry,
so Back left the page. Back with a dialog open left the page under it. Scroll was remembered per address on some pages and
lost on others. Decided 2026-12-24: `lib/historyState` owns `window.history`, and every page gets Back right by using the
app's hooks. How to: [docs/agents/back-navigation.md](../agents/back-navigation.md).

- **It wraps `pushState` and `replaceState` once, before the first render.** Every entry is stamped, whoever makes it: which
  one it is, how many are behind it, where it was opened from. Scroll is kept per entry, not per address: the same page
  visited twice has two positions.
- **What is open over a page has an entry of its own**, added after it opens. Back closes the topmost. Closed any other
  way, we step back over its entry, so no dead press is left behind. Going somewhere from it takes over its entry.
- **The step is taken by the browser, a moment later.** Navigations asked for in between wait for it. That is the price,
  and the reason nothing else may call `history.back()`.
- **A page's small state is on its entry**, not in the address, unless someone would link to it.

Not chosen: a `popstate` listener in each component that opens something. Two open at once would both answer one press, and
each would have to handle Forward, reload and closing by hand on its own.
