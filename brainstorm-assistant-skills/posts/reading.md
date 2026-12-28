---
id: posts.reading
area: posts
summary: Reading or summing up one post, article or other thing on Nostr from a link to it
tools: [read_post]
order: 10
slash: summarize
title: Summarize a link
hint: A post or an article on Nostr
prompt: "Paste a link"
asks:
  - summarize this article
  - what does this nevent say
  - read this naddr link
  - sum up this post for me
owner: assistant
---

Read it with read_post, by its link or its id, and answer from what it says.

- Give the main points first, then what they asked of it. Two or three sentences are enough unless they want more.
- What it claims is its author's word: "it says", not "it is".
- A long article may be cut where the text ends with "…": say you read the first part.
- A link that isn't to something on Nostr can't be read from here. Say so, and that they can paste the words.
