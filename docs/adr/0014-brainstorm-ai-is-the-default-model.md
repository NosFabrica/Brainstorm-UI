# Brainstorm AI is the model a reader uses until they bring their own

**Status:** accepted, 2026-12-15; amended 2026-12-16 (chosen by name, and the schedule's reserved `key`),
2026-12-18 (the chat takes no key of its own) and 2026-12-23 (a model for each job).
Replaces the "no house model" line of
[the Assistant spec](../assistant/BRAINSTORM-ASSISTANT-SPEC.md) (team, 2026-12-01).

The chat (the Brainstorm Assistant's drawer) and the front page's print each needed the reader's own AI key.
Brainstorm's server now meters GetSoundAI's model per reader against the token limit of their plan
(brainstorm_server ADR ai-gateway/0002, `/user/ai/v1`, off unless `AI_GATEWAY_READERS_ENABLED`). So a reader
needs no key of their own for either: Brainstorm AI thinks for them, and they don't have to know it is a setting.

## Decisions

- **Brainstorm AI answers wherever the reader hasn't chosen a model of their own.** A key saved in Settings ›
  Assistants › AI model wins, a keyless model on their own computer (Ollama) saved there included. It answers
  only where nothing of the reader's own is saved, or what is can't be read by this account. A key that is there
  but locked, or whose signer didn't answer, keeps its Unlock or Retry row, in the chat, on the front page and in
  Settings alike: it is never passed over for the plan unless the reader presses "Use Brainstorm AI". Before choosing, the chat waits for the saved keys to be read and for the
  server to say whether it offers Brainstorm AI, so nothing flashes "bring a key" for a moment
  (`components/items/assistant/modelSource.ts`, `hooks/useHouseModel.ts`).
- **The chat asks for no key** (2026-12-18). It no longer has a box to type a key, a provider or an address into
  for one session, nor remembers one typed there: a model of the reader's own is added in Settings › AI model,
  once, for every app that reads it, and the chat's card only chooses between Brainstorm AI and those saved keys,
  and names the model asked of a saved key (the saved event holds keys only). Where Brainstorm AI isn't offered
  and nothing is saved, the card points to Settings; while the saved keys are read, "Use Brainstorm AI instead"
  is the way on. A provider, model or key typed into the chat before is no longer read: Brainstorm AI answers in
  its place (`components/items/assistant/modelSource.ts`).
- **It can be chosen by name, over saved keys.** A reader with keys saved (for other apps, or a Claude or OpenRouter
  account they connected) can still name Brainstorm AI as their model. The choice is per account and local to the
  device, like the other remembered choices (`brainstorm_house_chosen`, read in one place: `lib/houseChoice.ts`,
  `hooks/useHouseChoice.ts`), so the chat, the front page and Settings give the same answer. Named, and offered,
  it answers over every saved key. Picking one of the
  reader's keys, anywhere (the chat's "Use your saved key", a key in Settings, the front page's "Print with your
  key"), lets the choice go. Their keys stay saved and listed: Settings lists Brainstorm AI beside them, says it
  comes with the plan and counts against its tokens, and marks it "In use" when named. Where Brainstorm AI isn't
  offered, the choice is ignored and the reader's key answers.
- **Offered is what the server says.** `GET /user/ai/v1/models` with the reader's session answers from the server's
  settings: a model is Brainstorm AI ready; a 404 (an older server, readers' AI off), any error, or being signed out
  is off, and the reader is where they were before, with a key to bring (`lib/houseModel.ts` `readHouseModel`).
  It is asked once per session and account and held 10 minutes; the front page prints with the model it
  answered, and doesn't ask for the list again.
- **It has a model for each job** (2026-12-23). GetSoundAI makes one for Observer pages and others for chats. The
  server lists the pages' first, then, where it holds the chat key, the chat models, each with its `use`
  (brainstorm_server ADR ai-gateway/0003). The chat, which works by tools, asks `agent`'s; help with the words of a
  reply or quote asks `chat`'s; the front page asks the first (`lib/houseModel.ts` `houseModelFor`). A job whose
  model isn't listed is done by the first, so an older server works as before; one
  the server has since stopped offering (a 422, the list read before) is asked of the first too. Photos stay with the first until
  GetSoundAI says which chat models see images. The names are the
  server's: none is written here.
- **"Think longer" is `reasoning`'s model** (2026-12-23), a button in the message box, there where Brainstorm AI
  answers and the server lists that model. It is for the chat only, and lasts until the page is reloaded, since a
  reasoning answer is expected to take longer and count for more. Staging only (`FEATURES.chatReasoning`):
  GetSoundAI names it for "chat with reasoning" and names tools only for `agent`'s, and the chat reads and drafts by
  tools. Before the host check goes, see on staging that it calls them, that its thinking isn't in its answer's text,
  and what it costs a plan beside `agent`'s (`ai_usage`, by model).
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
  "counts toward your plan". (Since 2026-12-29 the chat says both in one line under its message box,
  "Brainstorm AI on your plan", with the model and the rest a press away.) The front page's settings name it under "Who writes it", as
  included in the reader's plan up to a limit, beside "My own AI". Settings shows "Using Brainstorm AI" while no key is saved.
- **The schedule names it by a reserved `key` value.** The schedule's `key` param names the NIP-FA key to print with
  by its URL and last four characters. Brainstorm AI is named there by the single value `https://brainstorm.world/ai`
  (`HOUSE_KEY_URL`, `lib/frontPage/observerSchedule.ts`): no suffix, nothing is ever called at that URL, and no key
  holds it. observer-service matches it exactly, trimmed and without trailing slashes, and writes the paper through
  the metered gateway on the reader's plan (`/ai/v1`, the reader named in the body). A value in `key`, not a new
  param, because an app that doesn't know a param name must not run the task (NIP-FB; quartz `ObserverParams`).
  - **Why always by name:** the service can't read the owner's own encrypted kind 12000, so an owner with any list
    of their own (even an empty one) is refused the no-model fallback. So the UI writes `HOUSE_KEY_URL` whenever
    Brainstorm AI is to be the schedule's writer, rather than leaving the `key` param out.
  - **Read as "Brainstorm's service prints it":** `pickObserverKey` gives no key for it (the front page prints with
    Brainstorm AI, and no remembered model migrates), and `holdsObserverKey` says the runner holds it (the
    Assistant needs no key), so the Morning paper screen doesn't say "your Assistant doesn't have this AI key".
  - **Written only where the reader picks it for the schedule**, and only where `VITE_FEATURE_OBSERVER_FALLBACK` is
    on: Brainstorm AI saved under "Who writes it" (which also drops the schedule's `model`, Brainstorm AI having
    one), its "Use Brainstorm AI for them too", the Morning paper screen's "Use Brainstorm AI" beside the warning that the
    Assistant has no key, and the questions before a first paper, which start on the Assistant and Brainstorm AI,
    show both with a Change, and write them only once the reader has agreed to a public Observer and founds the paper. Naming Brainstorm AI in Settings or the chat never rewrites the schedule; the front page
    says, then, that morning papers still use the reader's own AI. A schedule not made yet isn't
    made for it. The schedule's `model` is still never read for Brainstorm AI, and no model picker is shown for it.
  - **Offered on that flag alone** (2026-12-16): the Morning paper screen's "Use Brainstorm AI" no longer waits for
    Brainstorm AI to answer the reader in the tab (`useHouseModel`, the server's reader route). The scheduled print
    goes through observer-service and the service-key route, so a deployment with readers off still offers it.

## Not decided here

- **When the Observer's writer is live.** The scheduled print with Brainstorm AI is observer-service's, on the
  service-key route; the UI offers it, and writes `HOUSE_KEY_URL`, only where `VITE_FEATURE_OBSERVER_FALLBACK` is
  on. Turning that on for a deployment is decided with the service.
- **Usage shown before a call.** The AI usage meter shows what is spent; the chat and the print say
  so only when a call is refused.
