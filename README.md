# Brainstorm

The production web UI for **Brainstorm** — a personalized web-of-trust engine for [nostr](https://nostr.com). Live at [brainstorm.world](https://brainstorm.world).

Brainstorm computes contextual trust scores ([GrapeRank](https://github.com/NosFabrica/protocols/blob/main/specs/graperank.md)) from each observer's point of view and publishes them back to nostr as signed [Trusted Assertions](https://github.com/NosFabrica/protocols/blob/main/specs/trusted-assertions.md). This UI presents them: a search-first home that works logged-out under the NosFabrica ("house") trust perspective, full public profile pages with rank and verified follower/muter/reporter counts, and an optional NIP-07 sign-in that unlocks the personalized "My WoT" perspective, account pages, and NIP-85 service-provider activation (kind 10040). The trust model is explained for users at [/what-is-wot](https://brainstorm.world/what-is-wot).

**Stack:** React + TypeScript + Vite (app root in `client/`), Tailwind with a shared primitives layer (see [docs/design-system.md](docs/design-system.md)), served by nginx in the production container. The backend is [`NosFabrica/brainstorm_server`](https://github.com/NosFabrica/brainstorm_server), reached via `VITE_API_URL`.

## Prerequisites

- **Node 24** — the pin lives in `.nvmrc`, so `nvm use` picks it up. `package.json`
  declares `engines.node: ">=24"`.

## Develop

```bash
nvm use            # reads .nvmrc -> Node 24
npm ci             # install from the lockfile
npm run dev        # Vite dev server
npm run check      # TypeScript
npm test           # vitest
npm run build      # production build → dist/
```

## Run with Docker

```bash
docker build -t brnstui --build-arg VITE_API_URL=https://api.example123.com --build-arg VITE_NIP85_RELAY_URL=wss://nip85.example.com .
```

```bash
docker run -d -p 3000:3000 --name brainstorm-ui brnstui
```

## Configuration

Seven variables configure a deployment. Vite bakes them in at build time; the production
container additionally substitutes them into `config.js` at container start
(`docker-entrypoint.sh`), so one image can serve several environments. Both paths are
read through [`client/src/lib/runtimeEnv.ts`](client/src/lib/runtimeEnv.ts), which
prefers the runtime value and falls back to the build-time one.

| Variable                         | Meaning                                                                                                                             |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_API_URL`                   | Base URL of the brainstorm_server API                                                                                               |
| `VITE_NIP85_RELAY_URL`           | Relay where the deployment's Trusted Assertions live                                                                                |
| `VITE_NIP46_RELAY_URL`           | Relay a remote signer is paired on — unset uses `VITE_NIP85_RELAY_URL`                                                              |
| `VITE_SEARCH_RELAY_URL`          | SearchOverTrust relay (NIP-50) behind search and admin people search — unset disables both                                          |
| `VITE_TAG_RELAY_URLS`            | Comma-separated tag relays; unset falls back to the hub in `client/src/config/tagging.config.json`                                  |
| `VITE_FEATURE_AGENT_SUITE`       | Feature flag — agent suite (default off)                                                                                            |
| `VITE_FEATURE_ASSISTANTS_ADMIN`  | Feature flag — assistants admin (default off)                                                                                       |
| `VITE_FEATURE_OBSERVER_FALLBACK` | Feature flag — the morning card says Brainstorm AI writes a paper the Assistant has no key for, and offers it by name (default off) |
| `VITE_FEATURE_ASSISTANT_FOR_ALL` | Feature flag — the Assistant's chat for every signed-in reader, not only admins (default off)                                       |
| `VITE_PHOTO_SERVER`              | Blossom server (https) that checks photos, videos and audio before they show; unset → none                                          |
| `VITE_HOUSE_OBSERVER`            | House observer (64-hex) logged-out search ranks through; unset → looked up via NIP-05 `_`                                           |

## Deploying to staging

This repo uses a long-lived `staging` branch (the default branch) for the
staging environment; `main` is production. Branch off `staging` and open PRs
into it. The step-by-step flow (PR → merge, which deploys) is in
[docs/agents/staging-deploy.md](docs/agents/staging-deploy.md).

The core team promotes `staging` to `main` with a merge commit (never a
squash). Hotfixes branch off `main`, merge there, and are then merged back
into `staging`.

CI builds `ghcr.io/nosfabrica/brainstorm-ui:staging` from the branch; the
[brainstorm-k8s](https://github.com/NosFabrica/brainstorm-k8s) charts pin
`ui.image.tag: staging`, and staging rolls each new build out automatically —
there is no deploy script to run. Details in
[brainstorm-k8s `docs/staging-workflow.md`](https://github.com/NosFabrica/brainstorm-k8s/blob/master/docs/staging-workflow.md).

## Documentation

| Doc                                                                                                                                                            | What it covers                                                                                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)                                                                                                                             | The architecture overview: routing model, anonymous vs. authenticated data paths, which API each deployment points at, known backend gaps |
| [CONTEXT.md](CONTEXT.md), [docs/adr/](docs/adr/)                                                                                                               | The domain vocabulary, and the decisions behind it                                                                                        |
| [CLAUDE.md](CLAUDE.md)                                                                                                                                         | Conventions for AI agents working in this repo: issue triage, domain docs, and the design-system rules                                    |
| [docs/design-system.md](docs/design-system.md)                                                                                                                 | The shared UI primitives (Chip, StatTile, Card, SectionHeader, tones) and what stays bespoke                                              |
| [docs/brainstorm-admin-api-spec.md](docs/brainstorm-admin-api-spec.md), [docs/brainstorm-assistant-profile-spec.md](docs/brainstorm-assistant-profile-spec.md) | API contracts this UI is wired for, written for the backend                                                                               |
| [docs/nips/](docs/nips/)                                                                                                                                       | Protocol drafting (Profile Presentation pre-NIP)                                                                                          |
| [docs/decentralized-tagging/](docs/decentralized-tagging/), [docs/trust-tiers/](docs/trust-tiers/), [docs/score-display/](docs/score-display/)                 | Decision records for shipped feature areas                                                                                                |
| [docs/plans/](docs/plans/)                                                                                                                                     | Proposed feature plans awaiting review                                                                                                    |

## The wider estate

This repository is the production UI of a two-organization estate operated by one team. Protocols and features are piloted in the R&D counterpart, [`TapestryProtocol/tapestry`](https://github.com/TapestryProtocol/tapestry), then adopted here. The canonical map of the estate — every repository, deployment, and role — is [ECOSYSTEM.md](https://github.com/NosFabrica/protocols/blob/main/ECOSYSTEM.md) in [`NosFabrica/protocols`](https://github.com/NosFabrica/protocols), which also houses the wire-format specifications this UI consumes.

## License

[AGPL-3.0](LICENSE)
