import '../src/env.js';
import { PrismaClient } from '@prisma/client';
import {
  buildMemberships,
  buildScorecardHistory,
  demoChecks,
  demoServices,
  demoTeams,
  demoUsers,
  isLocalDatabase,
} from './demoCatalog.js';
import { services as baseServices, teams as baseTeams } from './seed.js';

const ALLOW_REMOTE = '--allow-remote';

// Insert-only: a row that already exists is never changed, so this can be re-run
// without undoing edits made in the portal. A demo service's links, dependencies and
// docs are written only when the service itself is created, for the same reason.
async function main(prisma: PrismaClient) {
  if (!isLocalDatabase(process.env.DATABASE_URL) && !process.argv.includes(ALLOW_REMOTE)) {
    throw new Error(
      `DATABASE_URL is not a local database. Pass ${ALLOW_REMOTE} to load demo data anyway.`,
    );
  }

  const [baseTeamCount, baseServiceCount] = await Promise.all([
    prisma.team.count({ where: { id: { in: baseTeams.map(({ id }) => id) } } }),
    prisma.service.count({ where: { id: { in: baseServices.map(({ id }) => id) } } }),
  ]);
  if (baseTeamCount < baseTeams.length || baseServiceCount < baseServices.length) {
    throw new Error('The base sample data is missing or incomplete. Run `pnpm db:seed` first.');
  }

  const serviceIds = demoServices.map(({ id }) => id);

  const added = await prisma.$transaction(
    async (tx) => {
      const teams = await tx.team.createMany({ data: demoTeams, skipDuplicates: true });

      const existing = await tx.service.findMany({
        where: { id: { in: serviceIds } },
        select: { id: true },
      });
      const existingIds = new Set(existing.map(({ id }) => id));
      const missing = demoServices.filter(({ id }) => !existingIds.has(id));

      await tx.service.createMany({
        data: missing.map(
          ({ links: _links, dependsOn: _deps, docs: _docs, ...service }) => service,
        ),
      });
      await tx.link.createMany({
        data: missing.flatMap(({ id, links }) => links.map((link) => ({ serviceId: id, ...link }))),
      });
      await tx.serviceDependency.createMany({
        data: missing.flatMap(({ id, dependsOn }) =>
          dependsOn.map((dependsOnId) => ({ serviceId: id, dependsOnId })),
        ),
      });
      const docs = await tx.serviceDoc.createMany({
        data: missing.flatMap(({ id, docs }) => docs.map((doc) => ({ serviceId: id, ...doc }))),
      });

      // Members follow their user row: someone an admin removed from a team stays removed.
      const existingUsers = await tx.user.findMany({
        where: { id: { in: demoUsers.map(({ id }) => id) } },
        select: { id: true },
      });
      const existingUserIds = new Set(existingUsers.map(({ id }) => id));
      const newUsers = demoUsers.filter(({ id }) => !existingUserIds.has(id));
      const newUserIds = new Set(newUsers.map(({ id }) => id));
      await tx.user.createMany({ data: newUsers });
      const memberships = await tx.teamMembership.createMany({
        data: buildMemberships([...baseTeams, ...demoTeams].map(({ id }) => id)).filter(
          ({ userId }) => newUserIds.has(userId),
        ),
      });

      await tx.scorecardCheck.createMany({ data: demoChecks, skipDuplicates: true });
      // Base services get history too, unless a real ingestor run has scored them.
      const unscored = await tx.service.findMany({
        where: {
          id: { in: [...baseServices.map(({ id }) => id), ...serviceIds] },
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
      });
      const now = new Date();
      const scorecardResults = await tx.scorecardResult.createMany({
        data: unscored.flatMap((service) => buildScorecardHistory(service, now)),
      });

      return {
        teams: teams.count,
        services: missing.length,
        docs: docs.count,
        users: newUsers.length,
        memberships: memberships.count,
        scorecardResults: scorecardResults.count,
      };
    },
    { timeout: 30_000 },
  );

  console.log('Demo rows added:', added);
}

const prisma = new PrismaClient();
main(prisma)
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
