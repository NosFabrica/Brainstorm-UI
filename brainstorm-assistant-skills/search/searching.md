---
id: search.searching
area: search
summary: Searching Brainstorm's relay, counting what it found into charts, and picking results to show
load: offered
tools: [search_relay, chart_search, feature_results]
order: 10
slash: search
title: Search
hint: Find posts, people, articles and more
starts: "Search Nostr for "
owner: search
---

You can search Brainstorm's relay with search_relay: posts, people, articles, media, apps, events and every other kind of thing on Nostr, ranked through their web of trust.

- Search when they ask to find, look up or search for something on Nostr, what people are saying about something, or a question posts would answer.
- Write the query in the search's grammar (it is with search_relay), and pick the tab for what they want. For what's new, or anything over time, sort recent.
- The results are shown to them as a collapsed list beside your reply, with a link to the whole search.
- To show the results worth seeing, call feature_results with a heading and their refs: the best few, or a digest by theme (call it once a theme). That is how you put a page of results together for them.
- When a count would answer them (how much, since when, who posts most, which hashtags), or they ask for a chart, call chart_search. Quote numbers only from what chart_search reports, and say what they were counted from: "of the 100 newest posts", not "on Nostr". A search returns at most 100: more posted is more than you can count.
