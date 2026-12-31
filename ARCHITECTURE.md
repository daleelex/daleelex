# Architecture

## System model

DaleelEx has four separable concerns, each in its own layer:

```
GitHub repos (catalog-info.yaml)
        ↓
    Ingestor (apps/ingestor)
    Scans repos, parses YAML, runs scorecards, writes to DB
        ↓
    Database (Postgres)
    Single source of truth for the portal's data
        ↓
    API (apps/api)
    Fastify REST service; all data access goes through here
        ↓
    Web (apps/web)
    React SPA; reads only from the API, never from the DB directly
```

Each boundary is a hard contract. The web app doesn't import Prisma. The API doesn't know about GitHub. The ingestor doesn't serve HTTP. Keeping these concerns separate is what makes the system testable, deployable independently, and understandable by a new engineer.

## Stack decisions

These are decided. Don't relitigate them in PRs unless something material has changed.

**Backend:** Node.js + TypeScript + Fastify. Schema-driven validation and built-in TypeScript types remove a whole category of bugs that Express leaves to the developer.

**Database:** PostgreSQL in all environments. Docker Compose for local dev. SQLite is not used anywhere — environment parity matters.

**ORM:** Prisma. Schema-first, typed, mature migration story.

**Frontend:** React + Vite + TypeScript. No SSR — DaleelEx is an internal app, not a public website.

**Styling:** Plain CSS with CSS variables. No utility framework.

**Auth:** Clerk for MVP. Solves SSO + user management + org support without a week of plumbing.

**Package manager:** pnpm with workspaces.

**Deployment:** Docker containers. Single VM or Railway/Fly.io to start.

**Testing:** Vitest (unit), Playwright (e2e frontend).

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

Service IDs are immutable. Names can change. Dependencies reference IDs, not names. Unknown fields produce a soft warning, not a hard error — one team's experiment shouldn't break everyone else's page.

## Catalog editing and conflicts

Services and teams record whether they are managed by DaleelEx or by a source repository.
Portal-managed entities can be edited in the application; repository-managed entities must be
changed at their source so ingestion cannot silently overwrite portal changes. Concurrent portal
edits use last-write-wins for the first implementation. Add optimistic concurrency only if real
editing conflicts justify the additional contract and UI complexity.

## Repositories waiting to be imported

The ingestor records repositories nobody has registered in `repository_candidates`, with details
suggested from GitHub, and the API serves that table to administrators. The API still never calls
GitHub. A candidate is not a service: suggestions stay out of `services` until a person accepts one.

The ingestor owns that table except for `ignored_at`, which the API sets, so an administrator's
decision survives every scan. Importing takes a lock on the candidate row, because nothing in the
schema stops two services naming the same repository. `services.imported_at` records which services
came from here, since afterwards they look like any other portal-managed one.

That matters for the one case where ingestion may take over a portal-managed service: it was
imported, and a `catalog-info.yaml` with its id appears in the repository it points at. Any other
claim on a portal service could be a copied file or a reused id, so it is refused. The write repeats
those conditions, so a service deleted or pointed at another repository during a run is left alone.
The web app only builds a link to GitHub's new-file page; a person commits the file,
and DaleelEx never needs write access to a repository.

## Sync status

The ingestor records each run in `sync_runs`, with one result per step, and the API serves the
newest to administrators. The ingestor stores a stable reason code and the web app words the advice,
so the wording can change without touching stored rows. A row is written when a run starts and
completed when it ends, and carries the schedule in force: that is what lets the API notice a
worker that died or stopped, which by definition cannot report itself.

`sync_issues` holds what is currently wrong with individual repositories and services, one row per
step, subject and reason, so a long-standing problem keeps its first-seen date. Not finding a problem
only clears it if the run could really check: a repository that could not be read keeps what was known
about its file. Causes that hit everything alike, such as a rejected token, are reported on the step
and not once per service. Messages never quote file contents, since a repository may be private.

A service's own problems are shown to everyone signed in, because an unowned service has no team to
tell. That view carries messages about the service's own `catalog-info.yaml` but not raw errors from
GitHub, which only administrators see.

Failing to write the record never stops a sync.

## Scorecard model

Scorecards tell a team whether their service meets the bar for production. Each check implements:

```typescript
interface Check {
  id: string;
  label: string;
  category: 'basics' | 'observability' | 'security' | 'reliability';
  weight: number;  // 1-10
  run(ctx: CheckContext): Promise<CheckResult>;
}
```

Each check lives in its own file under `apps/ingestor/src/checks/`. Adding a check is one file plus one registry entry — no engine changes.

Default checks (in priority order): README present, Owner assigned, Repository accessible, SLO defined, Runbook linked, Vulnerability scan clean.

A result is stored only when a check's outcome changes, so the rows double as history. The
Scorecards page replays them using today's services, checks and weights, because changes to those
are not recorded. "Got worse" compares the outcome at the start of the period with the current
one: skips, first results and message-only changes do not count.

## Database schema summary

Core tables: `services`, `teams`, `service_dependencies`, `scorecard_checks`, `scorecard_results`, `users`, `links`. Full schema in `apps/api/prisma/schema.prisma`. Every change goes through a Prisma migration — no exceptions, including in dev.

## Repo layout

```
daleelex/
├── apps/
│   ├── api/          Fastify backend
│   ├── web/          React frontend
│   └── ingestor/     Background worker
├── packages/
│   └── shared/       Shared TypeScript types
├── docker-compose.yml
├── pnpm-workspace.yaml
├── ARCHITECTURE.md   ← you are here
├── CLAUDE.md
└── README.md
```
