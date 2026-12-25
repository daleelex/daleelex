import type { FastifyInstance } from 'fastify';
import type { ScorecardSummaryResponse } from '@daleelex/shared';
import { requireClerkUser } from '../clerkAuth.js';
import { prisma } from '../db.js';
import { fetchLatestScorecardResults } from '../scorecardQueries.js';
import { buildScorecardSummary } from '../scorecardSummary.js';

function fetchServices() {
  return prisma.service.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, tier: true, owner: { select: { id: true, name: true } } },
  });
}

/** Catalogue-wide scorecards. One service's own scorecard lives in serviceScorecard.ts. */
export async function scorecardsRoute(app: FastifyInstance) {
  app.get(
    '/scorecards/summary',
    { preHandler: requireClerkUser },
    async (): Promise<ScorecardSummaryResponse> => {
      const [services, checks, latest] = await Promise.all([
        fetchServices(),
        prisma.scorecardCheck.findMany({ where: { enabled: true } }),
        fetchLatestScorecardResults(),
      ]);
      return buildScorecardSummary(services, checks, latest);
    },
  );
}
