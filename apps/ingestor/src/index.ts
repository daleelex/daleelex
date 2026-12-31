import './env.js';
import { Prisma, PrismaClient } from '@prisma/client';
import type { ManagementSource } from '@daleelex/shared';
import { GitHubDocsClient } from './githubDocs.js';
import { GitHubCatalogClient, type RepositoryListing } from './githubCatalog.js';
import { planCatalogSync, type ServiceRecord } from './catalogSync.js';
import { ownerSlugs, planDiscovery } from './discovery.js';
import { GitHubRepositoryClient } from './githubRepositories.js';
import { checks } from './checks/index.js';
import { isDemoRepository } from './checks/repository.js';
import { changedResults, runChecks, type StoredResult } from './scorecard.js';
import { blocksEverything } from './github.js';
import { describeProblem, type Problem } from './problem.js';
import { parseIntervalMinutes } from './schedule.js';
import {
  finishRun,
  runStep,
  startRun,
  stepOff,
  type StepOutcome,
  type StepReport,
} from './syncRun.js';
import { repositorySubject, serviceSubject, type IssueLog } from './syncIssues.js';

let prisma: PrismaClient | undefined;

function log(event: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ event, ...fields }));
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const intervalMinutes = parseIntervalMinutes(process.env.INGEST_INTERVAL_MINUTES);
  const dryRun = process.argv.includes('--dry-run');

  if (!databaseUrl) {
    log('ingestor.skipped', { message: 'Set DATABASE_URL to enable the ingestor.' });
    // A scheduled worker with nothing to connect to is misconfigured. Exiting
    // cleanly would look like a healthy run to whatever supervises it.
    if (intervalMinutes !== null) process.exitCode = 1;
    return;
  }

  prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  const client = prisma;

  if (intervalMinutes === null || dryRun) {
    if ((await runOnce(client, dryRun, null)) > 0) process.exitCode = 1;
    return;
  }

  // Scheduled mode: stay up and repeat. A supervisor's stop signal has to cut
  // the wait short, or a deploy would hang until the next run was due.
  let stopping = false;
  let wake: (() => void) | undefined;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      stopping = true;
      wake?.();
    });
  }

  log('ingestor.scheduled', { intervalMinutes });
  while (!stopping) {
    try {
      const failures = await runOnce(client, false, intervalMinutes);
      log('ingestor.run-completed', { failures });
    } catch (error) {
      // One bad run (database restarting, GitHub down) must not end the
      // schedule; the next run is the retry.
      log('ingestor.run-failed', { message: errorMessage(error) });
    }
    if (stopping) break;

    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, intervalMinutes * 60_000);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  log('ingestor.stopped');
}

/**
 * One full pass, recorded so that administrators can see in the portal how it
 * went. Returns the failure count.
 */
async function runOnce(client: PrismaClient, dryRun: boolean, intervalMinutes: number | null) {
  if (dryRun) return countFailures(await runSteps(client, true));

  // The record is about the sync, never a reason to skip it.
  let runId: number | null = null;
  try {
    runId = await startRun(client, new Date(), intervalMinutes);
  } catch (error) {
    log('ingestor.record-failed', { message: errorMessage(error) });
  }

  const steps = await runSteps(client, false);

  if (runId !== null) {
    try {
      await finishRun(client, runId, steps);
    } catch (error) {
      log('ingestor.record-failed', { message: errorMessage(error) });
    }
  }
  return countFailures(steps);
}

/** A malformed catalog file is its team's to fix, so it does not fail the run. */
function countFailures(steps: StepReport[]) {
  return steps.reduce(
    (total, { result: { status, failed } }) => total + (failed || (status === 'failed' ? 1 : 0)),
    0,
  );
}

/** Catalogue, documentation, scorecards. One failing does not stop the next. */
async function runSteps(client: PrismaClient, dryRun: boolean): Promise<StepReport[]> {
  const githubToken = process.env.GITHUB_TOKEN;
  const apiUrl = process.env.GITHUB_API_URL;

  const org = process.env.GITHUB_ORG;
  const steps: StepReport[] = [];
  const report = (event: string) => (error: unknown) =>
    log(event, { message: errorMessage(error) });

  if (!githubToken) {
    log('github.disabled', {
      message: 'Set GITHUB_TOKEN to sync the catalogue and documentation from repositories.',
    });
    steps.push(stepOff('catalog', 'no_token'));
  } else if (org) {
    const github = new GitHubCatalogClient(githubToken, apiUrl);
    steps.push(
      await runStep(
        'catalog',
        (issues) => syncCatalog(client, github, org, dryRun, issues),
        report('catalog.step-failed'),
      ),
    );
  } else {
    log('catalog.disabled', {
      message: 'Set GITHUB_ORG to ingest catalog-info.yaml files from an organisation.',
    });
    steps.push(stepOff('catalog', 'no_org'));
  }

  if (dryRun) {
    log('techdocs.skipped', { message: 'Dry run; documentation sync not attempted.' });
    log('scorecard.skipped', { message: 'Dry run; checks not run.' });
    return steps;
  }

  steps.push(
    githubToken
      ? await runStep(
          'docs',
          (issues) => syncTechDocs(client, new GitHubDocsClient(githubToken, apiUrl), issues),
          report('techdocs.step-failed'),
        )
      : stepOff('docs', 'no_token'),
  );
  // Last, so checks see the catalogue this run just wrote. Most checks read
  // only the catalogue, so they run without a token too; the ones that need
  // GitHub skip themselves.
  steps.push(
    await runStep(
      'scorecards',
      (issues) =>
        syncScorecards(
          client,
          githubToken ? new GitHubRepositoryClient(githubToken, apiUrl) : null,
          issues,
        ),
      report('scorecard.step-failed'),
    ),
  );
  return steps;
}

/**
 * Reads every catalog-info.yaml in the organisation and writes the services it
 * declares. The repositories are the source of truth here: a service only
 * reaches the catalogue because some repo claims it.
 */
async function syncCatalog(
  client: PrismaClient,
  github: GitHubCatalogClient,
  org: string,
  dryRun: boolean,
  issues: IssueLog,
): Promise<StepOutcome> {
  // Same escape hatch as DOCS_SYNC_REF: normally the default branch, but a
  // branch can be named while testing a change to the contract.
  const ref = process.env.CATALOG_SYNC_REF;
  const startedAt = new Date();
  const listings = await github.listRepositories(org);
  const repositories = listings.map((listing) => listing.repository);
  const files = [];
  const unreadable = new Set<string>();
  let failed = 0;
  let problem: Problem | null = null;

  for (const repository of repositories) {
    try {
      const file = await github.fetchCatalogFile(repository, ref);
      if (file) files.push(file);
    } catch (error) {
      failed += 1;
      unreadable.add(repository);
      issues.addError(repositorySubject(repository), error);
      problem ??= describeProblem(error);
      log('catalog.failed', { repository, message: errorMessage(error) });
    }
  }

  const [teams, existing] = await Promise.all([
    client.team.findMany({ select: { id: true } }),
    client.service.findMany({
      select: {
        id: true,
        managementSource: true,
        repository: true,
        deletedAt: true,
        importedAt: true,
      },
    }),
  ]);
  const imported = new Map(
    existing
      .filter(
        (service) =>
          service.managementSource === 'portal' && service.importedAt && !service.deletedAt,
      )
      .map((service) => [service.id, service.repository]),
  );

  const plan = planCatalogSync({
    files,
    knownTeamIds: new Set(teams.map((team) => team.id)),
    existing: new Map(
      existing.map((service) => [service.id, service.managementSource as ManagementSource]),
    ),
    imported,
    retirable: new Map(
      existing
        .filter((service) => service.managementSource === 'repository' && !service.deletedAt)
        .map((service) => [service.id, service.repository]),
    ),
    unreadable,
  });

  for (const { repository, messages } of plan.warnings) {
    for (const message of messages) log('catalog.warning', { repository, message });
    issues.add(repositorySubject(repository), 'file_warnings', messages);
  }
  // A malformed file is that team's problem to fix — it must not stop the rest
  // of the catalogue from syncing, so these are reported, not counted as failures.
  for (const { repository, reasons } of plan.skipped) {
    log('catalog.skipped', { repository, reasons });
    issues.add(repositorySubject(repository), 'invalid_files', reasons);
  }

  const written: ServiceRecord[] = [];
  let handedOver = 0;
  for (const record of plan.upserts) {
    const { service, links, dependencies, handover } = record;
    if (dryRun) {
      log(handover ? 'catalog.would-hand-over' : 'catalog.would-sync', {
        serviceId: service.id,
        repository: service.repository,
        name: service.name,
        ownerTeamId: service.ownerTeamId,
        links: links.length,
        dependencies,
      });
      continue;
    }

    const fields = { ...service, managementSource: 'repository' as const };
    if (handover) {
      // The portal can still change this row, and may have since it was read.
      // Restating the conditions keeps a service deleted a moment ago deleted.
      const { count } = await client.service.updateMany({
        where: {
          id: service.id,
          managementSource: 'portal',
          importedAt: { not: null },
          deletedAt: null,
          repository: imported.get(service.id),
        },
        data: fields,
      });
      if (count === 0) {
        log('catalog.handover-held', {
          serviceId: service.id,
          repository: service.repository,
          message: 'The service changed in the portal during this run; the next run will retry.',
        });
        continue;
      }
      handedOver += 1;
      written.push(record);
      log('catalog.handed-over', { serviceId: service.id, repository: service.repository });
      continue;
    }

    await client.service.upsert({
      where: { id: service.id },
      create: fields,
      // A repository that comes back after a removal should return to the
      // catalogue rather than stay soft-deleted.
      update: { ...fields, deletedAt: null },
    });
    written.push(record);
    log('catalog.synced', { serviceId: service.id, repository: service.repository });
  }

  // Links and dependencies go in a second pass: a dependency's target row has
  // to exist before the join row pointing at it can.
  if (!dryRun) {
    for (const { service, links, dependencies } of written) {
      await client.$transaction([
        // Neither has a stable identity in the file, so each service's set is
        // replaced wholesale rather than diffed.
        client.link.deleteMany({ where: { serviceId: service.id } }),
        client.link.createMany({
          data: links.map((link) => ({ serviceId: service.id, ...link })),
        }),
        client.serviceDependency.deleteMany({ where: { serviceId: service.id } }),
        client.serviceDependency.createMany({
          data: dependencies.map((dependsOnId) => ({ serviceId: service.id, dependsOnId })),
        }),
      ]);
    }
  }

  if (plan.retirementsHeld) {
    log('catalog.retirement-held', { message: plan.retirementsHeld });
    problem ??= { reason: 'nothing_found', detail: plan.retirementsHeld };
  }
  for (const { id, repository } of plan.retirements) {
    log(dryRun ? 'catalog.would-retire' : 'catalog.retired', { serviceId: id, repository });
  }
  if (!dryRun && plan.retirements.length > 0) {
    // Soft delete, as the portal's own delete does: scorecard history survives,
    // and a repository that declares the service again brings it back.
    await client.service.updateMany({
      where: {
        id: { in: plan.retirements.map((retirement) => retirement.id) },
        managementSource: 'repository',
        deletedAt: null,
      },
      data: { deletedAt: new Date() },
    });
  }

  log('catalog.completed', {
    dryRun,
    repositories: repositories.length,
    registered: files.length,
    synced: dryRun ? plan.upserts.length : written.length,
    handedOver: dryRun ? plan.upserts.filter((record) => record.handover).length : handedOver,
    retired: plan.retirements.length,
    links: plan.upserts.reduce((total, record) => total + record.links.length, 0),
    dependencies: plan.upserts.reduce((total, record) => total + record.dependencies.length, 0),
    skipped: plan.skipped.length,
    failed,
  });

  if (!dryRun) {
    const candidates = await syncCandidates(client, github, {
      listings,
      registered: files.map((file) => file.repository),
      unreadable,
      startedAt,
      issues,
    });
    failed += candidates.failed;
    problem ??= candidates.problem;
  }

  return {
    done: dryRun ? plan.upserts.length : written.length,
    failed,
    invalid: plan.skipped.length,
    problem,
  };
}

/**
 * Records the repositories no service points at yet, with suggestions for
 * importing them. Runs after the catalogue is written so that a service synced
 * a moment ago is not offered for import.
 */
async function syncCandidates(
  client: PrismaClient,
  github: GitHubCatalogClient,
  scan: {
    listings: RepositoryListing[];
    registered: string[];
    unreadable: ReadonlySet<string>;
    startedAt: Date;
    issues: IssueLog;
  },
) {
  const [services, stored] = await Promise.all([
    client.service.findMany({
      where: { deletedAt: null, repository: { not: null } },
      select: { repository: true },
    }),
    client.repositoryCandidate.findMany({
      select: { repository: true, ownerCheckedAt: true, ignoredAt: true },
    }),
  ]);

  const plan = planDiscovery({
    listings: scan.listings,
    catalogued: [...scan.registered, ...services.map((service) => service.repository!)],
    unreadable: scan.unreadable,
    stored: new Map(stored.map((row) => [row.repository, row.ownerCheckedAt])),
    ignored: new Set(stored.filter((row) => row.ignoredAt).map((row) => row.repository)),
  });

  let failed = 0;
  let problem: Problem | null = null;
  for (const { fields, readOwner } of plan.candidates) {
    let owner = {};
    if (readOwner) {
      try {
        const source = await github.fetchCodeowners(fields.repository);
        const [first, ...others] = source === null ? [] : ownerSlugs(source, fields.repository);
        owner = {
          suggestedOwnerSlug: first ?? null,
          otherOwnerSlugs: others,
          // The start of the run, not now: a push that lands while we read must
          // still look newer than this check.
          ownerCheckedAt: scan.startedAt,
        };
      } catch (error) {
        failed += 1;
        problem ??= describeProblem(error);
        scan.issues.addError(repositorySubject(fields.repository), error);
        log('discovery.owner-failed', {
          repository: fields.repository,
          message: errorMessage(error),
        });
      }
    }

    const data = { ...fields, ...owner, lastSeenAt: scan.startedAt };
    await client.repositoryCandidate.upsert({
      where: { repository: fields.repository },
      create: data,
      update: data,
    });
  }

  if (plan.removalsHeld) {
    log('discovery.removal-held', { message: plan.removalsHeld });
    problem ??= { reason: 'nothing_found', detail: plan.removalsHeld };
  }
  if (plan.removals.length > 0) {
    await client.repositoryCandidate.deleteMany({ where: { repository: { in: plan.removals } } });
  }

  log('discovery.completed', {
    candidates: plan.candidates.length,
    ownersRead: plan.candidates.filter((candidate) => candidate.readOwner).length,
    removed: plan.removals.length,
    failed,
  });
  return { failed, problem };
}

async function syncTechDocs(
  client: PrismaClient,
  github: GitHubDocsClient,
  issues: IssueLog,
): Promise<StepOutcome> {
  // Not GITHUB_REF — GitHub Actions sets that to the portal repo's own ref,
  // which would silently override the default when syncing other repositories.
  const ref = process.env.DOCS_SYNC_REF ?? 'HEAD';
  const services = (
    await client.service.findMany({
      where: { deletedAt: null, repository: { not: null } },
      select: { id: true, repository: true },
    })
  ).filter(({ repository }) => !isDemoRepository(repository));

  let synced = 0;
  let failed = 0;
  let problem: Problem | null = null;

  for (const [index, service] of services.entries()) {
    try {
      const result = await github.fetchDocs(service.repository!, ref);
      const paths = result.docs.map((doc) => doc.path);

      await client.$transaction([
        client.serviceDoc.deleteMany({
          where: {
            serviceId: service.id,
            sourceRepository: { not: null },
            ...(paths.length > 0 ? { path: { notIn: paths } } : {}),
          },
        }),
        ...result.docs.map((doc) =>
          client.serviceDoc.upsert({
            where: { serviceId_path: { serviceId: service.id, path: doc.path } },
            create: {
              serviceId: service.id,
              ...doc,
              sourceRepository: result.repository,
              sourceSha: result.sourceSha,
            },
            update: {
              title: doc.title,
              contentMd: doc.contentMd,
              sourceRepository: result.repository,
              sourceSha: result.sourceSha,
              fetchedAt: new Date(),
            },
          }),
        ),
      ]);

      synced += 1;
      console.log(
        JSON.stringify({
          event: 'techdocs.synced',
          serviceId: service.id,
          repository: result.repository,
          sourceSha: result.sourceSha,
          documents: result.docs.length,
        }),
      );
    } catch (error) {
      failed += 1;
      problem ??= describeProblem(error);
      issues.addError(serviceSubject(service), error);
      console.error(
        JSON.stringify({
          event: 'techdocs.failed',
          serviceId: service.id,
          repository: service.repository,
          message: error instanceof Error ? error.message : String(error),
        }),
      );
      // The rest would fail the same way, and asking on would only prolong a rate limit.
      if (blocksEverything(error)) {
        failed = services.length - synced;
        for (const { id } of services.slice(index)) issues.undetermined.add(id);
        break;
      }
    }
  }

  log('techdocs.completed', { synced, failed });
  return { done: synced, failed, problem };
}

/**
 * Runs the registered checks against every service in the catalogue, portal-
 * managed ones included, and records the outcomes that changed.
 */
async function syncScorecards(
  client: PrismaClient,
  github: GitHubRepositoryClient | null,
  issues: IssueLog,
): Promise<StepOutcome> {
  // The code is the source of truth for what a check is; the table only adds
  // the `enabled` switch, which is why updates leave that column alone.
  for (const { id, label, category, weight } of checks) {
    await client.scorecardCheck.upsert({
      where: { id },
      create: { id, label, category, weight },
      update: { label, category, weight },
    });
  }
  // A check deleted from the code can never report again; without this its
  // last result would count towards scores forever.
  await client.scorecardCheck.updateMany({
    where: { id: { notIn: checks.map((check) => check.id) } },
    data: { enabled: false },
  });

  const [enabled, services, latest] = await Promise.all([
    client.scorecardCheck.findMany({ where: { enabled: true }, select: { id: true } }),
    client.service.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        ownerTeamId: true,
        repository: true,
        sloTarget: true,
        sloWindow: true,
        links: { select: { type: true, url: true } },
      },
    }),
    // Same shape of query as the API uses to read scores: DISTINCT ON stays on
    // the (service_id, check_id, ran_at DESC) index.
    client.$queryRaw<StoredResult[]>`
      SELECT DISTINCT ON (service_id, check_id)
        service_id AS "serviceId",
        check_id   AS "checkId",
        status,
        message
      FROM scorecard_results
      ORDER BY service_id, check_id, ran_at DESC
    `,
  ]);

  const enabledIds = new Set(enabled.map((check) => check.id));
  const ranAt = new Date();
  const { results, errors } = await runChecks(
    checks.filter((check) => enabledIds.has(check.id)),
    services,
    github,
  );

  const byId = new Map(services.map((service) => [service.id, service]));
  const labels = new Map(checks.map((check) => [check.id, check.label]));
  for (const error of errors) {
    log('scorecard.check-failed', { ...error });
    issues.addProblem(serviceSubject(byId.get(error.serviceId)!), {
      reason: error.reason,
      detail: `${labels.get(error.checkId)}: ${error.message}`,
    });
  }

  const changed = changedResults(latest, results);
  if (changed.length > 0) {
    await client.scorecardResult.createMany({
      data: changed.map(({ serviceId, checkId, status, message, evidence }) => ({
        serviceId,
        checkId,
        status,
        message,
        evidence: evidence as Prisma.InputJsonValue | undefined,
        ranAt,
      })),
    });
  }

  log('scorecard.completed', {
    services: services.length,
    checks: enabledIds.size,
    evaluated: results.length,
    changed: changed.length,
    failed: errors.length,
  });

  return {
    done: services.length,
    failed: errors.length,
    problem: errors[0] ? { reason: errors[0].reason, detail: errors[0].message } : null,
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma?.$disconnect();
  });
