# Brainstorm-UI

Production web UI of the Brainstorm/Tapestry estate. The map of the estate's
repos and deployments is
[ECOSYSTEM.md](https://github.com/NosFabrica/protocols/blob/main/ECOSYSTEM.md)
in `NosFabrica/protocols`.

## Orientation

- **Architecture overview** — [ARCHITECTURE.md](ARCHITECTURE.md): the routing model (anonymous search-first vs. authenticated), `RequireAuth`/`optionalAuthFetch` data paths, which API each deployment points at, known backend gaps. Read it before structural work.
- **Domain model** — [CONTEXT.md](CONTEXT.md) for the vocabulary, [docs/adr/](docs/adr/) for recorded decisions.
- **Wire formats this UI consumes** — kind-30382 Trusted Assertions and kind-10040 designation are specified in [NosFabrica/protocols](https://github.com/NosFabrica/protocols) ([trusted-assertions.md](https://github.com/NosFabrica/protocols/blob/main/specs/trusted-assertions.md); GrapeRank semantics in [graperank.md](https://github.com/NosFabrica/protocols/blob/main/specs/graperank.md)).
- **Assistants and the Treasure Map** — [docs/agents/assistants.md](docs/agents/assistants.md): read before writing a kind 10040, changing setup/Activate or the Treasure Map editor, or naming an Assistant to people.
- **The chat in the drawer** (code: `lib/assistant/`) — [docs/agents/assistant-capabilities.md](docs/agents/assistant-capabilities.md) before adding a tool or capability, [docs/agents/assistant-instructions.md](docs/agents/assistant-instructions.md) before writing anything its model is told. Instructions are markdown files read on demand; add one only for what a model can't already know ([ADR 0015](docs/adr/0015-the-assistant-is-capabilities-and-instructions.md)).
- **Back button** — [docs/agents/back-navigation.md](docs/agents/back-navigation.md): read before adding a page, tab, filter, dialog, wizard or redirect. Back undoes the last of these and finds the page as it was left; the hooks there do it, `useState` and raw `history.*` calls don't.
- **Reading Nostr data** — from the EventStore; react-query is for the HTTP API: [ADR 0005](docs/adr/0005-nostr-reads-from-the-event-store.md). Review rules: [CODING_STANDARDS.md](CODING_STANDARDS.md).
- **R&D counterpart** — [TapestryProtocol/tapestry](https://github.com/TapestryProtocol/tapestry), where protocols are piloted before adoption here.

## Agent skills

### Issue tracker

Issues and PRDs are tracked in this repo's GitHub Issues (`NosFabrica/Brainstorm-UI`) via the `gh` CLI. External PRs are **not** a triage surface. See `docs/agents/issue-tracker.md`.

### Triage labels

Five canonical triage roles, each mapped to its default label string (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout — [`CONTEXT.md`](CONTEXT.md) + [`docs/adr/`](docs/adr/) at the repo root. Both exist; extend them rather than starting a parallel glossary. See `docs/agents/domain.md`.

### Running the UI

Locally against staging, for a browser check: `docs/agents/run-ui.md`. The installed app
(PWA) — service worker, manifest, notifications — is in ARCHITECTURE.md; real-device
checks: `docs/agents/pwa-checklist.md`. Passkeys: every flow against the real backend
with `npm run e2e:local`; what only a phone can tell: `docs/agents/passkey-checklist.md`.

### Shipping to staging

PR → merge into `staging`, which deploys staging automatically once CI has rebuilt the image. By default create the PR and walk the user through the merge. See `docs/agents/staging-deploy.md`.

### Where skills load

Skills are installed into `.agents/skills/` with the `skills` CLI and pinned in `skills-lock.json`; Codex, Cursor, Copilot and Gemini CLI read that folder. Claude Code reads only `.claude/skills/`, so a skill Claude Code should load is linked there as well: today `applesauce`, `dlist-builder` and `dlist-items`.

Skills written here, to share outside the repo, live in `skills/`: `dlist-builder` designs a DList header, and `dlist-items` fits gathered material to one as items (`docs/dictionary/building-lists-with-claude.md`). They share one helper, `skills/dlist-builder/scripts/dlist.mjs`: edit it there, never in `dlist-items/scripts/`, which is a copy. `npm run build:dlist-skill` rebuilds `scripts/lib/lists.js` from the list code and copies the scripts across; run it after changing either.

## Probing Nostr data

When you need real events (what a kind looks like in practice, who publishes it, how many), fetch them from **`wss://search.brainstorm.world`**, our production relay, before trying public relays. It holds far more than they do (kind 38000: ~16.8k events vs ~750 across ~25 public relays).

- Reads without sign-in are refused as `auth-required`. Put a NIP-50 `search` token in the filter: `"include:spam"` for the whole corpus unranked (what a census wants), or `"observer:<64-hex pubkey>"` for one person's web-of-trust ranking.
- Page back with `until` (oldest `created_at` − 1) until a page comes back empty.
- Use public relays only to cross-check, or for data the production relay doesn't index.

## Signing events

Sign through `signAs()` (`client/src/accounts/signing.ts`), never `account.signEvent`/`finalizeEvent` directly — it picks the Active Account and stamps the `["client", "Brainstorm"]` tag.

## Design system

New UI uses the shared primitives (`Chip`, `StatTile`, `Card`, `SectionHeader`, tones, `SearchBox`, …) — the list and what stays bespoke: `docs/design-system.md`.

## E2E smoke (`e2e/`)

Playwright happy-path checks against **live staging**, not local — CI runs them on PRs into `main`, after each merge into `staging` once staging serves it, and on manual dispatch (`.github/workflows/e2e.yml`).

- Run: `E2E_TEST_NSEC=nsec1… npm run e2e` (`-- --ui` to watch). Signed-in specs skip without the key.
- Locally, any staging account with follows and calculated scores works — the shared CI key isn't handed out. Use a throwaway, never your real nsec.
- Specs select by `data-testid`; renaming one used under `e2e/` means updating the spec in the same change.
- Scope is happy paths only: no onboarding, payments, admin, or flows that publish to relays.
- `e2e/local/` is the exception, and never runs against staging: `npm run e2e:local` starts Postgres, Redis, a `brainstorm_server` checkout (`BRAINSTORM_SERVER_DIR`, default `../brainstorm_server`) and vite here, then drives every passkey flow — signup included, with all external hosts unresolvable. `-- --serve` keeps that stack up for a manual check.
- The test account is an ordinary non-admin user; its nsec lives only in the `staging-e2e` GitHub environment — never in files or logs.
- A failure can be staging (mid-deploy, relay/backend down) rather than the UI — check the trace before changing code.

## Deploying to staging

- `staging` is the default branch and what the staging env runs; `main` is prod.
- Branch off `staging`, PR into `staging`.
- Asked to ship a change: follow `docs/agents/staging-deploy.md` (PR → merge into `staging`; the merge deploys, so there's no deploy script to run). Default is to create the PR, then walk the user through the merge, confirming first.
- Prod: `staging` → `main` as a merge commit, never squash. Core team's call.
- Hotfix: branch off `main`, PR into `main`, then merge `main` back into `staging`.
- Never create temp/join branches for staging or ask for `ui.image.tag` to be repinned; it stays `staging`.

Deploy mechanics:
[brainstorm-k8s `docs/staging-workflow.md`](https://github.com/NosFabrica/brainstorm-k8s/blob/master/docs/staging-workflow.md).
