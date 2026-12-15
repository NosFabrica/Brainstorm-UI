# Brainstorm AI is the model a reader uses until they bring their own

**Status:** accepted, 2026-12-15. Replaces the "no house model" line of
[the Assistant spec](../assistant/BRAINSTORM-ASSISTANT-SPEC.md) (team, 2026-12-01).

The chat (the Brainstorm Assistant's drawer) and the front page's print each needed the reader's own AI key.
Brainstorm's server now meters GetSoundAI's model per reader against the token limit of their plan
(brainstorm_server ADR ai-gateway/0002, `/user/ai/v1`, off unless `AI_GATEWAY_READERS_ENABLED`). So a reader
needs no key of their own for either: Brainstorm AI thinks for them, and they don't have to know it is a setting.

## Decisions

- **Brainstorm AI answers wherever the reader hasn't chosen a model of their own.** A key saved in Settings ›
  Assistants › AI model wins. So does a key typed for a session, once it's asked for, and a keyless model they
  chose on their own computer (Ollama). It answers only where nothing of the reader's own is saved, or what is
  can't be read by this account. A key that is there but locked, or whose signer didn't answer, keeps its Unlock
  or Retry row, in the chat, on the front page and in Settings alike: it is never passed over for the plan
  unless the reader presses "Use Brainstorm AI", and pressing it on a keyless model forgets that model, so the
  next visit is Brainstorm AI's too. Before choosing, the chat waits for the saved keys to be read and for the
  server to say whether it offers Brainstorm AI, so nothing flashes "bring a key" for a moment
  (`components/items/assistant/modelSource.ts`, `hooks/useHouseModel.ts`).
- **Offered is what the server says.** `GET /user/ai/v1/models` with the reader's session answers from the server's
  settings: a model is Brainstorm AI ready; a 404 (an older server, readers' AI off), any error, or being signed out
  is off, and the reader is where they were before, with a key to bring (`lib/houseModel.ts` `readHouseModel`).
  It is asked once per session and account and held 10 minutes; the front page prints with the model it
  answered, and doesn't ask for the list again.
- **It is spoken of as a key with no key.** Its address is an `AgentKey` `{url: <API>/user/ai/v1, key: ""}`, told
  apart by `isHouse(url)`, so the code that asks a model for a draft or a page is the same code. What differs:
  - **How it is reached:** with the reader's session (`houseFetch`, `services/api/core`'s `authenticatedFetch`),
    never an `Authorization` key. The models check uses `optionalAuthFetch`, so a lost session there is "off",
    never a redirect.
  - **What a call carries:** `max_tokens` on every call, at most 32,000 (the gateway refuses a call without one),
    and only the fields the gateway takes. No `cache_control`, `reasoning`, `reasoning_effort`, `thinking` or
    `max_completion_tokens`, so Deep writes as Standard does there. A stream asks for its usage.
  - **What a refusal means:** the server's `X-Reason` and `Retry-After` become the reader's words
    (`houseRefusal`, read through `houseFailure`). A call that couldn't be made says why in the same words,
    whatever asked it (`houseCall`): the network, or the reader's session in the way (asleep behind a lock, not
    renewed, not allowed). A session in the way ends a print; it is never picked up again as a lost connection. A used-up plan says when it's back and where a model of their own is added. A plan with
    none says so. Busy says when to try again. A used-up plan ends a print without the page call, as an empty
    Routstr balance does.
- **The reader is told who runs it, where they'd look.** The chat's line reads "Brainstorm AI, by GetSoundAI";
  its details say it counts against their plan and that GetSoundAI sees what they send it. The model line reads
  "counts toward your plan". The front page says "Printed by Brainstorm AI, counted against your plan", with a
  link to add a key. Settings shows "Using Brainstorm AI" while no key is saved.
- **It is never written to the Observer schedule.** The schedule's `key` and `model` are for the reader's own key,
  which a server-run print may use. Brainstorm AI answers only to the reader's session, so the front page neither
  reads the schedule's model for it nor writes its own there, and shows no model picker for it.

## Not decided here

- **A scheduled print by the Observer with Brainstorm AI.** It runs without the reader's session, so it needs the
  service-key route (`/ai/v1`, the reader named in the body) on the runner's side. Until then a scheduled print
  still needs a key of the reader's own (`VITE_FEATURE_OBSERVER_FALLBACK` is unchanged).
- **Usage shown before a call.** The AI usage meter shows what is spent; the chat and the print say
  so only when a call is refused.
