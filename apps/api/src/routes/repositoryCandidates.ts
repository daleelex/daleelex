import type { FastifyInstance } from 'fastify';
import type { RepositoryCandidateListResponse } from '@daleelex/shared';
import { prisma } from '../db.js';
import { requireClerkAdmin } from '../clerkAuth.js';

export async function repositoryCandidatesRoute(app: FastifyInstance) {
  // Admin-only although it is a read: it names private repositories, including
  // ones that are nobody's service.
  app.get(
    '/import/repositories',
    { preHandler: requireClerkAdmin },
    async (): Promise<RepositoryCandidateListResponse> => {
      const [candidates, teams, services] = await Promise.all([
        prisma.repositoryCandidate.findMany({
          orderBy: [{ pushedAt: { sort: 'desc', nulls: 'last' } }, { repository: 'asc' }],
        }),
        prisma.team.findMany({ select: { id: true, name: true } }),
        prisma.service.findMany({
          where: { deletedAt: null, repository: { not: null } },
          select: { repository: true },
        }),
      ]);

      const teamNames = new Map(teams.map((team) => [team.id, team.name]));
      // The table is as old as the last scan; a service registered since then
      // must not be offered again.
      const catalogued = new Set(services.map((service) => service.repository!.toLowerCase()));

      const data = candidates
        .filter((row) => !catalogued.has(row.repository.toLowerCase()))
        .map((row) => ({
          repository: row.repository,
          description: row.description,
          language: row.language,
          topics: row.topics,
          fork: row.fork,
          private: row.private,
          pushedAt: row.pushedAt?.toISOString() ?? null,
          suggestedId: row.suggestedId,
          suggestedName: row.suggestedName,
          suggestedOwner: row.suggestedOwnerSlug
            ? {
                teamId: row.suggestedOwnerSlug,
                teamName: teamNames.get(row.suggestedOwnerSlug) ?? null,
              }
            : null,
        }));

      const scannedAt = candidates.reduce<Date | null>(
        (latest, row) => (!latest || row.lastSeenAt > latest ? row.lastSeenAt : latest),
        null,
      );
      return { data, total: data.length, scannedAt: scannedAt?.toISOString() ?? null };
    },
  );
}
