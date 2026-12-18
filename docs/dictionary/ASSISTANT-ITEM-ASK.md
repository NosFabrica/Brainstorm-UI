# Your Assistant adds an item to a list — the server route the UI would need

**For:** brainstorm_server
**From:** the UI, branch `feat/agent-dlist-items`, 2026-12-01
**Status:** a draft, not filed. Nothing in the UI calls this yet.
**Modelled on:** [ASSISTANT-COPY-ASK.md](ASSISTANT-COPY-ASK.md), the routes that let the Assistant sign Dictionary
copies.

## What it's for

A list item is a kind-39999 event filed under a community list by `z` (CONTEXT.md, "Concept"). Today a person signs
one themselves: List Management's form, and the add-by-asking panel on a list's page
(`client/src/components/items/AddByAsking.tsx`), both through `publishListEvent`.

The next step is an item that is added for someone while they do something else: they put a GitHub handle on their
profile, and their Assistant files that account under GitHub Accounts. Nobody is there to sign, and only the server
holds the Assistant's key. This is the one route for that.

It is not for anything a person means to publish themselves. That stays signed by them.

## The item

The same event the UI drafts for a person to sign. The reference is `draftItem` (`client/src/lib/itemDraft.ts`), and
`client/src/lib/itemDraft.test.ts` holds correctly formed examples.

```jsonc
{
  "kind": 39999,
  "pubkey": "<the caller's Assistant>",
  "content": "",
  "tags": [
    ["d", "octocat-a1b2c3d4"], // a slug of the title and a random tail
    ["z", "39998:<community author>:github-accounts"], // the COMMUNITY list, never a copy of it
    ["github-username", "octocat"], // one tag per field the list declares
    ["alt", "GitHub account: octocat"],
    ["client", "Brainstorm"],
  ],
}
```

## The route

`POST /user/assistantListItem`, on the `/user` router, with the caller's session.

- **Body:** `{ "tags": [...] }`, the item's tags as drafted. The server adds `pubkey`, `created_at` and the `client`
  tag, signs with the caller's Assistant key, and publishes where it publishes the Assistant's Dictionary copies.
- **Answers** with the signed event.
- **404** when the caller has no Assistant, as the other Assistant routes do.

What the server should refuse, since a model may have written the tags:

- a `z` that is missing, repeated, or not the coordinate of a kind-39998 header the server can read;
- a `z` that names a header which is a version of another list (it has a `b` pointing somewhere other than itself):
  the item belongs on the list at the far end, and an item filed under a version is read by that version's holder
  alone;
- a `d` that is missing, or one the Assistant already uses for an item on another list (an item's address is its
  author and `d`, so a reused `d` replaces that item);
- more tags or longer values than a list item plausibly has. A cap is the server's to choose.

## Open questions

1. **Who does a reader see as the lister?** The event's author is the Assistant, not the person. A reader's app can
   tie an Assistant to its person through their Treasure Map. Does the UI show the person, the Assistant, or both?
2. **Which Assistant?** The one Brainstorm hosts for the caller, whatever their Treasure Map gives the Concepts duty
   to — as ADR 0009 settled for Dictionary copies — or the one that holds the duty?
3. **Is there a rate limit**, and is it per person or per list?
4. **Undo.** A person can delete their own item. What withdraws one the Assistant signed: a NIP-09 deletion signed by
   the Assistant through a second route, or republishing it marked withdrawn?
5. **ADR 0009 left open** whether a usage rule should add to someone's Dictionary. An Assistant that files an item
   under a list the person holds no copy of raises the same question for items.
