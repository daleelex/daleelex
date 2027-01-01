# DaleelEx

Internal developer portal and service catalogue. Engineers use it to find every service the company runs, see who owns it, check its health score, read its docs, and understand its dependencies.

- [What it does](#what-it-does)
- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Quick start](#quick-start)
- [Environment variables](#environment-variables)
- [Workspace structure](#workspace-structure)
- [Common tasks](#common-tasks)
- [The catalog-info.yaml contract](#the-catalog-infoyaml-contract)
- [API surface](#api-surface)
- [Authentication and authorization](#authentication-and-authorization)
- [Database and migrations](#database-and-migrations)
- [TechDocs repository sync](#techdocs-repository-sync)
- [Local Jenkins integration](#local-jenkins-integration)
- [Testing](#testing)
- [CI/CD](#cicd)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

## What it does

| Area | What you get |
|------|--------------|
| **Service catalogue** | Every service with its type, tier, lifecycle, language, repository, tags, and links. Services register themselves via a `catalog-info.yaml` in their own repo, or are created directly in the portal. |
| **Ownership** | Teams own services. Each service shows its owning team; each team page shows what it runs. |
| **Dependencies** | Services declare the services they depend on, by stable ID. |
| **Scorecards** | Weighted checks (README present, owner assigned, repository accessible, SLO defined, runbook linked, no open high-severity Dependabot alerts) roll up into a health score per service. The Scorecards page shows the whole catalogue: the average over time, what got worse or better, and who is failing each check. |
| **TechDocs** | Markdown docs published from a service's own repo (`docs/**/*.md`), or uploaded through the portal. |
| **Readiness** | A checklist per service: SLO target, owner, runbook, dashboard, lifecycle. Declared in the catalog, not measured. |
| **Logs** | Paged service logs behind a stable query contract, so the backing log source can be swapped without changing the UI. |

## Architecture

Four layers, each a hard boundary:

```
GitHub repos (catalog-info.yaml)
        ↓
    Ingestor (apps/ingestor)   scans repos, parses YAML, runs scorecards, syncs docs
        ↓
    Database (Postgres)        single source of truth for the portal
        ↓
    API (apps/api)             Fastify REST service; all data access goes through here
        ↓
    Web (apps/web)             React SPA; reads only from the API, never the DB
```

The web app doesn't import Prisma. The API doesn't know about GitHub. The ingestor doesn't serve HTTP. See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full picture and the stack decisions behind it.

**Stack:** Node.js 20 · TypeScript · Fastify · Prisma · PostgreSQL 16 · React 18 · Vite · TanStack Query · React Router · Clerk (auth) · Vitest (unit) · Playwright (e2e) · pnpm workspaces.

## Prerequisites

- **Node.js 20+** — check with `node -v`
- **pnpm 9+** — `corepack enable` installs the exact pinned version from `package.json`'s `packageManager` field
- **Docker** — for local Postgres (and optionally Jenkins)
- A **Clerk** account — the free plan is enough. DaleelEx shows nothing until sign-in is set up

## Quick start

This runs the apps on your machine, with only the database in Docker. To run everything in containers instead, follow [Docker → Local development](#local-development).

### 1. Install and start the database

```bash
pnpm install
```

```bash
pnpm db:up
```

### 2. Create the settings files

```bash
cp apps/api/.env.example apps/api/.env && cp apps/web/.env.example apps/web/.env && cp apps/ingestor/.env.example apps/ingestor/.env
```

### 3. Connect sign-in

Nothing loads without this step, including the catalogue.

1. In the [Clerk dashboard](https://dashboard.clerk.com), create an application. Its **development** instance is the one that works on localhost.
2. Open its **API keys** page and copy both keys. They must come from the same application.

| Key | Goes in |
|-----|---------|
| Publishable key, `pk_test_…` | `VITE_CLERK_PUBLISHABLE_KEY` in `apps/web/.env` |
| Secret key, `sk_test_…` | `CLERK_SECRET_KEY` in `apps/api/.env` |

Anyone who can sign up to that Clerk application can read the whole catalogue. Before real users or real data go in, restrict who can sign up in Clerk's settings.

### 4. Create the tables

```bash
pnpm db:migrate
```

To look around with sample data first, also run `pnpm db:seed`. Skip it if you are going straight to your own repositories.

For a fuller catalogue (30 teams, 250 services, docs, made-up people and scorecard history), run `pnpm db:seed:demo`. It only adds rows that are missing, so re-running it keeps your edits. Add `--preview` to see what it would do, or `--remove` to take the sample data away again. It refuses to change a non-local database unless you pass `--allow-remote`; for production, use the [Demo data workflow](docs/CICD.md#9-demo-data-in-production).

### 5. Start it and sign in

```bash
pnpm dev
```

Open http://localhost:5173 and create your account. If a key is missing or wrong, the page says which one; restart `pnpm dev` after changing it.

The API runs at http://localhost:3000. The Vite dev server proxies `/api` through to it, so the browser only ever talks to one origin — the same shape Caddy serves in production.

### 6. Make yourself an administrator

Administrators can import, edit and delete services and teams. Nobody is one until you say so:

1. In DaleelEx, open **Settings → Profile** and copy your user ID.
2. In the Clerk dashboard, find that user under **Users** and set their public metadata to `{ "role": "admin" }`.
3. Reload DaleelEx.

### 7. Bring in your own services

Set `GITHUB_TOKEN` and `GITHUB_ORG` in `apps/ingestor/.env`, then scan the organisation:

```bash
pnpm docs:sync
```

Repositories with a `catalog-info.yaml` appear in the catalogue. The rest wait under **Catalog → Import from GitHub**, where an administrator can import them.

## Environment variables

Each app loads a plain `.env` from its own directory (`apps/api/src/env.ts` does this without a dotenv dependency). Copy the `.env.example` next to it and fill in the blanks. None of these files are committed.

### `apps/api/.env`

| Variable | Required | Purpose |
|----------|----------|---------|
| `DATABASE_URL` | yes | Postgres connection string. The example matches `docker-compose.yml`. |
| `CLERK_SECRET_KEY` | yes, to load any data | Verifies session tokens and resolves the caller's admin role. Without it, every endpoint that needs a sign-in, including the catalogue reads, returns `503 clerk_auth_not_configured` rather than pretending the session is bad. |
| `DALEELEX_ENCRYPTION_KEY` | to save a Jenkins token | 64 hex characters, used to encrypt the token saved in Settings. Generate one with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. If it changes, the token has to be entered again. |
| `CORS_ORIGIN` | no | Allowed browser origin. Defaults to `http://localhost:5173`. Production sets the real site origin. |
| `JENKINS_BASE_URL` | no | Jenkins instance for the health integration. |
| `JENKINS_USERNAME` | no | Jenkins user for API calls. |
| `JENKINS_API_TOKEN` | no | Jenkins API token (not the account password). |
| `LOKI_URL` | no | Loki base URL for the Logs tab. A Loki saved in Settings wins; with neither, the tab shows sample lines. |
| `LOKI_SERVICE_LABEL` | no | Stream label holding the service ID. Defaults to `service_id`. |
| `ASSISTANT_BASE_URL` | for the assistant | Ollama-compatible model endpoint, e.g. `http://10.0.0.5:11434`. Keep it private: only the API calls it. Unset → the assistant answers `503 assistant_not_configured`. |
| `ASSISTANT_MODEL` | for the assistant | Model name the endpoint serves, e.g. a small instruct model. |
| `ASSISTANT_TIMEOUT_MS` | no | How long to wait for an answer. Defaults to `60000`. |
| `ASSISTANT_MAX_CONTEXT_CHARS` | no | Catalogue text sent to the model per question, in characters. Defaults to `12000`; lower it (e.g. `3000`) on a CPU-only host, at the cost of fewer sources per answer. |
| `ASSISTANT_MAX_CONCURRENCY` | no | Answers generated at once; beyond it, `503 assistant_overloaded`. Defaults to `2`. |
| `DALEELEX_ADMIN_API_TOKEN` | no | Static-token admin guard (`apps/api/src/auth.ts`). Route authorization is Clerk-based today — see [Authentication and authorization](#authentication-and-authorization). |

### `apps/web/.env`

| Variable | Required | Purpose |
|----------|----------|---------|
| `VITE_CLERK_PUBLISHABLE_KEY` | yes, to boot | Clerk publishable key (`pk_…`). Publishable, not secret — Vite bakes `VITE_*` values into the client bundle at build time, so the build needs it present. |

### `apps/ingestor/.env`

| Variable | Required | Purpose |
|----------|----------|---------|
| `DATABASE_URL` | yes | Same Postgres as the API. |
| `GITHUB_TOKEN` | for any sync | Token with read access to the repositories being scanned. The vulnerability scorecard check also needs read access to Dependabot alerts; without it that check is skipped, not failed. |
| `GITHUB_API_URL` | no | Defaults to `https://api.github.com`; override for GitHub Enterprise. |
| `GITHUB_ORG` | for catalog sync | Organisation to scan for `catalog-info.yaml` and for repositories to import. Unset disables both. |
| `CATALOG_SYNC_REF` | no | Branch/tag/commit to read `catalog-info.yaml` from. Defaults to each repo's default branch. |
| `DOCS_SYNC_REF` | no | Git ref to sync docs from. Defaults to `HEAD`. |
| `INGEST_INTERVAL_MINUTES` | no | Minutes between runs. Unset runs once and exits, which is what `pnpm docs:sync` wants; production sets `60` so the ingestor stays up and repeats. |

## Workspace structure

```
daleelex/
├── apps/
│   ├── api/                     Fastify backend
│   │   ├── prisma/              schema.prisma, migrations, seed.ts
│   │   └── src/
│   │       ├── routes/          one file per resource (services, teams, docs, …)
│   │       ├── logs/            pluggable log sources behind one interface
│   │       ├── integrations/    Jenkins client
│   │       ├── auth.ts,
│   │       │   clerkAuth.ts     request guards
│   │       └── apiError.ts      the shared error envelope
│   ├── web/                     React frontend
│   │   └── src/
│   │       ├── pages/           one page component + its CSS per route
│   │       ├── components/      shared UI
│   │       └── lib/             API client, hooks, helpers
│   └── ingestor/                Background repo-scanning worker
├── packages/
│   └── shared/                  TypeScript types shared across apps (@daleelex/shared)
├── docs/CICD.md                 pipeline reference
├── scripts/deploy-remote.sh     what runs on the production VM
├── docker-compose.yml           the containers; dev and prod each add an overlay
├── ecosystem.config.cjs         pm2 process definitions for production
├── ARCHITECTURE.md
└── README.md
```

Request and response types live in `packages/shared` so the API and the web app can't drift apart silently — if a response shape changes, both ends fail to typecheck.

## Common tasks

| Task | Command |
|------|---------|
| Start all apps | `pnpm dev` |
| Build everything | `pnpm build` |
| Run all tests | `pnpm test` |
| Lint everything | `pnpm lint` |
| Typecheck everything | `pnpm typecheck` |
| Format with Prettier | `pnpm format` |
| Check formatting (what CI runs) | `pnpm format:check` |
| Start Postgres | `pnpm db:up` |
| New DB migration | `pnpm db:migrate` |
| Seed the database | `pnpm db:seed` |
| Add the large demo data set | `pnpm db:seed:demo` |
| Remove the sample data | `pnpm db:seed:demo --remove` |
| Sync repository docs | `pnpm docs:sync` |
| Run one workspace's tests | `pnpm --filter @daleelex/api test` |
| Browser e2e suite | `pnpm --filter @daleelex/web e2e` |

## The catalog-info.yaml contract

Services register themselves by placing a `catalog-info.yaml` at the root of their repository:

```yaml
apiVersion: daleelex.io/v1
kind: Service
metadata:
  id: svc-auth-001          # stable — never changes
  name: Authentication Gateway
  description: |
    OAuth2 / OIDC gateway handling SSO and token issuance.
spec:
  type: api                 # api | db | web | ml | tool
  tier: 1                   # 1 | 2 | 3
  lifecycle: production     # production | beta | deprecated
  owner: platform-identity  # must match a team ID
  language: Go
  repository: platform/auth-gateway
  slo:
    target: "99.95%"
    window: 30d
  tags: [critical, security]
  links:
    - url: https://runbook.internal/auth
      title: Runbook
      type: runbook
  dependencies:
    - svc-gw-005
```

Rules that matter:

- **Service IDs are immutable.** Names can change; IDs never do.
- **Dependencies reference IDs, not names.**
- **Unknown fields are a soft warning, not a hard error** — one team's experiment shouldn't break everyone else's page.
- **Provenance is tracked.** Entities record whether they're portal-managed or repository-managed. Repository-managed entities must be changed at their source, so ingestion can't silently overwrite a portal edit.

### Running ingestion

Set `GITHUB_ORG` and run the ingestor. It lists every non-archived repository in the
organisation, reads `catalog-info.yaml` from each (a repository without one is simply not
registered), and upserts the services it finds as repository-managed.

```bash
pnpm docs:sync -- --dry-run   # report what would change, write nothing
pnpm docs:sync                # apply, then sync TechDocs as before
```

Behaviour worth knowing before you point it at a real organisation:

- A file that fails validation is reported and skipped; the rest of the run continues.
- An `owner` that doesn't match a team imports the service **unowned**, with a warning, rather than dropping it.
- A service id already managed in the portal is **not** taken over, even after the service is deleted
  there; the file needs a different id. The one exception is a service
  [imported from that same repository](#handing-an-imported-service-to-its-repository).
- If two repositories claim the same id, the first alphabetically wins and the other is reported.
- Links and dependencies are replaced wholesale on each run — neither has a stable identity in the
  file, so they are not diffed.
- A dependency on a service outside the catalogue is reported and dropped, not created as a stub.
- A repository-managed service that no repository declares any more — its `catalog-info.yaml` was
  removed, or the repository archived or deleted — is retired: soft-deleted, so it leaves the
  portal but keeps its history, and returns if a repository declares it again.
- A service is only retired when the run could tell it was gone. A file that failed to download or
  to validate keeps its service, and a run that finds no catalog files at all retires nothing,
  since that points at the token or `GITHUB_ORG` rather than at every service being withdrawn.
- Portal-managed services are never retired by ingestion.

### Checking that sync works

Administrators can see how the last run went under **Settings → GitHub sync**: whether repositories,
docs and scorecards were each updated, what to do about a step that failed, and a warning when a
scheduled run is overdue or never finished.

- The three steps are independent, so GitHub refusing the repository list does not stop the others.
- A rejected token or a rate limit ends a step early, since every further request would fail too.
- Below the steps, each repository or service with a problem is listed with the reason and the fix.
  One leaves the list only when a later run checks it again and finds it fixed, so an outage does not
  clear it.
- Everyone signed in sees a service's own problems on its page, without the raw errors. The Docs and
  Scorecard tabs also say when the last sync could not update them.
- Administrators get a notice on the Catalog page when sync failed, is overdue or never finished.
- Runs are kept for 30 days. A `--dry-run` is not recorded.
- If the database is down, nothing can be recorded; that only shows in the ingestor's log.

### Finding repositories to import

Each run also records the repositories that have no `catalog-info.yaml` and that no service points
at. Administrators see them under **Catalog → Import from GitHub**, with a suggested service ID and
name, and the teams on the last catch-all (`*`) line of CODEOWNERS as possible owners. From there an
administrator can import repositories as portal-managed services, one or many at a time, or ignore
the ones that are not services.

- Type, tier and lifecycle have to be chosen, because GitHub says nothing about them. A CODEOWNERS
  team that DaleelEx does not have is only created when someone picks it.
- Repositories are imported independently. One that fails, say because its ID is taken, stays on the
  list with the reason and does not hold up the others.
- Ignored repositories stay ignored across runs until someone puts them back.
- Archived repositories are left out, and forks are hidden until you ask for them.
- CODEOWNERS is only read again after a push, so later runs cost far fewer requests than the first.
- A repository leaves the list once it is in the catalogue, archived or deleted. A run in which
  GitHub lists no repositories at all removes nothing.

### Handing an imported service to its repository

An imported service starts out managed in the portal. Its details panel offers **Create file on
GitHub**, which opens GitHub's new-file page with a `catalog-info.yaml` already describing the
service. Once that file is on the default branch, the next run makes the service
repository-managed, and from then on it is edited there.

- The service is only handed over if it was imported, and the file has the same id and sits in the
  repository the service points at. Services created by hand in the portal are never taken over.
- The file replaces the service's details, including anything changed in the portal after the file
  was generated. Scorecard history and documents are kept.
- A file with a different id adds a second service, and the run warns about it.
- From then on the usual rules apply: removing the file retires the service.

DaleelEx registers itself: see [catalog-info.yaml](./catalog-info.yaml) at the repository root.

## API surface

All routes are served under the `/api/v1` prefix.

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| `GET` | `/health` | — | Liveness check; used by CI and the deploy health gate. |
| `GET` | `/stats` | signed in | Portal-wide counts and rollups. |
| `GET` | `/services` | signed in | List services with their teams, tags, and scores. |
| `POST` | `/services` | admin | Create a portal-managed service. |
| `PATCH` | `/services/:id` | admin | Update a portal-managed service. |
| `DELETE` | `/services/:id` | admin | Delete a portal-managed service. |
| `GET` | `/services/:id/scorecard` | signed in | Latest scorecard results for one service. |
| `GET` | `/scorecards/summary` | signed in | Every service's score and each check's pass rate. |
| `GET` | `/scorecards/changes` | signed in | Checks that got worse or better over the last `days` (1–365, default 30). |
| `GET` | `/scorecards/trend` | signed in | Average score per day over the last `days` (1–365, default 30). |
| `GET` | `/services/:id/logs` | signed in | Paged logs for one service. |
| `GET` | `/teams` | signed in | List teams. |
| `POST` | `/teams` | admin | Create a team. |
| `PATCH` | `/teams/:id` | admin | Update a team. |
| `DELETE` | `/teams/:id` | admin | Delete a portal-managed team that owns no services. |
| `GET` | `/import/repositories` | admin | GitHub repositories not in the catalogue yet, with suggested details. |
| `POST` | `/import/repositories` | admin | Import up to 500 of them as services; reports each one's outcome. |
| `POST` | `/import/repositories/ignore` | admin | Ignore repositories, or put them back on the list. |
| `GET` | `/docs` | signed in | TechDocs index across services. |
| `GET` | `/services/:id/docs` | signed in | Documents for one service. |
| `GET` | `/services/:id/docs/:docId` | signed in | One document. |
| `POST` | `/services/:id/docs` | signed in | Upload a document to a service. |
| `PATCH` | `/services/:id/docs/:docId` | signed in | Edit an uploaded document. |
| `GET` | `/me` | signed in | The current Clerk user as the portal sees them. |
| `POST` | `/assistant/query` | signed in | Ask the read-only assistant a question; see [Assistant](#assistant). |
| `GET` | `/integrations/jenkins` | signed in | Current Jenkins configuration. |
| `PUT` | `/integrations/jenkins` | admin | Update Jenkins configuration. |
| `POST` | `/integrations/jenkins/test` | admin | Test a Jenkins connection. |
| `GET` | `/integrations/jenkins/health` | signed in | Jenkins reachability for the Health & SLO page. |
| `GET` | `/integrations/loki` | admin | Current Loki configuration and where it comes from. |
| `PUT` | `/integrations/loki` | admin | Save the Loki URL and service label. |
| `DELETE` | `/integrations/loki` | admin | Remove the saved Loki configuration. |
| `POST` | `/integrations/loki/test` | admin | Test a Loki connection. |

Errors use one envelope everywhere ([apiError.ts](apps/api/src/apiError.ts)):

```json
{
  "error": {
    "code": "admin_forbidden",
    "message": "This action requires an administrator account.",
    "details": {}
  }
}
```

Client code should branch on `error.code`, never on the message text.

## Authentication and authorization

Sign-in is [Clerk](https://clerk.com). The web app holds the session; the API verifies the bearer token on every guarded request.

Three levels:

- **Public** — `/health` only.
- **Signed in** (`requireClerkUser`) — reading the catalogue, teams, stats, scorecards and docs, plus `/me`, service logs, doc upload and edit. Missing token → `401 missing_session_token`; bad token → `401 invalid_session_token`.
- **Admin** (`requireClerkAdmin`) — creating, updating, and deleting services and teams. An admin is a Clerk user whose `publicMetadata.role` is `"admin"`; [Make yourself an administrator](#6-make-yourself-an-administrator) shows how to set it. Non-admin → `403 admin_forbidden`.

Misconfiguration is reported as a server problem, not a user problem: with no `CLERK_SECRET_KEY`, guarded routes return `503 clerk_auth_not_configured` instead of telling a perfectly valid user their session expired.

## Database and migrations

PostgreSQL in every environment — no SQLite anywhere, because environment parity matters. Prisma is the ORM; the schema lives in [schema.prisma](apps/api/prisma/schema.prisma).

Core models: `Team`, `Service`, `ServiceDependency`, `Link`, `ScorecardCheck`, `ScorecardResult`, `ServiceDoc`, `User`, `IntegrationConfig`, `RepositoryCandidate`.

**Every schema change goes through a Prisma migration — no exceptions, including in dev.**

```bash
pnpm db:migrate
```

That creates the migration, applies it, and regenerates the client. Commit the generated migration directory alongside the schema change. To reset a local database to a clean seeded state:

```bash
pnpm --filter @daleelex/api exec prisma migrate reset
```

## TechDocs repository sync

Services with an `org/repo` value in their `repository` field can publish Markdown from `docs/**/*.md`. Set `GITHUB_TOKEN` in `apps/ingestor/.env` with read access to those repositories, then run:

```bash
pnpm docs:sync
```

Each sync reads documents at a stable commit, updates changed pages, and removes pages that no longer exist in the repository. Repository-relative links and images resolve against that same commit when rendered in the portal.

## Loki integration

Each service's Logs tab reads from Grafana Loki. An administrator connects it under **Settings → Integrations → Loki** by entering the Loki URL and the stream label that carries the catalog service ID (`service_id` by default); the change applies immediately, without restarting the API. `LOKI_URL` and `LOKI_SERVICE_LABEL` in the API's environment act as a fallback when nothing is saved. With neither, the Logs tab shows generated sample lines, under a notice saying they are not real. Loki authentication is not supported yet.

See [docs/LOGS.md](./docs/LOGS.md) for how services label their logs, how to try it locally, and troubleshooting.

## Assistant

The **Ask DaleelEx** button opens a chat drawer that answers questions from the catalogue (services, owners, teams, dependencies, scorecards) and TechDocs, with links to the sources it used. It runs on a self-hosted, Ollama-compatible model, so there is no per-request cost.

For each question the API finds matching records with Postgres full-text search (plus the full list when the question is about teams or services in general), sends at most ~12,000 characters of that context to the model (`ASSISTANT_MAX_CONTEXT_CHARS`), and returns the answer with citations. When nothing matches, or the model says the context is not enough, the answer is *"I couldn't find enough information in DaleelEx."* It is read-only by construction: retrieval only reads, the model receives text and no tools, and logs, users and integration settings are never part of the context. Questions and answers are not stored; the conversation lives in the browser tab and each question is answered on its own.

Failures use stable codes: `assistant_not_configured` (503), `assistant_unavailable` (502), `assistant_timeout` (504) and `assistant_overloaded` (503, with `Retry-After`).

To try it locally, run [Ollama](https://ollama.com), pull a small instruct model, and set `ASSISTANT_BASE_URL=http://localhost:11434` and `ASSISTANT_MODEL` in `apps/api/.env`.

Answers are capped at 300 tokens, and a capped answer ends in `…`. Each request asks Ollama to keep the model loaded, so it holds its memory until Ollama restarts or `ollama stop <model>` is run.

## Jenkins integration

The API can report the health of a Jenkins instance. Set `JENKINS_BASE_URL`, `JENKINS_USERNAME`, and `JENKINS_API_TOKEN` in `apps/api/.env` (or the root `.env` when running under Compose) and point them at an existing instance. The Health & SLO page shows the resulting connection status via `GET /api/v1/integrations/jenkins/health`.

Compose no longer ships a local Jenkins container. It published `0.0.0.0:8080`, which collided with the web container in the production overlay, and it was a heavyweight thing to start for a feature most work never touches.

## Testing

| Layer | Tool | Command |
|-------|------|---------|
| Unit / integration | Vitest | `pnpm test` |
| Browser e2e | Playwright (Chromium) | `pnpm --filter @daleelex/web e2e` |

The Vitest suites run without a database: API route tests mock `./db.js` and `@clerk/backend`, so `pnpm test` needs nothing running. Real database and migration behaviour is only exercised by the Playwright e2e job, which seeds a live Postgres and boots the actual API against it.

Test files are named for what they prove, not what they touch: `catalogAdminAuthorization.test.ts` asserts that catalogue mutations reject non-admins, and reads that way in the output.

## Docker

All three apps ship as container images. This runs alongside the pm2 deploy rather than replacing it — nothing about `ecosystem.config.cjs`, `cd.yml`, or the host Caddy changed.

### Local development

Only Docker is needed, not Node.js or pnpm.

1. Create the settings file:

   ```bash
   cp .env.docker.example .env
   ```

2. Put both Clerk keys in that `.env`. [Connect sign-in](#3-connect-sign-in) shows where to get them. Under Compose they go in this one file; the API does not read them from `apps/api/.env`.

3. Start everything. The first build can take a few minutes:

   ```bash
   docker compose up -d --build
   ```

4. Open http://localhost:5173, create your account and [make yourself an administrator](#6-make-yourself-an-administrator).

The API container creates the tables, and applies any new migrations, each time it starts. To add sample data:

```bash
docker compose exec api pnpm --filter @daleelex/api prisma db seed
```

After changing `.env`, run `docker compose up -d` again. If something does not come up, `docker compose logs api` usually says why. `docker compose down` stops everything and keeps the data; adding `-v` deletes the data too.

Source is bind-mounted and the watchers run inside the containers, so editing a file on the host reloads the service: `tsx watch` for the API, Vite HMR for the web app. The web app is on http://localhost:5173, the API on http://localhost:3000, Postgres on 5432.

The ingestor is a one-shot job rather than a service, so it sits behind a Compose profile and is not started by `up`. Set `GITHUB_TOKEN` and `GITHUB_ORG` in `.env`, then:

```bash
docker compose build ingestor && docker compose run --rm ingestor
```

The explicit build matters: `up --build` skips services in inactive profiles, so without it `run` silently reuses the previous image.

Each service masks its `node_modules` with an anonymous volume, so the host's macOS build never shadows the container's Linux one. Those volumes survive `--build`, which means after changing dependencies you need `docker compose up -d --build -V` (`-V` renews them). The symptom of forgetting is a module that is definitely installed being reported missing.

### Production

```bash
export DALEELEX_TAG=<git-sha>
docker compose -f docker-compose.yml -f docker-compose.prod.yml pull
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

Naming both files is required, not stylistic: Compose auto-loads `docker-compose.override.yml`, and there is no implicit way to opt out, so a plain `up` on the VM would inherit the dev bind mounts. `DALEELEX_TAG` has no default and the stack refuses to start without it — deploying should name an exact commit.

Only the web container publishes a port, bound to `127.0.0.1:8080`, and Caddy stays on the host proxying into it. The API and Postgres have no host port at all; nginx inside the web container reaches the API over the Compose network.

In production, migrations are never run automatically on container start — a bad migration would otherwise take the service down on every restart with no review step:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml \
  run --rm --entrypoint sh api -c './node_modules/.bin/prisma migrate deploy'
```

### Images and architectures

Images are published to GHCR as `ghcr.io/daleelex/daleelex-{api,web,ingestor}`, tagged with both the git SHA and `latest`, built for `linux/amd64` and `linux/arm64`. The arm64 half is what the Ampere production VM runs; amd64 covers developer machines and CI runners.

`apps/api/prisma/schema.prisma` therefore lists four `binaryTargets`. The two `-musl-` ones exist because the images are Alpine: Prisma's glibc engines will not load there, and the failure is a runtime `could not locate the Query Engine` on every database call rather than a build error.

To build and push by hand — normally CI's job:

```bash
VITE_CLERK_PUBLISHABLE_KEY=pk_live_... ./scripts/build-images.sh
```

The web image bakes its Clerk key in at build time, because Vite inlines `VITE_*` into the bundle. A published web image is therefore pinned to one Clerk instance and cannot be repointed at another without rebuilding. Dev is unaffected — `vite dev` reads the variable at process start.

> **After the first successful push, confirm each package is private.** GHCR packages default to the source repository's visibility, but this is worth checking rather than assuming: GitHub → Packages → each of the three → Package settings → Danger Zone → Change visibility.

## CI/CD

- **CI** (`.github/workflows/ci.yml`) runs on every pull request and every push to `master`: `lint`, `typecheck`, `test`, and `e2e` as four independent jobs, so a slow one never blocks a fast one from reporting. A concurrency group cancels superseded runs. On a push to `master` — never on a pull request — a fifth job, `images`, builds and pushes the three multi-arch images to GHCR once all four have passed. It authenticates with the built-in `GITHUB_TOKEN` and `packages: write`; no registry secret is involved.
- **CD** (`.github/workflows/cd.yml`) is dispatched manually from the Actions tab. It builds a release tarball, rsyncs it to the VM, runs `prisma migrate deploy`, swaps the `current` symlink, reloads pm2, and health-checks the API before declaring success. **CD does not verify that the chosen ref passed CI — check that yourself.**

One thing worth knowing before debugging a red build: every CI job that touches Prisma-typed code runs `prisma generate` explicitly, because `@prisma/client`'s `postinstall` doesn't reliably fire under `pnpm install --frozen-lockfile` here. If you see `TS7006: Parameter '...' implicitly has an 'any' type` on a callback that looks correct, check that `prisma generate` ran in that job before suspecting the application code.

Both workflows read the web app's Clerk publishable key from repository **variables** (Settings → Secrets and variables → Actions → Variables) rather than secrets, since publishable keys are meant to ship in client bundles — but they read *different* ones, and the two are not interchangeable. CD uses `VITE_CLERK_PUBLISHABLE_KEY`, a production-instance `pk_live_` key, and fails before building if it is unset. CI's `e2e` job uses `VITE_CLERK_PUBLISHABLE_KEY_CI`, which must be a **development**-instance `pk_test_` key: the suite serves the app from `http://localhost:4173`, and Clerk production instances are bound to their own domain over HTTPS, so a `pk_live_` key there leaves ClerkJS unable to load and the smoke test failing as though routing were broken. See [docs/CICD.md](docs/CICD.md) for the full explanation.

Full details, including secret setup and rollback, are in [docs/CICD.md](docs/CICD.md).

## Troubleshooting

**`pnpm dev` starts but the web app can't reach the API.** Confirm the API is listening on 3000 (`curl http://localhost:3000/api/v1/health`) and that `CORS_ORIGIN` in `apps/api/.env` is empty or set to `http://localhost:5173`.

**An edit does not reload inside Docker.** With Colima on macOS, a file that is replaced rather than saved in place, as `sed -i` and `git checkout` do, may not be noticed. Save it again, or run `docker compose restart api`.

**The API container keeps failing on a migration.** `docker compose logs api` names it. If the local data does not matter, `docker compose down -v` followed by `docker compose up -d` starts again from an empty database.

**`Can't reach database server at localhost:5432`.** Either `pnpm db:up` hasn't run, or another Postgres is already bound to 5432 and shadowing the container. Check with `lsof -i :5432`.

**`TS7006: implicitly has an 'any' type` on Prisma results.** The Prisma Client wasn't generated. Run `pnpm --filter @daleelex/api exec prisma generate`.

**`Cannot find module '.prisma/client/default'` after a build.** Same cause in a deployed artifact — `pnpm deploy` builds an independent `node_modules` tree, so the client has to be generated inside it.

**The app shows "Set up sign-in" instead of the catalogue.** A Clerk key is missing or wrong; the page says which. `VITE_CLERK_PUBLISHABLE_KEY` must be present at *build* time for the web app; `CLERK_SECRET_KEY` at *run* time for the API.

**"Sign-in could not be verified".** The API has a Clerk key but rejects your session. Usually the secret key is wrong, the two keys come from different Clerk applications, or one is a development key and the other a production one.

**A migration fails on a dirty local database.** `pnpm --filter @daleelex/api exec prisma migrate reset` drops, re-migrates, and re-seeds. Never run reset against anything but a local database.

## Contributing

Contributions are welcome. Start with [CONTRIBUTING.md](./CONTRIBUTING.md) — it covers the branching model, commit conventions, the vertical-slice discipline, and what a PR needs to pass review. In short:

1. Branch from `master`.
2. Write a plan before implementing non-trivial changes.
3. Ship in vertical slices — each commit takes one thin capability end to end.
4. Every schema change goes through a Prisma migration, no exceptions.
5. Run `pnpm lint`, `pnpm typecheck`, and `pnpm test` before opening a PR.

## License

MIT — see [LICENSE](./LICENSE).
