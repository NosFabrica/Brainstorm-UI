# Giving the Observer's lists their own accounts

The Observer suggests teams and outlets from lists in the Dictionary. Six lists were filled from one person's account
to get started. Each moves to an account of its own, whose key the team holds, the way Books already works.

| List             | Items | Points to        |
| ---------------- | ----- | ---------------- |
| `sports-leagues` | 13    |                  |
| `sports-teams`   | 306   | `sports-leagues` |
| `news-outlets`   | 254   |                  |
| `news-feeds`     | 192   | `news-outlets`   |
| `podcasts`       | 146   | `news-outlets`   |
| `journalists`    | 63    | `news-outlets`   |

**Each account signs its list and every item on it.** The Observer only offers items signed by the list's own author,
so a separate import account, as Food and Drink Places has, won't work here.

`scripts/list-handover/handover.mjs` does the rewriting. It reads the published lists and writes them again as
unsigned events, with each link following the list it points to. It never signs, publishes or asks for a key.

## Steps

1. **Create the accounts**, one per list, and keep their keys wherever the team keeps its others. One account may hold
   several lists if that's easier; give its npub for each.
2. **Put the six npubs in [`accounts.json`](../../scripts/list-handover/accounts.json)**, on the PR's branch. Public
   keys only. All six are needed first, because the lists point to each other.
3. **Build the files**, after `npm install`. It should end with `974 items in 6 lists`:

   ```sh
   node scripts/list-handover/handover.mjs build
   ```

4. **Sign and publish them.** The build prints two [`nak`](https://github.com/fiatjaf/nak) commands per list. `nak`
   asks for that list's key in your terminal and signs each line. Use `--sec bunker://…` in place of `--prompt-sec`
   for a remote signer.
5. **Check what arrived:**

   ```sh
   node scripts/list-handover/handover.mjs check
   ```

   It names anything missing. If a relay dropped some, publish that list's file again: each item replaces itself. If
   a whole list is missing, it was probably signed with another list's key.

6. **Tag the six accounts** as Dictionary Concept Curators from the house account, in Brainstorm. Following them isn't
   enough. The lists then show in the Dictionary under their new accounts.
7. **Switch the app over**, with `staging` merged into the branch first. In `client/src/config/dictionary.config.json`,
   seven addresses change to the new accounts. This is the last commit on the PR before it merges.

   | Entry              | Becomes                                 |
   | ------------------ | --------------------------------------- |
   | `observer.teams`   | `39998:<hex public key>:sports-teams`   |
   | `observer.outlets` | `39998:<hex public key>:news-outlets`   |
   | `views.league`     | `39998:<hex public key>:sports-leagues` |
   | `views.team`       | `39998:<hex public key>:sports-teams`   |
   | `views.outlet`     | `39998:<hex public key>:news-outlets`   |
   | `views.feed`       | `39998:<hex public key>:news-feeds`     |
   | `views.podcast`    | `39998:<hex public key>:podcasts`       |

   The `views` entries are how the chat finds the list it adds to. Left as they are, it would go on adding to the old
   copies.

8. **Withdraw the old copies**, once the change is live everywhere the Observer runs. Their first publisher does this;
   until then each item is on the relays twice.

## Afterwards

Only the new accounts can correct these lists. Corrections come as unsigned files of the same kind, for whoever holds
the key to sign.

Once all eight steps are done, `scripts/list-handover/` and this page can be deleted.
