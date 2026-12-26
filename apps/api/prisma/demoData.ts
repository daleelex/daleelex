// Plans and applies the sample catalogue: what `seedDemo.ts` loads, and what it takes
// away again. Planning only reads, so a preview is the real plan, not an estimate.
import type { Prisma } from '@prisma/client';
import {
  dependencies as baseDependencies,
  serviceDocs as baseDocs,
  services as baseServices,
  teams as baseTeams,
} from './baseCatalog.js';
import {
  buildMemberships,
  buildScorecardHistory,
  demoChecks,
  demoServices,
  demoTeams,
  demoUsers,
} from './demoCatalog.js';

type Tx = Prisma.TransactionClient;

export const sampleTeams = [...baseTeams, ...demoTeams];

export const sampleServices = [
  ...baseServices.map((service) => ({
    ...service,
    dependsOn: baseDependencies[service.id] ?? [],
    docs: baseDocs
      .filter(({ serviceId }) => serviceId === service.id)
      .map(({ serviceId: _id, ...doc }) => doc),
  })),
  ...demoServices,
];

const SAMPLE_REPOSITORY = 'daleelex-demo/';
const serviceIds = sampleServices.map(({ id }) => id);
const teamIds = sampleTeams.map(({ id }) => id);
const userIds = demoUsers.map(({ id }) => id);

const idsOf = (rows: { id: string }[]) => new Set(rows.map(({ id }) => id));

/** What a load would add. Rows that already exist are never part of it. */
export async function planLoad(tx: Tx, now = new Date()) {
  const [haveTeams, haveServices, haveUsers, haveChecks, unscored] = await Promise.all([
    tx.team.findMany({ where: { id: { in: teamIds } }, select: { id: true } }).then(idsOf),
    // Includes soft-deleted services: one deleted in the portal stays deleted.
    tx.service.findMany({ where: { id: { in: serviceIds } }, select: { id: true } }).then(idsOf),
    tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true } }).then(idsOf),
    tx.scorecardCheck.findMany({ select: { id: true } }).then(idsOf),
    tx.service.findMany({
      where: {
        id: { in: serviceIds },
        repository: { startsWith: SAMPLE_REPOSITORY },
        deletedAt: null,
        scorecardResults: { none: {} },
      },
      select: {
        id: true,
        ownerTeamId: true,
        repository: true,
        sloTarget: true,
        sloWindow: true,
        links: { select: { type: true } },
      },
    }),
  ]);

  // A service's links, dependencies and docs are written only along with the service, and
  // memberships only along with the person, so edits made in the portal are never undone.
  const services = sampleServices.filter(({ id }) => !haveServices.has(id));
  const users = demoUsers.filter(({ id }) => !haveUsers.has(id));
  const newUsers = idsOf(users);

  return {
    teams: sampleTeams.filter(({ id }) => !haveTeams.has(id)),
    services: services.map(({ links: _links, dependsOn: _deps, docs: _docs, ...row }) => row),
    links: services.flatMap(({ id, links }) => links.map((link) => ({ serviceId: id, ...link }))),
    dependencies: services.flatMap(({ id, dependsOn }) =>
      dependsOn.map((dependsOnId) => ({ serviceId: id, dependsOnId })),
    ),
    docs: services.flatMap(({ id, docs }) => docs.map((doc) => ({ serviceId: id, ...doc }))),
    users,
    memberships: buildMemberships(teamIds).filter(({ userId }) => newUsers.has(userId)),
    checks: demoChecks.filter(({ id }) => !haveChecks.has(id)),
    scorecardResults: [...unscored, ...services].flatMap((service) =>
      buildScorecardHistory(service, now),
    ),
  };
}

export async function applyLoad(tx: Tx, plan: Awaited<ReturnType<typeof planLoad>>) {
  await tx.team.createMany({ data: plan.teams });
  await tx.service.createMany({ data: plan.services });
  await tx.link.createMany({ data: plan.links });
  await tx.serviceDependency.createMany({ data: plan.dependencies });
  await tx.serviceDoc.createMany({ data: plan.docs });
  await tx.user.createMany({ data: plan.users });
  await tx.teamMembership.createMany({ data: plan.memberships });
  await tx.scorecardCheck.createMany({ data: plan.checks });
  await tx.scorecardResult.createMany({ data: plan.scorecardResults });
}

export interface PresentService {
  id: string;
  repository: string | null;
  managementSource: string;
  /** Someone uploaded or edited one of its docs in the portal. */
  hasPortalDocs: boolean;
  dependsOn: string[];
}

/**
 * Which sample services can go. Kept are any that someone has made real (another
 * repository, managed from a repository, documents written in the portal), and any that
 * a service which is staying still depends on, directly or through others.
 */
export function removableServices(present: PresentService[]): Set<string> {
  const sample = new Set(serviceIds);
  const removable = new Set(
    present
      .filter(
        (service) =>
          sample.has(service.id) &&
          service.managementSource === 'portal' &&
          (service.repository?.startsWith(SAMPLE_REPOSITORY) ?? false) &&
          !service.hasPortalDocs,
      )
      .map(({ id }) => id),
  );

  const byId = new Map(present.map((service) => [service.id, service]));
  const staying = present.filter(({ id }) => !removable.has(id)).map(({ id }) => id);
  while (staying.length > 0) {
    for (const id of byId.get(staying.pop()!)?.dependsOn ?? []) {
      if (removable.delete(id)) staying.push(id);
    }
  }
  return removable;
}

/** What a removal would delete, and how many sample rows it would leave. */
export async function planRemoval(tx: Tx) {
  const [present, teams, users] = await Promise.all([
    // Soft-deleted services count too: their dependency rows still point at these.
    tx.service.findMany({
      select: {
        id: true,
        repository: true,
        managementSource: true,
        ownerTeamId: true,
        dependencies: { select: { dependsOnId: true } },
        docs: {
          where: { OR: [{ uploadedByUserId: { not: null } }, { updatedByUserId: { not: null } }] },
          select: { id: true },
        },
      },
    }),
    tx.team.findMany({
      where: { id: { in: teamIds }, managementSource: 'portal' },
      select: { id: true, name: true, members: { select: { userId: true } } },
    }),
    tx.user.findMany({ where: { id: { in: userIds } }, select: { id: true } }),
  ]);

  const removable = removableServices(
    present.map(({ dependencies, docs, ...service }) => ({
      ...service,
      hasPortalDocs: docs.length > 0,
      dependsOn: dependencies.map(({ dependsOnId }) => dependsOnId),
    })),
  );

  const stillOwning = new Set(
    present.filter(({ id }) => !removable.has(id)).map(({ ownerTeamId }) => ownerTeamId),
  );
  const sampleNames = new Map(sampleTeams.map(({ id, name }) => [id, name]));
  const samplePeople = new Set(userIds);
  const removableTeams = teams.filter(
    ({ id, name, members }) =>
      name === sampleNames.get(id) &&
      !stillOwning.has(id) &&
      members.every(({ userId }) => samplePeople.has(userId)),
  );

  const sample = new Set(serviceIds);
  return {
    services: [...removable],
    teams: removableTeams.map(({ id }) => id),
    users: users.map(({ id }) => id),
    keptServices: present.filter(({ id }) => sample.has(id) && !removable.has(id)).length,
    keptTeams: teams.length - removableTeams.length,
  };
}

export async function applyRemoval(tx: Tx, plan: Awaited<ReturnType<typeof planRemoval>>) {
  const service = { serviceId: { in: plan.services } };
  await tx.scorecardResult.deleteMany({ where: service });
  await tx.serviceDoc.deleteMany({ where: service });
  await tx.link.deleteMany({ where: service });
  // Only their own dependencies: a row pointing at one from a service that is staying
  // would mean the plan is out of date, and the foreign key then stops the removal.
  await tx.serviceDependency.deleteMany({ where: service });
  await tx.service.deleteMany({ where: { id: { in: plan.services } } });
  await tx.teamMembership.deleteMany({ where: { userId: { in: plan.users } } });
  await tx.user.deleteMany({ where: { id: { in: plan.users } } });
  await tx.team.deleteMany({ where: { id: { in: plan.teams } } });
}

/** How much of the database is not sample data. Counts only: workflow logs are public. */
export async function countOwnRows(tx: Tx) {
  const [services, teams, people] = await Promise.all([
    tx.service.count({ where: { id: { notIn: serviceIds }, deletedAt: null } }),
    tx.team.count({ where: { id: { notIn: teamIds } } }),
    tx.user.count({ where: { id: { notIn: userIds } } }),
  ]);
  return { services, teams, people };
}
