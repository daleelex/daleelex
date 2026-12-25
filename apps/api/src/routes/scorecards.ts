import type { FastifyInstance } from 'fastify';
import type {
  ScorecardChangesResponse,
  ScorecardSummaryResponse,
  ScorecardTrendResponse,
} from '@daleelex/shared';
import { sendApiError } from '../apiError.js';
import { requireClerkUser } from '../clerkAuth.js';
import { prisma } from '../db.js';
import { buildScorecardChanges, buildScorecardTrend, DAY_MS } from '../scorecardHistory.js';
import { fetchLatestScorecardResults, fetchScorecardHistory } from '../scorecardQueries.js';
import { buildScorecardSummary } from '../scorecardSummary.js';

interface PeriodQuerystring {
  days: number;
}

const periodOptions = {
  preHandler: requireClerkUser,
  attachValidation: true,
  schema: {
    querystring: {
      type: 'object',
      additionalProperties: false,
      properties: { days: { type: 'integer', minimum: 1, maximum: 365, default: 30 } },
    },
  },
} as const;

const INVALID_PERIOD = 'days must be a whole number from 1 to 365.';

function fetchServices() {
  return prisma.service.findMany({
    where: { deletedAt: null },
    select: { id: true, name: true, tier: true, owner: { select: { id: true, name: true } } },
  });
}

function fetchEnabledChecks() {
  return prisma.scorecardCheck.findMany({ where: { enabled: true } });
}

/** Catalogue-wide scorecards. One service's own scorecard lives in serviceScorecard.ts. */
export async function scorecardsRoute(app: FastifyInstance) {
  app.get(
    '/scorecards/summary',
    { preHandler: requireClerkUser },
    async (): Promise<ScorecardSummaryResponse> => {
      const [services, checks, latest] = await Promise.all([
        fetchServices(),
        fetchEnabledChecks(),
        fetchLatestScorecardResults(),
      ]);
      return buildScorecardSummary(services, checks, latest);
    },
  );

  app.get<{ Querystring: PeriodQuerystring }>(
    '/scorecards/changes',
    periodOptions,
    async (req, reply): Promise<ScorecardChangesResponse | void> => {
      if (req.validationError) {
        return sendApiError(req, reply, 422, 'validation_failed', INVALID_PERIOD);
      }
      const since = new Date(Date.now() - req.query.days * DAY_MS);
      const [services, checks, history] = await Promise.all([
        fetchServices(),
        fetchEnabledChecks(),
        fetchScorecardHistory(since),
      ]);
      return {
        since: since.toISOString(),
        ...buildScorecardChanges(services, checks, history, since),
      };
    },
  );

  app.get<{ Querystring: PeriodQuerystring }>(
    '/scorecards/trend',
    periodOptions,
    async (req, reply): Promise<ScorecardTrendResponse | void> => {
      if (req.validationError) {
        return sendApiError(req, reply, 422, 'validation_failed', INVALID_PERIOD);
      }
      const until = new Date();
      const since = new Date(until.getTime() - req.query.days * DAY_MS);
      const [services, checks, history] = await Promise.all([
        fetchServices(),
        fetchEnabledChecks(),
        fetchScorecardHistory(since),
      ]);
      return { points: buildScorecardTrend(services, checks, history, since, until) };
    },
  );
}
